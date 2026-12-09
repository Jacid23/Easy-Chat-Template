import { compile, render, type Compiled, type RenderResult } from "./engine";
import { detectFamily, specialTokens, type Family } from "./family";
import { SCENARIOS, type Scenario } from "./scenarios";
import { scanTemplate, type ScanResult } from "./scan";
import { KNOWN_SETTINGS, THINKING_SWITCHES } from "./known";
import {
  applyEdits, findConstant, findDefaultFilter, findIfUndefinedSet, findSelfDefault, findStringLiterals, parseLiteral,
  type Edit, type SettingValue,
} from "./edit";

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Constants a setting falls back to: `name|default(CONST)` or `name if name is defined else CONST`. */
export function fallbackConstants(source: string, name: string): string[] {
  const n = escRe(name);
  const out = new Set<string>();
  for (const m of source.matchAll(new RegExp(String.raw`(?<![\w.])${n}\s*\|\s*default\(\s*([A-Za-z_]\w*)\s*\)`, "g"))) out.add(m[1]);
  for (const m of source.matchAll(new RegExp(String.raw`\b${n}\s+if\s+${n}\s+is\s+defined\s+else\s+([A-Za-z_]\w*)\b`, "g"))) out.add(m[1]);
  for (const k of ["true", "false", "none", "True", "False", "None"]) out.delete(k);
  return [...out];
}

export type SettingKind = "boolean" | "select" | "number" | "text" | "list";

export interface Setting {
  name: string;
  kind: SettingKind;
  label: string;
  description: string;
  /** True when the label came from the built-in dictionary, not a guess. */
  known: boolean;
  sentBy?: string;
  options: string[];
  /** What the template does when the app does not send this setting. `undefined` = could not tell. */
  defaultValue: SettingValue | string[] | undefined;
  /** The default as written in the template, when there is a `x if x is defined else ...` or `default(...)`. */
  writtenDefault?: SettingValue;
  /** Changing it changed at least one sample render. */
  hasEffect: boolean;
  /** Values that make the template fail. */
  breaks: Array<{ value: SettingValue; scenario: string; error: string }>;
  /** Template lines that use the setting, for explanations. */
  snippet: string;
}

export interface ConstantControl {
  name: string;
  value: string | number;
  valueKind: "string" | "number";
  /** Values this constant can take, when the template lists them. */
  options: string[];
  /** The current value is not in its own list of options. */
  outsideOptions: boolean;
}

/** One piece of the default system prompt (templates often build it from several strings). */
export interface SystemPromptPart {
  start: number;
  end: number;
  value: string;
}

export interface Problem {
  id: string;
  severity: "error" | "warning" | "info";
  title: string;
  detail: string;
  fix?: { label: string; edits: Edit[] };
}

export interface Analysis {
  source: string;
  parseError: string | null;
  family: Family;
  tokens: string[];
  settings: Setting[];
  constants: ConstantControl[];
  /** Text the template adds when the conversation has no system prompt, in source order. */
  systemPrompt: SystemPromptPart[];
  problems: Problem[];
  stats: { chars: number; lines: number; macros: number };
}

export interface RenderOptions {
  family?: Family;
  bosToken?: string;
  eosToken?: string;
  addGenerationPrompt?: boolean;
}

export function contextFor(
  scenario: Scenario,
  settings: Record<string, unknown>,
  family: Family,
  opts: RenderOptions = {},
): Record<string, unknown> {
  const ctx: Record<string, unknown> = {
    messages: scenario.messages,
    add_generation_prompt: opts.addGenerationPrompt ?? true,
    bos_token: opts.bosToken ?? family.bosToken,
    eos_token: opts.eosToken ?? family.eosToken,
  };
  if (scenario.tools) ctx.tools = scenario.tools;
  for (const [k, v] of Object.entries(settings)) if (v !== undefined) ctx[k] = v;
  return ctx;
}

export function renderScenario(
  c: Compiled,
  scenario: Scenario,
  settings: Record<string, unknown>,
  family: Family,
  opts: RenderOptions = {},
): RenderResult {
  return render(c, contextFor(scenario, settings, family, opts));
}

/** Renders across every sample scenario, as one comparable string. */
function signature(c: Compiled, family: Family, settings: Record<string, unknown>, scenarios = SCENARIOS): string {
  return scenarios
    .map((s) => {
      const r = renderScenario(c, s, settings, family);
      return r.ok ? r.text : "\u0000ERR:" + r.error;
    })
    .join("\u0001");
}

