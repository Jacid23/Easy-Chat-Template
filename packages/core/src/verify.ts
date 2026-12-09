import { compile } from "./engine";
import { detectFamily, type Family } from "./family";
import { SCENARIOS } from "./scenarios";
import { renderScenario } from "./analyze";
import type { Edit } from "./edit";
import { THINKING_SWITCHES } from "./known";

export type RowStatus = "same" | "changed" | "fixed" | "broken" | "still-broken";

export interface VerifyRow {
  scenario: string;
  variant: string;
  status: RowStatus;
  error?: string;
}

export interface VerifyReport {
  ok: boolean;
  parseError: string | null;
  rows: VerifyRow[];
  /** Each new default renders exactly like sending that value to the original. */
  defaultsMatch: boolean | null;
  summary: string;
}

/** Runtime situations to compare: nothing sent, plus the thinking switch both ways when the template has one. */
function variants(source: string): Array<{ label: string; settings: Record<string, unknown> }> {
  const out: Array<{ label: string; settings: Record<string, unknown> }> = [{ label: "nothing sent", settings: {} }];
  for (const name of THINKING_SWITCHES) {
    if (new RegExp(String.raw`\b${name}\b`).test(source)) {
      out.push({ label: `${name} = true`, settings: { [name]: true } });
      out.push({ label: `${name} = false`, settings: { [name]: false } });
      break;
    }
  }
  return out;
}

export function verifyEdits(oldSource: string, newSource: string, edits: Edit[], family: Family = detectFamily(oldSource)): VerifyReport {
  const before = compile(oldSource);
  const after = compile(newSource);
  if (!after.template) {
    return { ok: false, parseError: after.parseError, rows: [], defaultsMatch: null, summary: `The new template doesn't parse: ${after.parseError}` };
  }

  // Settings that the app still sends override the new defaults, so a variant that sends a value
  // keeps that value for both sides.
  const rows: VerifyRow[] = [];
  for (const v of variants(oldSource)) {
    for (const s of SCENARIOS) {
      const a = renderScenario(before, s, v.settings, family);
      const b = renderScenario(after, s, v.settings, family);
      let status: RowStatus;
      if (a.ok && b.ok) status = a.text === b.text ? "same" : "changed";
      else if (!a.ok && b.ok) status = "fixed";
      else if (a.ok && !b.ok) status = "broken";
      else status = "still-broken";
      rows.push({ scenario: s.label, variant: v.label, status, error: !b.ok ? b.error : undefined });
    }
  }

  const defaultEdits = edits.filter((e): e is Extract<Edit, { kind: "default" }> => e.kind === "default");
  let defaultsMatch: boolean | null = null;
  if (defaultEdits.length > 0 && defaultEdits.length === edits.length) {
    const sent = Object.fromEntries(defaultEdits.map((e) => [e.name, e.value]));
    defaultsMatch = SCENARIOS.every((s) => {
      const a = renderScenario(before, s, sent, family);
      const b = renderScenario(after, s, {}, family);
      return a.ok === b.ok && (a.ok && b.ok ? a.text === b.text : true);
    });
  }

  const broken = rows.filter((r) => r.status === "broken").length;
  const fixed = rows.filter((r) => r.status === "fixed").length;
  const changed = rows.filter((r) => r.status === "changed").length;
  const ok = broken === 0 && defaultsMatch !== false;
  const parts: string[] = [];
  if (broken) parts.push(`${broken} test${broken > 1 ? "s" : ""} now fail`);
  if (fixed) parts.push(`${fixed} crash${fixed > 1 ? "es" : ""} fixed`);
  if (changed) parts.push(`${changed} output${changed > 1 ? "s" : ""} changed as intended`);
  if (defaultsMatch === false) parts.push("a new default doesn't behave like sending that value");
  if (!parts.length) parts.push("no output changes");
  return { ok, parseError: null, rows, defaultsMatch, summary: parts.join(", ") };
}
