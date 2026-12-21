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

/**
 * Where a value ends up in what the model reads, found by rendering (not guessed).
 * - instructions: before the user's message (system prompt area)
 * - reply: after the user's last message (where the model's reply starts)
 * - conversation: between messages
 * - pattern: never shown to the model; the template looks for it in messages (a typed code or tag)
 * - unused: never appeared in the sample chats
 */
export type UsagePlace = "instructions" | "reply" | "conversation" | "pattern" | "unused";

export interface Usage {
  where: UsagePlace;
  /** Settings that decide whether it shows up, with the values that make it show. Empty = always. */
  when: Array<{ setting: string; values: SettingValue[] }>;
  /** For settings: text that appears when it's switched on / changed (shortened). */
  added?: string;
  /** For settings: text that disappears when it's switched on / changed (shortened). */
  removed?: string;
}

/** A top-level `{% set name = {'key': 1, ...} %}` table of numbers, e.g. a strength per effort level. */
export interface NumberTable {
  name: string;
  entries: Array<{ key: string; value: number; start: number; end: number }>;
}

/** A sentence written into the template that the model reads, e.g. "You are …". */
export interface BuiltInText {
  start: number;
  end: number;
  value: string;
  /** Plain template text (outside tags) rather than a quoted string inside a tag. */
  raw: boolean;
  where: UsagePlace;
  /** Sample chats it appeared in (scenario ids). */
  scenarios: string[];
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
  tables: NumberTable[];
  builtInText: BuiltInText[];
  /** What each setting or constant actually does, keyed like presentation items: `constant:x`, `default:x`, `number:<offset>`. */
  usage: Record<string, Usage>;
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
function discoverOptions(c: Compiled, family: Family, name: string, scan: ScanResult, printed: boolean): string[] {
  const direct = [...(scan.comparedValues.get(name) ?? [])];
  // A value the template prints as-is (a date, a name) changes the output whatever it is, so other
  // lists in the template would wrongly look like its choices. Only its own comparisons count.
  if (printed) return direct;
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
  const mark = "\u27e6ectV\u27e7";
  // Only a successful render counts: an error message that quotes the value isn't the model reading it.
  const printed = !isList && SCENARIOS.slice(0, 2).some((sc) => {
    const r = renderScenario(c, sc, { [name]: mark }, family);
    return r.ok && r.text.includes(mark);
  });
  const listValues = isList ? [...scan.listUse.get(name)!] : [];
  let options = isList
    ? (listValues.length ? listValues : known?.options ?? [])
    : scan.booleanUse.has(name) && !scan.comparedValues.has(name) ? [] : discoverOptions(c, family, name, scan, printed);
  if (!isList && options.length < 2 && known?.options && !scan.booleanUse.has(name)) options = known.options;

  let kind: SettingKind;
  if (isList) kind = "list";
  else if (options.length >= 2) kind = "select";
  else if (typeof written === "number" || (scan.numberUse.has(name) && typeof written !== "string" && typeof written !== "boolean")) kind = "number";
  else if (typeof written === "string" || printed) kind = "text";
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

// ------------------------------------------------------------------ usage probing

const PROBE_SCENARIOS = () => SCENARIOS.slice(0, 2);
const shorten = (t: string, n = 110) => {
  const one = t.replace(/\s+/g, " ").trim();
  return one.length > n ? one.slice(0, n - 1).trimEnd() + "…" : one;
};

function lastUserText(sc: Scenario): string {
  const users = sc.messages.filter((m) => m.role === "user");
  const c = users[users.length - 1]?.content;
  return typeof c === "string" ? c : "";
}

function placeAt(text: string, index: number, sc: Scenario): UsagePlace {
  const user = lastUserText(sc);
  const first = user ? text.indexOf(user) : -1;
  if (first < 0) return "conversation";
  if (index < first) return "instructions";
  if (index >= text.lastIndexOf(user) + user.length) return "reply";
  return "conversation";
}

/** Conditions to try: nothing sent, then each value of each switch or choice setting. */
function conditions(settings: Setting[]): Array<{ setting?: string; value?: SettingValue; ctx: Record<string, unknown> }> {
  const out: Array<{ setting?: string; value?: SettingValue; ctx: Record<string, unknown> }> = [{ ctx: {} }];
  for (const s of settings) {
    if (s.kind === "boolean") for (const v of [true, false]) out.push({ setting: s.name, value: v, ctx: { [s.name]: v } });
    else if (s.kind === "select") for (const o of s.options.slice(0, 120)) out.push({ setting: s.name, value: o, ctx: { [s.name]: o } });
  }
  return out;
}

/** Which settings decide whether something shows up, from the conditions it appeared under. */
function whenFrom(settings: Setting[], seen: Set<number>, conds: ReturnType<typeof conditions>): Usage["when"] {
  const when: Usage["when"] = [];
  for (const s of settings) {
    const idx = conds.map((c, i) => [c, i] as const).filter(([c]) => c.setting === s.name);
    if (idx.length < 2) continue;
    const on = idx.filter(([, i]) => seen.has(i)).map(([c]) => c.value as SettingValue);
    if (on.length > 0 && on.length < idx.length) when.push({ setting: s.name, values: on });
  }
  // Most specific first: the setting with the fewest matching values.
  return when.sort((a, b) => a.values.length - b.values.length).slice(0, 2);
}

/** Put a marker in every text constant at once and see where each one lands. */
function probeConstants(source: string, family: Family, constants: ConstantControl[], settings: Setting[]): Record<string, Usage> {
  const textual = constants.filter((k) => k.valueKind === "string" && k.options.length <= 1);
  if (!textual.length) return {};
  const marks = textual.map((k, i) => ({ k, m: `\u27e6ect${i}\u27e7` }));
  const c = compile(applyEdits(source, marks.map(({ k, m }) => ({ kind: "constant" as const, name: k.name, value: m }))).source);
  if (!c.template) return {};
  const conds = conditions(settings);
  const seen = marks.map(() => new Set<number>());
  const where: Array<UsagePlace | null> = marks.map(() => null);
  conds.forEach((cond, ci) => {
    for (const sc of ci === 0 ? SCENARIOS : PROBE_SCENARIOS()) {
      const r = renderScenario(c, sc, cond.ctx, family);
      if (!r.ok) continue;
      marks.forEach(({ m }, i) => {
        const at = r.text.indexOf(m);
        if (at < 0) return;
        seen[i].add(ci);
        if (!where[i] || sc === SCENARIOS[0]) where[i] = placeAt(r.text, at, sc);
      });
    }
  });
  const out: Record<string, Usage> = {};
  marks.forEach(({ k }, i) => {
    if (seen[i].size > 0) out[`constant:${k.name}`] = { where: where[i]!, when: whenFrom(settings, seen[i], conds) };
    else out[`constant:${k.name}`] = { where: isPattern(source, k.name) ? "pattern" : "unused", when: [] };
  });
  return out;
}

// ------------------------------------------------------------------ tables and built-in text

const NUM = String.raw`-?\d+(?:\.\d+)?`;

function findNumberTables(source: string): NumberTable[] {
  const out: NumberTable[] = [];
  const re = /\{%-?\s*set\s+([A-Za-z_]\w*)\s*=\s*\{([^{}%]*)\}\s*-?%\}/g;
  for (const m of source.matchAll(re)) {
    const name = m[1];
    if (isReassigned(source, name)) continue;
    const body = m[2];
    const bodyStart = m.index! + m[0].indexOf("{", m[0].indexOf("=")) + 1;
    const entries: NumberTable["entries"] = [];
    const entryRe = new RegExp(String.raw`(['"])((?:(?!\1)[^\\]|\\.)*)\1\s*:\s*(${NUM})`, "g");
    for (const e of body.matchAll(entryRe)) {
      const numStart = bodyStart + e.index! + e[0].lastIndexOf(e[3]);
      entries.push({ key: e[2], value: Number(e[3]), start: numStart, end: numStart + e[3].length });
    }
    const pairs = body.split(",").filter((x) => x.trim()).length;
    if (entries.length >= 2 && entries.length === pairs) out.push({ name, entries });
  }
  return out;
}

/** Give every table entry a marker number and see where it lands, and under which settings. */
function probeTables(source: string, family: Family, tables: NumberTable[], settings: Setting[]): Record<string, Usage> {
  const entries = tables.flatMap((t) => t.entries);
  if (!entries.length) return {};
  const marks = entries.map((e, i) => ({ e, m: String(913370 + i) }));
  const c = compile(applyEdits(source, marks.map(({ e, m }) => ({ kind: "number" as const, start: e.start, end: e.end, value: Number(m) }))).source);
  if (!c.template) return {};
  const conds = conditions(settings);
  const seen = marks.map(() => new Set<number>());
  const found: Array<{ where: UsagePlace; before: string } | null> = marks.map(() => null);
  conds.forEach((cond, ci) => {
    const sc = SCENARIOS[0];
    const r = renderScenario(c, sc, cond.ctx, family);
    if (!r.ok) return;
    marks.forEach(({ m }, i) => {
      const at = r.text.search(new RegExp(String.raw`(?<!\d)${m}(?!\d)`));
      if (at < 0) return;
      seen[i].add(ci);
      if (!found[i]) {
        // The label right before the number: text after the last line break, tag or sentence end.
        const line = r.text.slice(Math.max(0, at - 60), at).split(/[\n>]|[.!?;](?=\s|[A-Z]|$)/).pop() ?? "";
        found[i] = { where: placeAt(r.text, at, sc), before: line };
      }
    });
  });
  const out: Record<string, Usage> = {};
  marks.forEach(({ e }, i) => {
    const f = found[i];
    out[`number:${e.start}`] = f
      ? { where: f.where, when: whenFrom(settings, seen[i], conds), added: f.before.trim() || undefined }
      : { where: "unused", when: [] };
  });
  return out;
}

/** Plain-language sentences in the template that the model reads (not settings, not code). */
function findBuiltInText(source: string, family: Family, systemPrompt: SystemPromptPart[]): BuiltInText[] {
  const shown = new Set(systemPrompt.map((p) => p.start));
  const constantValues = new Set<number>();
  for (const m of source.matchAll(/\{%-?\s*set\s+[A-Za-z_][\w.]*\s*=\s*(['"])/g)) constantValues.add(m.index! + m[0].length - 1);
  const natural = (v: string) =>
    v.trim().length >= 16 && !/<\||\|>|^</.test(v.trim()) && /[A-Za-z]{2,}[\s,'-]+[A-Za-z]{2,}[\s,'-]+[A-Za-z]{2,}[\s,'-]+[A-Za-z]{2,}/.test(v);
  const literals = findStringLiterals(source)
    .filter((l) => !shown.has(l.start) && !constantValues.has(l.start) && natural(l.value))
    .map((l) => ({ start: l.start, end: l.end, value: l.value, raw: false }));
  const raws = findRawText(source).filter((t) => natural(t.value)).map((t) => ({ ...t, raw: true }));
  const candidates = [...literals, ...raws].slice(0, 400);
  if (!candidates.length) return [];
  const marks = candidates.map((l, i) => ({ l, m: `\u27e6ectB${i}\u27e7` }));
  const c = compile(applyEdits(source, marks.map(({ l, m }) => ({ kind: l.raw ? ("text" as const) : ("literal" as const), start: l.start, end: l.end, value: m }))).source);
  if (!c.template) return [];
  const hits = marks.map(() => ({ where: null as UsagePlace | null, scenarios: [] as string[] }));
  for (const sc of SCENARIOS) {
    const r = renderScenario(c, sc, {}, family);
    if (!r.ok) continue;
    marks.forEach(({ m }, i) => {
      const at = r.text.indexOf(m);
      if (at < 0) return;
      hits[i].scenarios.push(sc.id);
      if (!hits[i].where) hits[i].where = placeAt(r.text, at, sc);
    });
  }
  return marks
    .map(({ l }, i) => ({ start: l.start, end: l.end, value: l.value, raw: l.raw, where: hits[i].where ?? "unused", scenarios: hits[i].scenarios }))
    .filter((t) => t.scenarios.length > 0);
}

/** Plain text between tags, trimmed (the surrounding whitespace stays where it is). */
function findRawText(source: string): Array<{ start: number; end: number; value: string }> {
  const out: Array<{ start: number; end: number; value: string }> = [];
  const tagRe = /\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}|\{#[\s\S]*?#\}/g;
  let last = 0;
  // One piece per line, split around special tokens like <|start|>, <think> or [INST].
  const take = (from: number, to: number) => {
    const text = source.slice(from, to);
    const piece = /[^\n]+/g;
    for (const line of text.matchAll(piece)) {
      const parts = line[0].split(/(<\|[^|>\n]*\|>|<\/?[A-Za-z_][\w-]*>|\[\/?[A-Z_]+\])/);
      let at = from + line.index!;
      for (const part of parts) {
        const lead = part.length - part.trimStart().length;
        const value = part.trim();
        if (value && !/^(<\|[^|>]*\|>|<\/?[A-Za-z_][\w-]*>|\[\/?[A-Z_]+\])$/.test(value)) out.push({ start: at + lead, end: at + lead + value.length, value });
        at += part.length;
      }
    }
  };
  for (const m of source.matchAll(tagRe)) {
    if (m.index! > last) take(last, m.index!);
    last = m.index! + m[0].length;
  }
  if (last < source.length) take(last, source.length);
  // Text inside {% raw %} or {% generation %}-style blocks is still template output; nothing else to skip.
  return out;
}

/** The template searches text for this value (split, startswith, `x in y`…) rather than printing it. */
function isPattern(source: string, name: string): boolean {
  const n = escRe(name);
  return new RegExp(String.raw`\.(?:split|startswith|endswith|replace|find|count)\(\s*${n}\b|\b${n}\s+(?:not\s+)?in\s|\s(?:not\s+)?in\s+${n}\b`).test(source);
}

/** A top-level value the template sets again later: internal state, not a setting. */
export function isReassigned(source: string, name: string): boolean {
  return (source.match(new RegExp(String.raw`\bset\s+${escRe(name)}\s*=`, "g")) ?? []).length > 1;
}

/** The text that differs between two renders, and where it sits. */
function diffText(a: string, b: string): { at: number; added: string; removed: string } | null {
  if (a === b) return null;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let ja = a.length;
  let jb = b.length;
  while (ja > i && jb > i && a[ja - 1] === b[jb - 1]) {
    ja--;
    jb--;
  }
  return { at: i, removed: a.slice(i, ja), added: b.slice(i, jb) };
}

/** For settings without a written description: what changes when they change. */
function probeSettings(c: Compiled, family: Family, settings: Setting[]): Record<string, Usage> {
  const out: Record<string, Usage> = {};
  for (const s of settings) {
    if (s.known || !s.hasEffect) continue;
    let from: unknown;
    let to: unknown;
    if (s.kind === "boolean") [from, to] = [false, true];
    else if (s.kind === "select") [from, to] = [s.defaultValue ?? s.options[0], s.options.find((o) => o !== (s.defaultValue ?? s.options[0]))];
    else if (s.kind === "number") [from, to] = [typeof s.defaultValue === "number" ? s.defaultValue : 0, typeof s.defaultValue === "number" ? s.defaultValue * 2 + 1 : 4096];
    else if (s.kind === "text") [from, to] = ["", "\u27e6ectT\u27e7"];
    else continue;
    for (const sc of PROBE_SCENARIOS()) {
      const a = renderScenario(c, sc, { [s.name]: from }, family);
      const b = renderScenario(c, sc, { [s.name]: to }, family);
      if (!a.ok || !b.ok) continue;
      const d = diffText(a.text, b.text);
      if (!d) continue;
      out[`default:${s.name}`] = {
        where: placeAt(b.text, d.at, sc),
        when: [],
        added: s.kind === "text" ? undefined : shorten(d.added) || undefined,
        removed: s.kind === "text" ? undefined : shorten(d.removed) || undefined,
      };
      break;
    }
  }
  return out;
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
    tables: [],
    builtInText: [],
    usage: {},
    stats: { chars: source.length, lines: source.split("\n").length, macros: 0 },
  };
  if (!c.template) {
    base.problems.push({
      id: "parse",
      severity: "error",
      title: "This template can't be read",
      detail: `@huggingface/jinja (the reader LM Studio uses) can't parse it: ${c.parseError}`,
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
    // Also keep choice settings with a written default even when the sample chats don't show their
    // effect (e.g. options that only matter with tools): they are real options the template offers.
    .filter((s) => s.hasEffect || s.known || s.breaks.length > 0 || (s.kind === "select" && s.writtenDefault !== undefined))
    .sort((a, b) => Number(b.known) - Number(a.known) || a.name.localeCompare(b.name));

  // Constants: top-level `set` literals that the rest of the template uses.
  // A constant that a select setting falls back to must be one of that setting's values.
  const fallbackOf = new Map<string, Setting>();
  for (const s of base.settings) if (s.kind === "select") for (const k of fallbackConstants(source, s.name)) fallbackOf.set(k, s);
  const allLists = scan.stringLists.map((l) => [...new Set(l.values)]);
  base.constants = scan.constants
    .filter((k) => findConstant(source, k.name) && !names.has(k.name) && !isReassigned(source, k.name))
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
  base.tables = findNumberTables(source);
  base.usage = {
    ...probeConstants(source, family, base.constants, base.settings),
    ...probeSettings(c, family, base.settings),
    ...probeTables(source, family, base.tables, base.settings),
  };
  base.builtInText = findBuiltInText(source, family, base.systemPrompt);

  // Problems -------------------------------------------------------------
  if (c.compat) {
    const what = c.compat.applied.map((x) => `${x.rule.advanced} (${x.count}×)`).join("; ");
    base.problems.push({
      id: "compat",
      severity: "error",
      title: "LM Studio can't read this template",
      detail: `As published it fails to parse in @huggingface/jinja (used by LM Studio): ${c.compat.rawError} Rewriting ${what} makes it parse with identical behavior.`,
      fix: { label: "Swap the unsupported syntax for its exact equivalent", edits: [{ kind: "compat" }] },
    });
  }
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

  if (base.settings.length === 0 && base.systemPrompt.length === 0 && base.constants.length === 0 && base.tables.length === 0 && base.builtInText.length === 0) {
    base.problems.push({
      id: "nothing",
      severity: "info",
      title: "Nothing to configure",
      detail: "This template has no options: it formats the conversation the same way every time.",
    });
  }

  return base;
}
