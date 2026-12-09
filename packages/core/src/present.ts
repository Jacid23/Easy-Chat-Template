/**
 * Turns an Analysis into what the app shows: categories of controls, each described in two voices
 * (Easy and Advanced), plus plain-language notices. No template code appears in any of it.
 */
import type { Analysis, Problem, Setting } from "./analyze";
import type { Edit, EditValue } from "./edit";
import { CATEGORIES, KNOWN_SETTINGS, THINKING_SWITCHES, guessCategory, prettyName, type CategoryId, type CategoryInfo, type Voice } from "./known";
import type { VerifyReport } from "./verify";

export type Mode = "easy" | "advanced";

export type Control =
  | { type: "toggle" }
  | { type: "slider"; stops: string[] }
  | { type: "range"; min: number; max: number; step: number }
  | { type: "segmented"; options: string[] }
  | { type: "cards"; groups: Array<{ title: string; options: string[] }> }
  | { type: "number" }
  | { type: "text"; multiline: boolean }
  | { type: "checklist"; options: string[] };

export type EditTarget =
  | { kind: "default"; name: string }
  | { kind: "constant"; name: string }
  | { kind: "literal"; start: number; end: number };

export interface Item {
  /** Stable key, also the key of this item's edit. */
  key: string;
  /** Variable name, or "" for text pieces of the system prompt. */
  name: string;
  category: CategoryId;
  control: Control;
  /** The original template's value: what the Default tag marks. */
  defaultValue: EditValue | undefined;
  easy: Voice;
  advanced: Voice;
  /** The descriptions are placeholders until AI writes them. */
  needsAi: boolean;
  /** Template lines that use it, sent to AI for a description. Never shown. */
  aiSnippet: string;
  sentBy?: string;
  /** No sample conversation changed when it changed. */
  noEffect: boolean;
  /** Values that make the template fail, in both voices. */
  breaks: Array<{ value: EditValue; easy: string; advanced: string }>;
  target: EditTarget;
}

export interface CategoryView {
  info: CategoryInfo;
  items: Item[];
}

export interface Notice {
  id: string;
  severity: Problem["severity"];
  easy: { title: string; detail: string };
  advanced: { title: string; detail: string };
  fix?: { easy: string; advanced: string; edits: Edit[] };
}

export interface Presentation {
  categories: CategoryView[];
  notices: Notice[];
  itemCount: number;
}

// ------------------------------------------------------------------ values

const EFFORT_ORDER = [
  "off", "none", "disabled", "minimal", "min", "lowest", "low", "medium", "med", "default", "auto",
  "high", "higher", "xhigh", "max", "maximum", "ultra", "xultra",
];
const effortRank = (o: string) => EFFORT_ORDER.indexOf(o.toLowerCase());
export const isEffortWord = (o: string) => effortRank(o) >= 0;

/** Readable form of a value, for buttons and the Default tag. */
export function showValue(v: EditValue | undefined, mode: Mode): string {
  if (v === undefined) return mode === "easy" ? "Not set" : "undefined";
  if (v === null) return mode === "easy" ? "None" : "none";
  if (typeof v === "boolean") return mode === "easy" ? (v ? "On" : "Off") : String(v);
  if (Array.isArray(v)) return v.length ? v.join(", ") : mode === "easy" ? "None" : "[]";
  if (typeof v === "string" && mode === "easy") return /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i.test(v) ? prettyName(v) : v;
  return String(v);
}

/** "agi-pkd-vader-comedy" -> "AGI · PKD + Vader + Comedy"; "xultra" stays readable. */
export function prettyOption(o: string): string {
  const parts = o.split("-").filter(Boolean);
  if (parts.length === 1) return prettyName(o);
  const head = parts[0].toLowerCase() === "agi" ? "AGI · " : "";
  const rest = head ? parts.slice(1) : parts;
  return head + rest.map((p) => prettyName(p)).join(" + ");
}