function firstError(c: Compiled, family: Family, settings: Record<string, unknown>): { scenario: string; error: string } | null {
  for (const s of SCENARIOS) {
    const r = renderScenario(c, s, settings, family);
    if (!r.ok) return { scenario: s.label, error: r.error };
  }
  return null;
}

export function snippetFor(source: string, name: string, maxChars = 2500): string {
  const lines = source.split("\n");
  const re = new RegExp(String.raw`\b_?${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\b`);
  const keep = new Set<number>();
  lines.forEach((l, i) => {
    if (re.test(l)) for (let k = Math.max(0, i - 1); k <= Math.min(lines.length - 1, i + 2); k++) keep.add(k);
  });
  const out: string[] = [];
  let prev = -2;
  for (const i of [...keep].sort((a, b) => a - b)) {
    if (i !== prev + 1 && out.length) out.push("…");
    out.push(lines[i]);
    prev = i;
  }
  const text = out.join("\n");
  return text.length > maxChars ? text.slice(0, maxChars) + "\n…" : text;
}

function guessLabel(name: string): string {
  const words = name.replace(/^_+/, "").split(/_+/).filter(Boolean);
  const s = words.join(" ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Option lists that a string setting actually responds to. */
function discoverOptions(c: Compiled, family: Family, name: string, scan: ScanResult): string[] {
  const direct = [...(scan.comparedValues.get(name) ?? [])];
  const candidates: string[][] = [];
  if (direct.length >= 2) candidates.push(direct);
  const seen = new Set<string>();
  for (const list of scan.stringLists) {
    const values = [...new Set(list.values)];
    const key = values.join("\u0001");
    if (values.length < 2 || seen.has(key)) continue;
    seen.add(key);
    const a = signature(c, family, { [name]: values[0] }, [SCENARIOS[0]]);
    const b = signature(c, family, { [name]: values[1] }, [SCENARIOS[0]]);
    if (a !== b && !a.includes("\u0000ERR") && !b.includes("\u0000ERR")) candidates.push(values);
  }
  if (candidates.length === 0) return direct;
  // The largest list the setting responds to is the real menu (e.g. every named mode).
  candidates.sort((x, y) => y.length - x.length);
  const merged = new Set<string>(candidates[0]);
  for (const v of direct) merged.add(v);
  return [...merged];
}

function writtenDefault(source: string, name: string): SettingValue | undefined {
  const self = findSelfDefault(source, name)[0] ?? findIfUndefinedSet(source, name)[0];
  if (self) return parseLiteral(self.raw);
  const filter = findDefaultFilter(source, name)[0];
  if (filter) return parseLiteral(filter.raw);
  return undefined;
}

function inferSetting(c: Compiled, family: Family, name: string, scan: ScanResult, source: string): Setting {
  const known = KNOWN_SETTINGS[name];
  const written = writtenDefault(source, name);
  const base = signature(c, family, {});
  const breaks: Setting["breaks"] = [];
  const baseError = base.includes("\u0000ERR");
  const noteBreak = (value: SettingValue) => {
    if (baseError) return;
    const err = firstError(c, family, { [name]: value });
    if (err) breaks.push({ value, ...err });
  };

  const isList = scan.listUse.has(name) && !scan.comparedValues.has(name);
  const listValues = isList ? [...scan.listUse.get(name)!] : [];
  let options = isList
    ? (listValues.length ? listValues : known?.options ?? [])
    : scan.booleanUse.has(name) && !scan.comparedValues.has(name) ? [] : discoverOptions(c, family, name, scan);
  if (!isList && options.length < 2 && known?.options && !scan.booleanUse.has(name)) options = known.options;

  let kind: SettingKind;
  if (isList) kind = "list";
  else if (options.length >= 2) kind = "select";
  else if (typeof written === "number" || (scan.numberUse.has(name) && typeof written !== "string" && typeof written !== "boolean")) kind = "number";
  else if (typeof written === "string") kind = "text";
  else kind = "boolean";

  let defaultValue: SettingValue | string[] | undefined = written;
  let hasEffect = false;

  if (kind === "list") {
    const sigs = [[], ...options.map((o) => [o])].map((v) => signature(c, family, { [name]: v }));
    hasEffect = new Set(sigs).size > 1;
    if (defaultValue === undefined && sigs[0] === base) defaultValue = [];
  } else if (kind === "boolean") {
    const t = signature(c, family, { [name]: true });
    const f = signature(c, family, { [name]: false });
    hasEffect = t !== f;
    if (base === t && base !== f) defaultValue = true;
    else if (base === f && base !== t) defaultValue = false;
    noteBreak(true);
    noteBreak(false);
  } else if (kind === "select") {
    const sigs = new Map<string, string>();
    for (const o of options.slice(0, 120)) sigs.set(o, signature(c, family, { [name]: o }, SCENARIOS.slice(0, 2)));
    const baseShort = signature(c, family, {}, SCENARIOS.slice(0, 2));
    hasEffect = new Set(sigs.values()).size > 1;
    const matches = [...sigs].filter(([, s]) => s === baseShort).map(([o]) => o);
    if (matches.length) {
      // Several values can render alike; prefer the one the template names as its fallback.
      const named = fallbackConstants(source, name)
        .map((k) => scan.constants.find((x) => x.name === k)?.value)
        .find((v) => typeof v === "string" && matches.includes(v));
      defaultValue = (named as string | undefined) ?? (typeof written === "string" && matches.includes(written) ? written : matches[0]);
    }
    for (const [o, s] of sigs) if (s.includes("\u0000ERR") && !baseShort.includes("\u0000ERR")) noteBreak(o);
  } else if (kind === "number") {
    const probes = [0, 1, 50, 4096];
    const sigs = probes.map((v) => signature(c, family, { [name]: v }));
    hasEffect = new Set(sigs).size > 1;
    if (defaultValue === undefined) {
      const i = sigs.findIndex((s) => s === base);
      if (i >= 0) defaultValue = probes[i];
    }
  } else {
    hasEffect = signature(c, family, { [name]: "Example text" }) !== base;
  }

  return {
    name,
    kind,
    label: known?.label ?? guessLabel(name),
    description: known?.description ?? "",
    known: Boolean(known),
    sentBy: known?.sentBy,
    options,
    defaultValue,
    writtenDefault: written,
    hasEffect,
    breaks,
    snippet: snippetFor(source, name),
  };
}

function findSystemPromptDefault(c: Compiled, family: Family, source: string): SystemPromptPart[] {
  const withSys = renderScenario(c, SCENARIOS[0], {}, family);
  const noSys = renderScenario(c, SCENARIOS[1], {}, family);
  if (!withSys.ok || !noSys.ok) return [];
  const literals = findStringLiterals(source).filter((l) => l.value.trim().length >= 12);
  const hits = literals.filter((l) => noSys.text.includes(l.value) && !withSys.text.includes(l.value));
  return hits.sort((a, b) => a.start - b.start).map(({ start, end, value }) => ({ start, end, value }));
}

const PREFERRED_FALLBACKS = ["off", "none", "low", "minimal", "medium", "default", "high"];

/** Find a constant change that makes a failing render work (e.g. a fallback mode missing from its own list). */
function searchConstantFix(source: string, family: Family, failing: Record<string, unknown>, constants: ConstantControl[]): Edit | null {
  const ordered = [...constants].filter((k) => k.valueKind === "string" && k.options.length > 1).sort((a, b) => Number(b.outsideOptions) - Number(a.outsideOptions));
  for (const k of ordered.slice(0, 12)) {
    const pool = k.options.length ? k.options : [];
    const tries = [...PREFERRED_FALLBACKS.filter((v) => pool.includes(v)), ...pool.filter((v) => !PREFERRED_FALLBACKS.includes(v))].slice(0, 40);
    for (const v of tries) {
      if (v === k.value) continue;
      const edit: Edit = { kind: "constant", name: k.name, value: v };
      const next = compile(applyEdits(source, [edit]).source);
      if (!next.template) continue;
      if (!firstError(next, family, failing)) return edit;
    }
  }
  return null;
}

export function analyze(source: string, opts: { family?: Family } = {}): Analysis {
  const family = opts.family ?? detectFamily(source);
  const c = compile(source);
  const base: Analysis = {
    source,
    parseError: c.parseError,
    family,
    tokens: specialTokens(source),
    settings: [],
    constants: [],
    systemPrompt: [],
    problems: [],
    stats: { chars: source.length, lines: source.split("\n").length, macros: 0 },
  };
  if (!c.template) {
    base.problems.push({
      id: "parse",
      severity: "error",
      title: "This template can't be read",
      detail: `The Jinja code has a syntax error, so no app can use it as is: ${c.parseError}`,
    });
    return base;
  }

  const scan = scanTemplate(c.template);
  base.stats.macros = scan.macros.length;

  const names = new Set(
    [...scan.freeVariables, ...scan.definedChecks].filter((n) => KNOWN_SETTINGS[n] || !scan.computedAssigned.has(n)),
  );
  base.settings = [...names]
    .map((n) => inferSetting(c, family, n, scan, source))
    .filter((s) => s.hasEffect || s.known || s.breaks.length > 0)
    .sort((a, b) => Number(b.known) - Number(a.known) || a.name.localeCompare(b.name));

  // Constants: top-level `set` literals that the rest of the template uses.
  // A constant that a select setting falls back to must be one of that setting's values.
  const fallbackOf = new Map<string, Setting>();
  for (const s of base.settings) if (s.kind === "select") for (const k of fallbackConstants(source, s.name)) fallbackOf.set(k, s);
  const allLists = scan.stringLists.map((l) => [...new Set(l.values)]);
  base.constants = scan.constants
    .filter((k) => findConstant(source, k.name) && !names.has(k.name))
    .map((k) => {
      const owner = fallbackOf.get(k.name);
      const options = owner
        ? owner.options
        : k.valueKind === "string" ? (allLists.find((l) => l.includes(k.value as string)) ?? []) : [];
      return {
        ...k,
        options,
        outsideOptions: Boolean(owner) && k.valueKind === "string" && !owner!.options.includes(k.value as string),
      };
    });

  base.systemPrompt = findSystemPromptDefault(c, family, source);

  // Problems -------------------------------------------------------------
  for (const s of SCENARIOS) {
    const r = renderScenario(c, s, {}, family);
    if (!r.ok) {
      base.problems.push({
        id: `base-${s.id}`,
        severity: "error",
        title: `Fails on "${s.label}"`,
        detail: `With no settings sent, this conversation makes the template stop with: ${r.error}`,
      });
    }
  }

  for (const s of base.settings) {
    if (s.breaks.length === 0) continue;
    const isThinking = THINKING_SWITCHES.includes(s.name);
    const first = s.breaks[0];
    const values = [...new Set(s.breaks.map((b) => String(b.value)))];
    const title = isThinking && first.value === false
      ? "Turning thinking off crashes this template"
      : isThinking && first.value === true
        ? "Turning thinking on crashes this template"
        : `${s.label}: ${values.length === 1 ? `"${values[0]}"` : `${values.length} values`} crash the template`;
    const fixEdit = searchConstantFix(source, family, { [s.name]: first.value }, base.constants);
    base.problems.push({
      id: `break-${s.name}`,
      severity: "error",
      title,
      detail: `Setting ${s.name} = ${JSON.stringify(first.value)} stops the template with: ${first.error}` +
        (fixEdit && fixEdit.kind === "constant"
          ? ` The template falls back to ${fixEdit.name} = "${base.constants.find((k) => k.name === fixEdit.name)?.value}", which is not one of its own allowed values.`
          : ""),
      fix: fixEdit && fixEdit.kind === "constant"
        ? { label: `Set ${fixEdit.name} to "${fixEdit.value}"`, edits: [fixEdit] }
        : undefined,
    });
  }

  for (const k of base.constants) {
    if (k.outsideOptions && !base.problems.some((p) => p.fix?.edits.some((e) => e.kind === "constant" && e.name === k.name))) {
      base.problems.push({
        id: `constant-${k.name}`,
        severity: "warning",
        title: `${k.name} is "${k.value}", which isn't in its own list`,
        detail: `The template sets ${k.name} to "${k.value}", but the values it accepts are ${k.options.slice(0, 8).map((o) => `"${o}"`).join(", ")}${k.options.length > 8 ? "…" : ""}.`,
      });
    }
  }

  const gen = renderScenario(c, SCENARIOS[0], {}, family);
  if (gen.ok && /<think>\s*$/.test(gen.text)) {
    base.problems.push({
      id: "opens-thinking",
      severity: "info",
      title: "Replies start inside a thinking block",
      detail: "The template ends the prompt with <think>, so the model's reply begins as reasoning. Apps that don't expect this may show the whole answer as \"reasoning\" and leave the reply empty.",
    });
  }

  if (base.settings.length === 0 && base.systemPrompt.length === 0) {
    base.problems.push({
      id: "nothing",
      severity: "info",
      title: "Nothing to configure",
      detail: "This template has no options: it formats the conversation the same way every time.",
    });
  }

  return base;
}
