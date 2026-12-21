/**
 * Turns an Analysis into what the app shows: categories of controls, each described in two voices
 * (Easy and Advanced), plus plain-language notices. No template code appears in any of it.
 */
import { fallbackConstants, type Analysis, type Problem, type Setting, type Usage } from "./analyze";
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
  | { kind: "literal"; start: number; end: number }
  | { kind: "number"; start: number; end: number }
  | { kind: "text"; start: number; end: number };

export interface Item {
  /** Stable key, also the key of this item's edit. */
  key: string;
  /** Shown in an empty text field when the template computes the default itself (e.g. today's date). */
  placeholder?: { easy: string; advanced: string };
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

function settingItem(s: Setting, a?: Analysis): Item {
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

  // No written description: say what testing showed it does.
  const u = a?.usage[`default:${s.name}`];
  if (!known && category !== "modes") {
    const found = settingVoices(s, u);
    easy = { ...easy, ...found.easy };
    advanced = { ...advanced, ...found.advanced };
  }

  const breaks = s.breaks.map((b) => ({
    value: b.value,
    easy: `Setting this to ${showValue(b.value, "easy")} makes the model fail.`,
    advanced: `${s.name} = ${JSON.stringify(b.value)} raises: ${b.error}`,
  }));

  const placeholder =
    control.type === "text" && s.defaultValue === undefined
      ? /date/i.test(s.name)
        ? { easy: "Filled in automatically with today's date", advanced: "Computed by the template (e.g. strftime_now) or sent by the app" }
        : { easy: "Empty unless your chat app sends it", advanced: "Undefined unless passed as a kwarg" }
      : undefined;
  return {
    placeholder,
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

function constantItem(a: Analysis, k: Analysis["constants"][number], snippet: string, fallbackFor: string | null): Item {
  const thinkingFallback = fallbackFor !== null && THINKING_SWITCHES.includes(fallbackFor);
  const control: Control =
    k.options.length > 1 ? controlForOptions(k.options)
      : k.valueKind === "number" ? { type: "number" }
        : { type: "text", multiline: String(k.value).length > 60 };
  const u = a.usage[`constant:${k.name}`];
  const category: CategoryId = u?.where === "instructions" && !thinkingFallback ? "instructions" : guessCategory(k.name);
  return {
    key: `constant:${k.name}`,
    name: k.name,
    category,
    control,
    defaultValue: k.value,
    ...constantVoices(a, k, thinkingFallback ? fallbackFor : null),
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
    return {
      id: p.id,
      severity: p.severity,
      easy: {
        title: "This template can't be read",
        detail: "It uses something LM Studio's template reader doesn't understand, and this app reads templates the same way, so LM Studio will show an error for this model too. The app doesn't know a safe way to fix this one yet.",
      },
      advanced: adv,
    };
  }
  if (p.id === "compat") {
    return {
      id: p.id,
      severity: p.severity,
      easy: {
        title: "LM Studio can't read this template",
        detail: "It uses a way of writing a check that LM Studio doesn't understand, so the model won't load its template there. Fix it swaps that for a version that means exactly the same thing, so the model behaves the same.",
      },
      advanced: adv,
      fix: p.fix && { easy: "Fix it", advanced: `Fix: ${p.fix.label}`, edits: p.fix.edits },
    };
  }
  if (p.id.startsWith("base-")) {
    const when: Record<string, string> = {
      chat: "in normal chats",
      "no-system": "in chats without a system prompt",
      "multi-turn": "in longer chats",
      tools: "when tools are used",
    };
    const phrase = when[p.id.slice(5)] ?? "in some chats";
    const unsupported = /Unknown (?:\w+ )?(filter|test)[^:]*: (\w+)/.exec(p.detail);
    return {
      id: p.id,
      severity: p.severity,
      easy: unsupported
        ? {
            title: `This model fails ${phrase} in LM Studio`,
            detail: `The template uses a feature (the "${unsupported[2]}" ${unsupported[1]}) that LM Studio's template reader doesn't support, so it will show an error ${phrase}. There's no safe swap for it, so only the model maker can fix this. Everything else works.`,
          }
        : { title: `This model fails ${phrase}`, detail: `Even before you change anything, the template stops with an error ${phrase}.` },
      advanced: adv,
    };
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
    ...a.settings.map((s) => settingItem(s, a)),
    ...promptItems(a),
    ...a.constants.map((k) => constantItem(a, k, snippetFor(k.name), fallbackSetting(a, k.name))),
    ...tableItems(a),
    ...builtInItems(a),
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
// ------------------------------------------------------------------ number tables and built-in text

function tableItems(a: Analysis): Item[] {
  const items: Item[] = [];
  for (const t of a.tables) {
    for (const e of t.entries) {
      const u = a.usage[`number:${e.start}`];
      const rendered = u && u.where !== "unused";
      const owner = u?.when[0]?.setting;
      // Numbers the sample chats never showed go under Other settings, not next to the main controls.
      const category: CategoryId = !rendered ? "other" : owner ? (KNOWN_SETTINGS[owner]?.category ?? guessCategory(owner)) : guessCategory(t.name);
      const prefix = (u?.added ?? "").replace(/[\s:=]+$/, "").trim();
      const named = /^[A-Za-z][A-Za-z ()-]{2,32}$/.test(prefix) ? prefix : "";
      const when = rendered && u!.when.length ? ` when ${whenEasy(a, u!.when)}` : "";
      const thinking = category === "thinking";
      items.push({
        key: `number:${e.start}`,
        name: `${t.name}.${e.key}`,
        category,
        control: { type: "number" },
        defaultValue: e.value,
        easy: {
          label: named ? `${named} at ${prettyOption(e.key)}` : `${prettyName(t.name)}: ${prettyOption(e.key)}`,
          what: rendered
            ? (named ? `The number the model is told as "${named}: ${e.value}"` : `A number added to ${PLACE_EASY[u!.where]}`) + `${when}.`
            : `A number the template keeps for "${prettyOption(e.key)}". It made no visible difference in the sample chats.`,
          effect: rendered
            ? thinking
              ? "A higher number should make the model think longer and harder at this level, a lower one shorter. The model was trained on the original numbers, so stay near them."
              : "The model reads this number at that setting. Stay near the original unless you know what it does."
            : "Leave it unless you know what it's for.",
        },
        advanced: {
          label: `${t.name}['${e.key}']`,
          what: `Entry in the number table ${t.name}` +
            (rendered ? `, rendered into ${PLACE_ADV[u!.where]}${named ? ` as "${named}: N"` : ""}${u!.when.length ? ` when ${whenAdv(u!.when)}` : ""} (found by testing).` : "; not rendered in any tested scenario."),
          effect: "",
        },
        needsAi: false,
        aiSnippet: "",
        noEffect: !rendered,
        breaks: [],
        target: { kind: "number", start: e.start, end: e.end },
      });
    }
  }
  return items;
}

function builtInItems(a: Analysis): Item[] {
  const counts = new Map<string, number>();
  return a.builtInText.map((t) => {
    const chat = t.scenarios.some((id) => id !== "tools");
    const identity = /^\s*you are\b/i.test(t.value);
    const kind = identity ? "identity" : !chat ? "tools" : t.where === "reply" ? "reply" : "instruction";
    const base = { identity: "Who the model says it is", tools: "Tool instructions", reply: "Reply opener", instruction: "Built-in instruction" }[kind];
    const n = (counts.get(base) ?? 0) + 1;
    counts.set(base, n);
    const label = n > 1 ? `${base} ${n}` : base;
    const always = ["chat", "no-system"].every((id) => t.scenarios.includes(id));
    const easy: Voice = {
      identity: {
        label,
        what: `The sentence${always ? " at the start of every chat" : ""} that tells the model who it is.`,
        effect: "Change it and the model will introduce and describe itself differently.",
      },
      tools: {
        label,
        what: "Text the model is given when tools are available, explaining how to use them.",
        effect: "Rewrite it to change how the model is told to use tools. Keep any tool names and formats it mentions.",
      },
      reply: { label, what: "Text placed at the start of the model's reply.", effect: "The model continues from this text, so it changes how replies begin." },
      instruction: {
        label,
        what: `A sentence the template adds to the model's instructions ${always ? "in every chat" : "in some chats"}.`,
        effect: "The model reads exactly what you write here. Rewrite or remove it to change that part of its instructions.",
      },
    }[kind];
    return {
      key: `${t.raw ? "text" : "literal"}:${t.start}`,
      name: "",
      category: (kind === "tools" ? "tools" : "instructions") as CategoryId,
      control: { type: "text" as const, multiline: t.value.length > 60 },
      defaultValue: t.value,
      easy,
      advanced: {
        label: identity ? "Identity literal" : kind === "tools" ? "Tool-section literal" : "Built-in string literal",
        what: `${t.raw ? "Template text" : "String literal"} rendered into ${PLACE_ADV[t.where] || "the prompt"} in scenarios: ${t.scenarios.join(", ")} (found by testing).`,
        effect: "Edits replace the rendered text verbatim.",
      },
      needsAi: false,
      aiSnippet: "",
      noEffect: false,
      breaks: [],
      target: t.raw ? { kind: "text" as const, start: t.start, end: t.end } : { kind: "literal" as const, start: t.start, end: t.end },
    };
  });
}

// ------------------------------------------------------------------ wording from tested usage

const PLACE_EASY = {
  instructions: "the model's instructions",
  reply: "the start of the model's reply",
  conversation: "the conversation, between messages",
  pattern: "",
  unused: "",
} as const;
const PLACE_ADV = {
  instructions: "the preamble before the user turn (system block)",
  reply: "the generation prompt after the last user turn",
  conversation: "the message stream between turns",
  pattern: "",
  unused: "",
} as const;

function easyLabelOf(a: Analysis, name: string): string {
  const s = a.settings.find((x) => x.name === name);
  if (s && s.kind === "select" && s.options.filter((o) => !isEffortWord(o)).length > 4) return "Mode";
  return KNOWN_SETTINGS[name]?.easy.label ?? prettyName(name);
}

function listValues(values: string[], max = 3): string {
  if (values.length <= max) return values.length === 1 ? values[0] : `${values.slice(0, -1).join(", ")} or ${values[values.length - 1]}`;
  return `${values.slice(0, max).join(", ")} or ${values.length - max} other${values.length - max > 1 ? "s" : ""}`;
}

function whenEasy(a: Analysis, when: Usage["when"]): string {
  return when
    .map((w) => {
      const label = easyLabelOf(a, w.setting);
      if (w.values.length === 1 && typeof w.values[0] === "boolean") return `"${label}" is ${w.values[0] ? "on" : "off"}`;
      return `"${label}" is set to ${listValues(w.values.map((v) => prettyOption(String(v))))}`;
    })
    .join(" and ");
}

function whenAdv(when: Usage["when"]): string {
  return when.map((w) => `${w.setting} ∈ {${w.values.slice(0, 6).map((v) => JSON.stringify(v)).join(", ")}${w.values.length > 6 ? ", …" : ""}}`).join(" and ");
}

function constantVoices(a: Analysis, k: Analysis["constants"][number], thinkingFallbackFor: string | null): { easy: Voice; advanced: Voice } {
  const label = prettyName(k.name);
  const decl = `Top-level constant ({% set ${k.name} = … %})`;
  if (thinkingFallbackFor) {
    return {
      easy: {
        label: "Mode when thinking is off",
        what: "What the model falls back to when thinking is turned off.",
        effect: "It needs to be one of the choices below, or turning thinking off makes the model fail. The Fix button picks a safe one.",
      },
      advanced: {
        label: k.name,
        what: `${decl}, one of ${k.options.length} listed values. Used as the fallback when ${thinkingFallbackFor} is false (found by testing).`,
        effect: k.outsideOptions ? "Its current value is not in the list the template accepts." : "",
      },
    };
  }
  // The default for a setting the chat app can send.
  const owner = a.settings.find((s) => fallbackConstants(a.source, s.name).includes(k.name));
  if (owner) {
    const ol = easyLabelOf(a, owner.name);
    return {
      easy: {
        label: `Default ${ol.toLowerCase()}`,
        what: `The ${ol.toLowerCase()} the model uses when your chat app doesn't choose one.`,
        effect: `Pick the one you want most chats to use. Your chat app can still choose a different one for a chat.`,
      },
      advanced: {
        label: k.name,
        what: `${decl}; the fallback for ${owner.name} when it is not passed.`,
        effect: k.outsideOptions ? "Its current value is not in the list the template accepts." : `Changes the value used when ${owner.name} is undefined.`,
      },
    };
  }
  const u = a.usage[`constant:${k.name}`];
  if (u && u.where !== "unused" && u.where !== "pattern") {
    const cond = u.when.length ? ` when ${whenEasy(a, u.when)}` : "";
    const label = textLabel(k.name, u) ?? prettyName(k.name);
    const place = PLACE_EASY[u.where];
    const easy: Voice =
      u.where === "reply"
        ? {
            label,
            what: `Text placed at the start of the model's reply${cond}.`,
            effect: "The model carries on from this text, so editing it changes how its replies begin.",
          }
        : {
            label,
            what: (u.when.length ? `The text added to ${place}${cond}.` : `Text that's always added to ${place}.`) +
              (String(k.value).trim() === "" ? " It's empty right now, so nothing extra is added. Write something to add it." : ""),
            effect: u.when.length
              ? `Rewrite it to change what the model is told at that setting${u.when.some((w) => w.values.every((v) => typeof v === "string" && isEffortWord(v))) ? ", for example to make it think longer, shorter or in a different style" : ""}. Other settings keep their own text.`
              : "Rewrite it to change what the model is told in every chat.",
          };
    return {
      easy,
      advanced: {
        label: k.name,
        what: `${decl}. Rendered into ${PLACE_ADV[u.where]}${u.when.length ? ` when ${whenAdv(u.when)}` : " in every tested scenario"} (found by testing).`,
        effect: "Edits change that rendered text verbatim.",
      },
    };
  }
  if (u && u.where === "pattern") {
    return {
      easy: {
        label: `Typed code "${String(k.value)}"`,
        what: `Part of a code the template looks for in your messages (currently "${String(k.value)}"). It's never shown to the model as text.`,
        effect: "Changing it changes what you have to type in a message to trigger that code. Leave it unless you want a different code.",
      },
      advanced: { label: k.name, what: `${decl}. Used as a match pattern (split/startswith/in) on message text; not rendered.`, effect: "" },
    };
  }
  if (u && u.where === "unused") {
    return {
      easy: {
        label,
        what: "Text this template only uses in situations the sample chats didn't include, like tools, pictures or very long chats.",
        effect: "Edits only matter in those situations.",
      },
      advanced: { label: k.name, what: `${decl}. Not rendered in any tested scenario or setting combination.`, effect: "" },
    };
  }
  return {
    easy: {
      label,
      what: k.options.length > 1
        ? `One of the template's built-in choices (${listValues(k.options.map(prettyOption))}).`
        : "A number the template uses internally.",
      effect: k.options.length > 1
        ? "The template checks this against its list of choices, so pick one from the list."
        : "It made no visible difference in the sample chats, so leave it unless you know what it's for.",
    },
    advanced: {
      label: k.name,
      what: `${decl}${k.options.length > 1 ? `, one of ${k.options.length} listed values` : ""}.`,
      effect: k.outsideOptions ? "Its current value is not in the list the template accepts." : "",
    },
  };
}

/** "Instructions for Medium" when a text belongs to one choice of a setting. */
function textLabel(name: string, u: Usage): string | null {
  if (u.when.length !== 1) return null;
  const values = u.when[0].values.filter((v): v is string => typeof v === "string");
  if (!values.length) return null;
  const suffix = name.toLowerCase().split(/[_-]/).pop() ?? "";
  const own = values.find((v) => v.toLowerCase() === suffix);
  const kind = u.where === "reply" ? "Reply opener" : "Instructions";
  if (own) return `${kind} for ${prettyOption(own)}${values.length > 1 ? ` (+${values.length - 1})` : ""}`;
  if (values.length <= 2) return `${kind} for ${values.map(prettyOption).join(" and ")}`;
  return null;
}

function settingVoices(s: Setting, u: Usage | undefined): { easy: Partial<Voice>; advanced: Partial<Voice> } {
  if (!u || u.where === "unused") {
    return {
      easy: {
        what: "A setting your chat app can send. It only matters in situations the sample chats didn't include, like tools, pictures or long chats.",
        effect: "Leave it as is unless you use those features.",
      },
      advanced: { what: `Template kwarg (${s.kind}); no render difference across the sample scenarios.`, effect: "" },
    };
  }
  const place = PLACE_EASY[u.where];
  const added = u.added ? `"${u.added}"` : "";
  const removed = u.removed ? `"${u.removed}"` : "";
  if (s.kind === "boolean") {
    return {
      easy: {
        what: added
          ? `When on, this is added to ${place}: ${added}`
          : removed ? `When on, this is taken out of ${place}: ${removed}` : `Changes ${place}.`,
        effect: added
          ? "Turn it on if you want the model to get that text; off leaves it out."
          : "Turn it off if you want the model to keep that text.",
      },
      advanced: {
        what: `Boolean kwarg. true vs false changes ${PLACE_ADV[u.where]}${added ? `; true adds ${added}` : ""}${removed ? `; true removes ${removed}` : ""}.`,
        effect: "",
      },
    };
  }
  if (s.kind === "text") {
    return {
      easy: { what: `Text your chat app can send. It's placed in ${place}.`, effect: "Whatever you write here is what the model reads there." },
      advanced: { what: `String kwarg, rendered into ${PLACE_ADV[u.where]}.`, effect: "" },
    };
  }
  if (s.kind === "number") {
    return {
      easy: {
        what: `A number that changes ${place}.`,
        effect: added || removed ? `For example, changing it from the default turned ${removed || "nothing"} into ${added || "nothing"}.` : "",
      },
      advanced: { what: `Numeric kwarg affecting ${PLACE_ADV[u.where]}.`, effect: "" },
    };
  }
  return {
    easy: {
      what: `Each choice changes ${place}.`,
      effect: added ? `For example, switching away from the default puts this in: ${added}` : "",
    },
    advanced: { what: `Select kwarg with ${s.options.length} values affecting ${PLACE_ADV[u.where]}.`, effect: "" },
  };
}

function fallbackSetting(a: Analysis, constant: string): string | null {
  const p = a.problems.find((x) => x.id.startsWith("break-") && x.fix?.edits.some((e) => e.kind === "constant" && e.name === constant));
  return p ? p.id.slice(6) : null;
}

function rank(it: Item): number {
  const k = it.target.kind;
  return k === "default" ? (it.needsAi ? 1 : 0) : k === "number" ? (it.noEffect ? 3 : 0.3) : k === "literal" || k === "text" ? 0.5 : 2;
}

/**
 * The thinking part of a saved file's name: "think_low", "think_off" or "think_on" when thinking is one
 * of the changes, else null. Almost every model has this option, so the name says it, and the change
 * count tells how many other changes there are: "3c_think_low" = thinking set to Low plus 2 others.
 */
export function thinkingTag(p: Presentation, valueOf: (it: Item) => EditValue | undefined): string | null {
  const items = p.categories.flatMap((c) => c.items);
  const toggle = items.find((it) => it.target.kind === "default" && THINKING_SWITCHES.includes(it.name) && it.control.type === "toggle");
  const effort =
    items.find((it) => it.category === "thinking" && it.control.type === "slider") ??
    items.find((it) => it.target.kind === "default" && /effort|reason|think/i.test(it.name) && (it.control.type === "cards" || it.control.type === "segmented"));
  const changed = (it: Item | undefined) => Boolean(it) && JSON.stringify(valueOf(it!)) !== JSON.stringify(it!.defaultValue);
  const on = toggle ? valueOf(toggle) : undefined;
  if (changed(toggle) && on === false) return "think_off";
  const level = effort ? valueOf(effort) : undefined;
  if (changed(effort) && typeof level === "string" && isEffortWord(level)) return `think_${level.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`;
  if (changed(toggle) && on === true) return "think_on";
  return null;
}

/** "Muse-Glimmer-1.5-30B 3c_think_low.jinja": the model, how many changes, and the thinking setting. */
export function saveFileName(model: string, changes: number, think: string | null): string {
  return `${model} ${[`${changes}c`, think].filter(Boolean).join("_")}.jinja`;
}

/** The key an edit is stored under in the app: the same key as the item that owns it. */
export function editKey(e: Edit): string {
  switch (e.kind) {
    case "default":
      return `default:${e.name}`;
    case "constant":
      return `constant:${e.name}`;
    case "literal":
      return `literal:${e.start}`;
    case "number":
      return `number:${e.start}`;
    case "text":
      return `text:${e.start}`;
    case "compat":
      return "compat";
  }
}

export function makeEdit(target: EditTarget, value: EditValue): Edit {
  switch (target.kind) {
    case "default":
      return { kind: "default", name: target.name, value };
    case "constant":
      return { kind: "constant", name: target.name, value: value as string | number };
    case "literal":
      return { kind: "literal", start: target.start, end: target.end, value: String(value) };
    case "number":
      return { kind: "number", start: target.start, end: target.end, value: Number(value) };
    case "text":
      return { kind: "text", start: target.start, end: target.end, value: String(value) };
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

/**
 * Best guess at the changes that turn `original` into `current` when `current` wasn't written by this
 * app: settings and values found under the same name in both, plus the LM Studio syntax fix when the
 * original needs it and `current` doesn't. Text changes can't be matched this way.
 */
export function changesByName(original: Presentation, current: Presentation): Edit[] {
  const cur = new Map(current.categories.flatMap((c) => c.items).map((i) => [i.key, i]));
  const out: Edit[] = [];
  for (const it of original.categories.flatMap((c) => c.items)) {
    if (it.target.kind !== "default" && it.target.kind !== "constant") continue;
    const c = cur.get(it.key);
    if (!c || c.defaultValue === undefined || JSON.stringify(c.defaultValue) === JSON.stringify(it.defaultValue)) continue;
    out.push(makeEdit(it.target, c.defaultValue));
  }
  if (original.notices.some((n) => n.id === "compat") && !current.notices.some((n) => n.id === "compat")) out.push({ kind: "compat" });
  return out;
}
