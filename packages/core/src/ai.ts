/**
 * AI help, local first. The engine does the reading; models only put what it found into plain words.
 * Prompts are kept small and focused because they were tuned on ~4B local models.
 */
import { compile } from "./engine";
import { renderScenario } from "./analyze";
import { SCENARIOS } from "./scenarios";
import type { Family } from "./family";

export interface AiMessage {
  role: "system" | "user";
  content: string;
}

/** Sends messages to one model and returns its text. The app supplies this (local server or frontier API). */
export type AiComplete = (messages: AiMessage[]) => Promise<string>;

export type Tier = "local" | "frontier";

export interface TieredResult<T> {
  value: T;
  tier: Tier;
  /** Why the local answer was not used, when the frontier model answered. */
  escalatedBecause?: string;
}

const SYSTEM =
  "You help people understand chat templates for local AI models. A chat template is the code that formats a " +
  "conversation before the model sees it. Users are not programmers. Answer only with the JSON requested. Be " +
  "concrete and short. Never invent behavior that is not in the text you are given.";

/** Pull the first JSON object out of a reply, tolerating code fences and stray text. */
export function parseJsonLoose(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/```(?:json)?/g, "");
  const start = cleaned.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try {
        return JSON.parse(cleaned.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const isText = (v: unknown, maxWords: number) => typeof v === "string" && v.trim().length > 0 && words(v) <= maxWords && !/\{%|%\}|\{\{/.test(v);

async function tiered<T>(
  messages: AiMessage[],
  validate: (o: Record<string, unknown>) => T | null,
  local: AiComplete | null,
  frontier: AiComplete | null,
  preferFrontier = false,
): Promise<TieredResult<T>> {
  let reason = preferFrontier ? "This task needs a stronger model" : "No local AI is set up";
  if (local && !preferFrontier) {
    try {
      const parsed = parseJsonLoose(await local(messages));
      const value = parsed ? validate(parsed) : null;
      if (value) return { value, tier: "local" };
      reason = parsed ? "The local answer was incomplete" : "The local answer wasn't valid JSON";
    } catch (e) {
      reason = `Local AI failed: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  if (!frontier) throw new Error(reason + (local ? "" : ". Set up a local AI or a frontier API key in Settings."));
  const parsed = parseJsonLoose(await frontier(messages));
  const value = parsed ? validate(parsed) : null;
  if (!value) throw new Error("The frontier model's answer was not usable");
  return { value, tier: "frontier", escalatedBecause: reason };
}

/** The exact text a menu option adds to the prompt, found by rendering it against a baseline option. */
export function optionInjection(source: string, family: Family, setting: string, option: string, baseline: string | null): string {
  const c = compile(source);
  const a = renderScenario(c, SCENARIOS[1], baseline === null ? {} : { [setting]: baseline }, family);
  const b = renderScenario(c, SCENARIOS[1], { [setting]: option }, family);
  if (!a.ok || !b.ok) return "";
  let pre = 0;
  while (pre < a.text.length && pre < b.text.length && a.text[pre] === b.text[pre]) pre++;
  let suf = 0;
  while (suf < a.text.length - pre && suf < b.text.length - pre && a.text[a.text.length - 1 - suf] === b.text[b.text.length - 1 - suf]) suf++;
  return b.text.slice(pre, b.text.length - suf).trim();
}

