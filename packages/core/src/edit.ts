/**
 * Surgical edits: change only the exact characters a control owns and keep the rest of the
 * template byte-for-byte. Every edit is checked afterwards by rendering (see verify.ts).
 */

import { compatRewrite } from "./compat";

export type SettingValue = boolean | number | string | null;
/** Values an edit can write: a plain value or a list of strings (e.g. built-in tools). */
export type EditValue = SettingValue | string[];

export type Edit =
  /** Make a setting default to `value` when the app does not send it. */
  | { kind: "default"; name: string; value: EditValue }
  /** Change a top-level `{% set name = literal %}` constant. */
  | { kind: "constant"; name: string; value: string | number }
  /** Replace one string literal (located by its offsets in the original source). */
  | { kind: "literal"; start: number; end: number; value: string }
  /** Replace a piece of plain template text (outside tags), located by its offsets in the original source. */
  | { kind: "text"; start: number; end: number; value: string }
  /** Replace one number literal (located by its offsets in the original source), e.g. a value in a table. */
  | { kind: "number"; start: number; end: number; value: number }
  /** Swap syntax LM Studio can't read for exact equivalents (see compat.ts). Applied last. */
  | { kind: "compat" };

export interface AppliedEdit {
  edit: Edit;
  method: "replaced-default" | "replaced-default-filter" | "added-default" | "replaced-constant" | "replaced-literal" | "replaced-number" | "replaced-text" | "compat" | "not-found";
}

export interface StringLiteralSpan {
  start: number;
  end: number;
  quote: "'" | '"';
  value: string;
}

/** Every string literal inside `{{ }}` / `{% %}` blocks, with offsets into the source. */
export function findStringLiterals(source: string): StringLiteralSpan[] {
  const spans: StringLiteralSpan[] = [];
  const blockRe = /\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/g;
  let block: RegExpExecArray | null;
  while ((block = blockRe.exec(source))) {
    const text = block[0];
    let i = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch === "'" || ch === '"') {
        let j = i + 1;
        let value = "";
        while (j < text.length && text[j] !== ch) {
          if (text[j] === "\\" && j + 1 < text.length) {
            value += unescapeChar(text[j + 1]);
            j += 2;
          } else {
            value += text[j];
            j += 1;
          }
        }
        if (j >= text.length) break; // unterminated (a quote inside a block delimiter); stop scanning this block
        spans.push({ start: block.index + i, end: block.index + j + 1, quote: ch, value });
        i = j + 1;
      } else i += 1;
    }
  }
  return spans;
}

function unescapeChar(c: string): string {
  switch (c) {
    case "n": return "\n";
    case "t": return "\t";
    case "r": return "\r";
    default: return c;
  }
}