function groupOptions(options: string[]): Array<{ title: string; options: string[] }> {
  const effort = options.filter(isEffortWord).sort((a, b) => effortRank(a) - effortRank(b));
  const mixes = options.filter((o) => !isEffortWord(o) && o.includes("-"));
  const modes = options.filter((o) => !isEffortWord(o) && !o.includes("-"));
  return [
    { title: "Modes", options: modes },
    { title: "Mixes", options: mixes },
    { title: "Effort levels", options: effort },
  ].filter((g) => g.options.length > 0);
}

function controlForOptions(options: string[]): Control {
  const unique = [...new Set(options)];
  if (unique.length >= 3 && unique.length <= 8 && unique.every(isEffortWord)) {
    return { type: "slider", stops: [...unique].sort((a, b) => effortRank(a) - effortRank(b)) };
  }
  if (unique.length <= 4) return { type: "segmented", options: unique };
  return { type: "cards", groups: unique.length > 10 ? groupOptions(unique) : [{ title: "", options: unique }] };
}

/** Finds a range like `in [0.0, 0.99]` near the setting. */
function findRange(snippet: string): { min: number; max: number; step: number } | null {
  const m = snippet.match(/\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]/);
  if (!m) return null;
  const min = Number(m[1]);
  const max = Number(m[2]);
  if (!(max > min)) return null;
  const decimals = Math.max((m[1].split(".")[1] ?? "").length, (m[2].split(".")[1] ?? "").length);
  return { min, max, step: decimals ? 10 ** -decimals : 1 };
}

// ------------------------------------------------------------------ items

function settingItem(s: Setting): Item {
  const known = KNOWN_SETTINGS[s.name];
  let category: CategoryId = known?.category ?? guessCategory(s.name);
  let easy: Voice = known ? { ...known.easy } : { label: prettyName(s.name), what: "", effect: "" };
  let advanced: Voice = known
    ? { label: s.name, ...known.advanced }
    : { label: s.name, what: `Template kwarg (${s.kind}).`, effect: "" };

  let control: Control;
  switch (s.kind) {
    case "boolean":
      control = { type: "toggle" };
      break;
    case "select":
      control = controlForOptions(s.options);
      break;
    case "number": {
      const r = findRange(s.snippet);
      control = r ? { type: "range", ...r } : { type: "number" };
      break;
    }
    case "list":
      control = { type: "checklist", options: s.options };
      break;
    default:
      control = { type: "text", multiline: typeof s.defaultValue === "string" && s.defaultValue.length > 60 };
  }

  // An "effort" setting that is really a list of personas and styles (e.g. DavidAU) is a mode picker.
  if (s.kind === "select" && s.options.filter((o) => !isEffortWord(o)).length > 4) {
    category = "modes";
    easy = {
      label: "Mode",
      what: "Picks one of this model's built-in modes: thinking styles, personalities and mixes of them.",
      effect: "Each mode adds its own instructions, so it changes how the model thinks, sounds and what it focuses on.",
    };
    advanced = {
      label: s.name,
      what: `Select kwarg with ${s.options.length} values; each maps to text injected into the system prompt.`,
      effect: "The chosen value selects which mode/persona block the template renders.",
    };
  }

  const breaks = s.breaks.map((b) => ({
    value: b.value,
    easy: `Setting this to ${showValue(b.value, "easy")} makes the model fail.`,
    advanced: `${s.name} = ${JSON.stringify(b.value)} raises: ${b.error}`,
  }));

  return {
    key: `default:${s.name}`,
    name: s.name,
    category,
    control,
    defaultValue: s.defaultValue,
    easy,
    advanced,
    needsAi: !known,
    aiSnippet: s.snippet,
    sentBy: s.sentBy,
    noEffect: !s.hasEffect,
    breaks,
    target: { kind: "default", name: s.name },
  };
}