/** Split combined-persona text (`[PERSONA 1:] … [PERSONA 2:] …`) into its parts. */
export function splitPersonas(text: string): string[] {
  const parts = text.split(/\[PERSONA\s*\d+\s*:?\]/i).map((p) => p.trim()).filter(Boolean);
  return parts.length > 1 ? parts.slice(text.trim().match(/^\[PERSONA/i) ? 0 : 1) : [text];
}

export interface OptionDescription {
  label: string;
  summary: string;
  category: "reasoning_style" | "persona" | "persona_mix" | "effort_level" | "other";
}

const CATEGORIES = ["reasoning_style", "persona", "persona_mix", "effort_level", "other"] as const;

export function describeOption(
  input: { setting: string; option: string; injected: string },
  local: AiComplete | null,
  frontier: AiComplete | null,
): Promise<TieredResult<OptionDescription>> {
  const parts = splitPersonas(input.injected);
  const body = parts.length > 1
    ? `It combines ${parts.length} personas:\n` + parts.map((p, i) => `<persona_${i + 1}>\n${p.slice(0, 2500)}\n</persona_${i + 1}>`).join("\n")
    : `<inserted_text>\n${input.injected.slice(0, 6000)}\n</inserted_text>`;
  const prompt =
    `This template's setting "${input.setting}" has a value named "${input.option}". Selecting it inserts the text below ` +
    `into the model's system prompt. Describe it for a dropdown menu.\n\n${body}\n\n` +
    `Answer with only a JSON object: {"label": "2-4 words", "summary": "one plain sentence, max 25 words", ` +
    `"category": one of ${CATEGORIES.map((c) => `"${c}"`).join(", ")}}`;
  return tiered(
    [{ role: "system", content: SYSTEM }, { role: "user", content: prompt }],
    (o) => (isText(o.label, 6) && isText(o.summary, 40) && CATEGORIES.includes(o.category as (typeof CATEGORIES)[number])
      ? { label: String(o.label).trim(), summary: String(o.summary).trim(), category: o.category as OptionDescription["category"] }
      : null),
    local,
    frontier,
  );
}

export interface SettingDescription {
  /** Easy-mode name, 2-5 words. */
  label: string;
  /** What it is, in plain words. */
  what: string;
  /** How changing it should affect the model, in plain words. */
  effect: string;
  /** One sentence for people who know templates. */
  technical: string;
}

export function describeSetting(
  input: { name: string; snippet: string; current?: string },
  local: AiComplete | null,
  frontier: AiComplete | null,
): Promise<TieredResult<SettingDescription>> {
  const prompt =
    `These lines from a chat template use the value "${input.name}"` +
    (input.current ? ` (currently ${input.current})` : "") +
    `. Explain it for a settings screen used by people who are not programmers.

` +
    `<template_lines>
${input.snippet}
</template_lines>

` +
    `Answer with only a JSON object: {"label": "2-5 plain words", "what": "what it is, one plain sentence", ` +
    `"effect": "how changing it should change the model's behavior, one plain sentence", ` +
    `"technical": "one precise sentence for template authors"}`;
  return tiered(
    [{ role: "system", content: SYSTEM }, { role: "user", content: prompt }],
    (o) => (isText(o.label, 7) && isText(o.what, 40) && isText(o.effect, 45) && isText(o.technical, 50)
      ? { label: String(o.label).trim(), what: String(o.what).trim(), effect: String(o.effect).trim(), technical: String(o.technical).trim() }
      : null),
    local,
    frontier,
  );
}

export interface ProblemExplanation {
  cause: string;
  fix: string;
}

/** Problems the engine could not fix itself go to the frontier model first. */
export function explainProblem(
  input: { title: string; detail: string; snippet: string },
  local: AiComplete | null,
  frontier: AiComplete | null,
): Promise<TieredResult<ProblemExplanation>> {
  const prompt =
    `A chat template has this problem: ${input.title}. ${input.detail}\nFind the cause in the lines below and the smallest fix.\n\n` +
    `<template_lines>\n${input.snippet}\n</template_lines>\n\n` +
    `Answer with only a JSON object: {"cause": "one plain sentence", "fix": "the exact line to change and its new value"}`;
  return tiered(
    [{ role: "system", content: SYSTEM }, { role: "user", content: prompt }],
    (o) => (typeof o.cause === "string" && o.cause.trim() && typeof o.fix === "string" && o.fix.trim()
      ? { cause: o.cause.trim(), fix: o.fix.trim() }
      : null),
    local,
    frontier,
    Boolean(frontier),
  );
}