export function jinjaLiteral(value: EditValue, quote: "'" | '"' = "'"): string {
  if (Array.isArray(value)) return "[" + value.map((v) => jinjaLiteral(v, quote)).join(", ") + "]";
  if (value === null) return "none";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(quote === "'" ? /'/g : /"/g, "\\" + quote)
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t")
    .replace(/\r/g, "\\r");
  return quote + escaped + quote;
}

const LIT = String.raw`(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?|true|false|True|False|none|None)`;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `name if name is defined else LIT` — returns the literal's text and offsets. */
export function findSelfDefault(source: string, name: string): Array<{ start: number; end: number; raw: string }> {
  const n = esc(name);
  const re = new RegExp(
    String.raw`\b${n}\s+if\s+${n}\s+is\s+defined\s+else\s+(${LIT})|\bset\s+${n}\s*=\s*${n}\s*\|\s*default\(\s*(${LIT})\s*\)`,
    "g",
  );
  return [...source.matchAll(re)].map((m) => {
    const raw = m[1] ?? m[2];
    const start = m.index! + m[0].lastIndexOf(raw);
    return { start, end: start + raw.length, raw };
  });
}

/** `{% if name is not defined %}{% set name = LIT %}` (also `is undefined`, `not name is defined`). */
export function findIfUndefinedSet(source: string, name: string): Array<{ start: number; end: number; raw: string }> {
  const n = esc(name);
  const re = new RegExp(
    String.raw`\{%-?\s*if\s+(?:${n}\s+is\s+not\s+defined|${n}\s+is\s+undefined|not\s+${n}\s+is\s+defined)\s*-?%\}\s*\{%-?\s*set\s+${n}\s*=\s*(${LIT})\s*-?%\}`,
    "g",
  );
  return [...source.matchAll(re)].map((m) => {
    const raw = m[1];
    const start = m.index! + m[0].lastIndexOf(raw);
    return { start, end: start + raw.length, raw };
  });
}

/** `name | default(LIT)` occurrences. */
export function findDefaultFilter(source: string, name: string): Array<{ start: number; end: number; raw: string }> {
  const n = esc(name);
  const re = new RegExp(String.raw`(?<![\w.])${n}\s*\|\s*default\(\s*(${LIT})\s*\)`, "g");
  return [...source.matchAll(re)].map((m) => {
    const raw = m[1];
    const start = m.index! + m[0].lastIndexOf(raw);
    return { start, end: start + raw.length, raw };
  });
}

/** Top-level-style `{% set name = LIT %}`. */
export function findConstant(source: string, name: string): { start: number; end: number; raw: string } | null {
  const re = new RegExp(String.raw`\{%-?\s*set\s+${esc(name)}\s*=\s*(${LIT})\s*-?%\}`);
  const m = re.exec(source);
  if (!m) return null;
  const raw = m[1];
  const start = m.index + m[0].indexOf(raw, m[0].indexOf("="));
  return { start, end: start + raw.length, raw };
}

export function parseLiteral(raw: string): SettingValue {
  if (raw === "true" || raw === "True") return true;
  if (raw === "false" || raw === "False") return false;
  if (raw === "none" || raw === "None") return null;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  const q = raw[0];
  let out = "";
  for (let i = 1; i < raw.length - 1; i++) {
    if (raw[i] === "\\" && i + 1 < raw.length - 1) {
      out += unescapeChar(raw[i + 1]);
      i++;
    } else out += raw[i];
  }
  void q;
  return out;
}

function quoteOf(raw: string): "'" | '"' {
  return raw.startsWith('"') ? '"' : "'";
}

/** Apply edits. Literal edits use offsets in the original source, so they go first (last to first). */
export function applyEdits(source: string, edits: Edit[]): { source: string; applied: AppliedEdit[] } {
  const applied: AppliedEdit[] = [];
  let out = source;

  const spanEdits = edits
    .filter((e): e is Extract<Edit, { kind: "literal" | "number" | "text" }> => e.kind === "literal" || e.kind === "number" || e.kind === "text")
    .sort((a, b) => b.start - a.start);
  for (const e of spanEdits) {
    const raw = out.slice(e.start, e.end);
    if (e.kind === "text") {
      // Plain text: written as is, except that anything that would start a tag is kept as text.
      const safe = e.value.replace(/\{(?=[{%#])/g, "{{ '{' }}");
      out = out.slice(0, e.start) + safe + out.slice(e.end);
      applied.push({ edit: e, method: "replaced-text" });
      continue;
    }
    if (e.kind === "number") {
      if (!/^-?\d+(\.\d+)?$/.test(raw) || !Number.isFinite(e.value)) {
        applied.push({ edit: e, method: "not-found" });
        continue;
      }
      out = out.slice(0, e.start) + String(e.value) + out.slice(e.end);
      applied.push({ edit: e, method: "replaced-number" });
      continue;
    }
    if (!/^['"]/.test(raw)) {
      applied.push({ edit: e, method: "not-found" });
      continue;
    }
    out = out.slice(0, e.start) + jinjaLiteral(e.value, quoteOf(raw)) + out.slice(e.end);
    applied.push({ edit: e, method: "replaced-literal" });
  }

  const prepend: string[] = [];
  for (const e of edits) {
    if (e.kind === "literal" || e.kind === "number" || e.kind === "text" || e.kind === "compat") continue;
    if (e.kind === "constant") {
      const hit = findConstant(out, e.name);
      if (!hit) {
        applied.push({ edit: e, method: "not-found" });
        continue;
      }
      out = out.slice(0, hit.start) + jinjaLiteral(e.value, quoteOf(hit.raw)) + out.slice(hit.end);
      applied.push({ edit: e, method: "replaced-constant" });
      continue;
    }
    const selfHits = [...findSelfDefault(out, e.name), ...findIfUndefinedSet(out, e.name)].sort((a, b) => a.start - b.start);
    if (selfHits.length > 0) {
      for (const h of selfHits.reverse()) out = out.slice(0, h.start) + jinjaLiteral(e.value, quoteOf(h.raw)) + out.slice(h.end);
      applied.push({ edit: e, method: "replaced-default" });
      continue;
    }
    // Only rewrite `|default(...)` when every read of the name goes through it; otherwise a bare read
    // elsewhere would still see "not sent".
    const filterHits = findDefaultFilter(out, e.name);
    const bareReads = countReads(out, e.name);
    if (filterHits.length > 0 && filterHits.length === bareReads) {
      for (const h of filterHits.reverse()) out = out.slice(0, h.start) + jinjaLiteral(e.value, quoteOf(h.raw)) + out.slice(h.end);
      applied.push({ edit: e, method: "replaced-default-filter" });
      continue;
    }
    prepend.push(`{%- set ${e.name} = ${e.name} if ${e.name} is defined else ${jinjaLiteral(e.value)} -%}`);
    applied.push({ edit: e, method: "added-default" });
  }
  if (prepend.length > 0) out = prepend.join("\n") + "\n" + out;
  for (const e of edits) {
    if (e.kind !== "compat") continue;
    out = compatRewrite(out).source;
    applied.push({ edit: e, method: "compat" });
  }
  return { source: out, applied };
}

/** Reads of a bare variable name inside template blocks (not attribute access, not keyword keys). */
function countReads(source: string, name: string): number {
  const re = new RegExp(String.raw`(?<![\w.'"])${esc(name)}(?![\w'"]|\s*=[^=])`, "g");
  let count = 0;
  for (const block of source.match(/\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/g) ?? []) count += (block.match(re) ?? []).length;
  return count;
}