function constantItem(k: Analysis["constants"][number], snippet: string, fallbackFor: string | null): Item {
  const thinkingFallback = fallbackFor !== null && THINKING_SWITCHES.includes(fallbackFor);
  const control: Control =
    k.options.length > 1 ? controlForOptions(k.options)
      : k.valueKind === "number" ? { type: "number" }
        : { type: "text", multiline: String(k.value).length > 60 };
  return {
    key: `constant:${k.name}`,
    name: k.name,
    category: guessCategory(k.name),
    control,
    defaultValue: k.value,
    easy: thinkingFallback
      ? {
          label: prettyName(k.name),
          what: "What the model falls back to when thinking is turned off.",
          effect: "It needs to be one of the choices below, or turning thinking off makes the model fail. The Fix button picks a safe one.",
        }
      : {
          label: prettyName(k.name),
          what: "A value set inside this template.",
          effect: k.options.length > 1 ? "Picking a different one changes what the template does with it." : "Changing it changes the text or behavior the template builds from it.",
        },
    advanced: {
      label: k.name,
      what: `Top-level constant ({% set ${k.name} = … %})${k.options.length > 1 ? `, one of ${k.options.length} listed values` : ""}.` +
        (thinkingFallback ? ` Used as the fallback when ${fallbackFor} is false (found by testing).` : ""),
      effect: k.outsideOptions ? "Its current value is not in the list the template accepts." : "",
    },
    needsAi: true,
    aiSnippet: snippet,
    noEffect: false,
    breaks: [],
    target: { kind: "constant", name: k.name },
  };
}

function promptItems(a: Analysis): Item[] {
  const known = KNOWN_SETTINGS.default_system_message;
  const many = a.systemPrompt.length > 1;
  return a.systemPrompt.map((p, i) => ({
    key: `literal:${p.start}`,
    name: "",
    category: "instructions" as const,
    control: { type: "text" as const, multiline: true },
    defaultValue: p.value,
    easy: {
      label: many ? `Built-in instructions, part ${i + 1}` : known.easy.label,
      what: many
        ? `${known.easy.what} This part is joined with ${a.systemPrompt.length - 1} other part${a.systemPrompt.length > 2 ? "s" : ""} and things like today's date.`
        : known.easy.what,
      effect: known.easy.effect,
    },
    advanced: {
      label: many ? `System prompt literal ${i + 1}` : "Default system prompt",
      what: `String literal used in the default system block${many ? `, concatenated with ${a.systemPrompt.length - 1} other literal(s) and computed values` : ""}.`,
      effect: known.advanced.effect,
    },
    needsAi: false,
    aiSnippet: "",
    noEffect: false,
    breaks: [],
    target: { kind: "literal", start: p.start, end: p.end },
  }));
}

// ------------------------------------------------------------------ notices

function notice(a: Analysis, p: Problem): Notice | null {
  const adv = { title: p.title, detail: p.detail };
  if (p.id === "parse") {
    return { id: p.id, severity: p.severity, easy: { title: "This template can't be read", detail: "It contains a mistake that stops it from working at all, so there's nothing to change until the model maker fixes it." }, advanced: adv };
  }
  if (p.id.startsWith("base-")) {
    return { id: p.id, severity: p.severity, easy: { title: "This model fails on some conversations", detail: `Even before you change anything, it can't handle "${p.title.replace(/^Fails on "|"$/g, "")}" conversations.` }, advanced: adv };
  }
  if (p.id.startsWith("break-")) {
    const name = p.id.slice(6);
    const isThinking = THINKING_SWITCHES.includes(name);
    const label = KNOWN_SETTINGS[name]?.easy.label ?? prettyName(name);
    const s = a.settings.find((x) => x.name === name);
    const value = s?.breaks[0]?.value;
    return {
      id: p.id,
      severity: p.severity,
      easy: {
        title: isThinking ? `Turning thinking ${value === false ? "off" : "on"} breaks this model` : `Some choices for "${label}" break this model`,
        detail: isThinking
          ? `When your chat app turns thinking ${value === false ? "off" : "on"}, the model can't build its prompt and every reply fails.`
          : "With those choices the model can't build its prompt and every reply fails.",
      },
      advanced: adv,
      fix: p.fix && {
        easy: "Fix it: fill in the missing value so it works both ways",
        advanced: `Fix: ${p.fix.label}`,
        edits: p.fix.edits,
      },
    };
  }
  if (p.id.startsWith("constant-")) {
    return { id: p.id, severity: p.severity, easy: { title: "An internal value is set to something the model doesn't accept", detail: `"${prettyName(p.id.slice(9))}" may cause odd behavior. You'll find it under its category below.` }, advanced: adv };
  }
  if (p.id === "opens-thinking") {
    return {
      id: p.id,
      severity: p.severity,
      easy: {
        title: "Replies start in thinking mode",
        detail: "Some chat apps then show the whole answer as \"thinking\" and leave the reply empty. If that happens, turn thinking off here or use an app that supports thinking.",
      },
      advanced: adv,
    };
  }
  if (p.id === "nothing") {
    return { id: p.id, severity: p.severity, easy: { title: "Nothing to change", detail: "This model's template works the same way every time. It has no settings." }, advanced: adv };
  }
  return { id: p.id, severity: p.severity, easy: adv, advanced: adv };
}

// ------------------------------------------------------------------ build

export function present(a: Analysis, snippetFor: (name: string) => string = () => ""): Presentation {
  const items: Item[] = [
    ...a.settings.map(settingItem),
    ...promptItems(a),
    ...a.constants.map((k) => constantItem(k, snippetFor(k.name), fallbackSetting(a, k.name))),
  ];
  // A constant already reachable as a setting, or that only holds a list of names, adds nothing.
  const settingNames = new Set(a.settings.map((s) => s.name));
  const visible = items.filter((it) => !(it.target.kind === "constant" && settingNames.has(it.name)));

  const categories = CATEGORIES.map((info) => ({ info, items: visible.filter((it) => it.category === info.id) })).filter((c) => c.items.length > 0);
  // Known, plain settings first; internal values last.
  for (const c of categories) c.items.sort((x, y) => rank(x) - rank(y));

  const notices = a.problems.map((p) => notice(a, p)).filter((n): n is Notice => n !== null);
  return { categories, notices, itemCount: visible.length };
}

/** The setting whose crash a fix to this constant repairs, if any. */
function fallbackSetting(a: Analysis, constant: string): string | null {
  const p = a.problems.find((x) => x.id.startsWith("break-") && x.fix?.edits.some((e) => e.kind === "constant" && e.name === constant));
  return p ? p.id.slice(6) : null;
}

function rank(it: Item): number {
  return it.target.kind === "default" ? (it.needsAi ? 1 : 0) : it.target.kind === "literal" ? 0.5 : 2;
}

export function makeEdit(target: EditTarget, value: EditValue): Edit {
  switch (target.kind) {
    case "default":
      return { kind: "default", name: target.name, value };
    case "constant":
      return { kind: "constant", name: target.name, value: value as string | number };
    case "literal":
      return { kind: "literal", start: target.start, end: target.end, value: String(value) };
  }
}

/** The one-line test result shown next to Save. */
export function verdict(report: VerifyReport | null, mode: Mode): { ok: boolean; text: string } | null {
  if (!report) return null;
  if (report.parseError) {
    return { ok: false, text: mode === "easy" ? "These changes broke the template. Undo the last change." : `Parse error: ${report.parseError}` };
  }
  const broken = report.rows.filter((r) => r.status === "broken");
  if (broken.length) {
    const where = [...new Set(broken.map((r) => r.scenario.toLowerCase()))].join(", ");
    return { ok: false, text: mode === "easy" ? `Careful: this breaks ${where} conversations.` : `${report.summary} (${broken.length} broken render${broken.length > 1 ? "s" : ""})` };
  }
  if (report.defaultsMatch === false) {
    return { ok: false, text: mode === "easy" ? "Tested, but a new default doesn't act as expected." : "Defaults mismatch: a baked default renders differently from sending that value." };
  }
  const fixed = report.rows.filter((r) => r.status === "fixed").length;
  if (mode === "easy") return { ok: true, text: fixed ? `Tested: works, and fixes ${fixed} problem${fixed > 1 ? "s" : ""}.` : "Tested: everything still works." };
  return { ok: true, text: `Verified: ${report.summary}.` };
}
