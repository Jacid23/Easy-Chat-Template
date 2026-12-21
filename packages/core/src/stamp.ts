/**
 * A note the app leaves in every template it writes, recording which original it was made from and
 * the changes on top. LM Studio (and every Jinja reader) skips comments, so the model sees nothing.
 * Reading it back lets the app show the settings exactly as they were left, on any computer.
 */
import { applyEdits, type Edit } from "./edit";

export interface Stamp {
  v: 1;
  /** hashTemplate() of the original the changes apply to. */
  base: string;
  edits: Edit[];
}

const MARK = "easy-chat-template:v1:";
const STAMP_RE = /\{# easy-chat-template:v1:([A-Za-z0-9+/=]+) #\}/;

/** Short, stable fingerprint of a template's text. */
export function hashTemplate(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + s.length.toString(36);
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromBase64(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * Adds the note at the end. It goes before a final line break, so the text the template produces is
 * exactly the same with or without it.
 */
export function stampTemplate(template: string, original: string, edits: Edit[]): string {
  const clean = removeStamp(template);
  const note = `{# ${MARK}${toBase64(JSON.stringify({ v: 1, base: hashTemplate(original), edits } satisfies Stamp))} #}`;
  return clean.endsWith("\n") ? `${clean.slice(0, -1)}${note}\n` : `${clean}${note}`;
}

export function removeStamp(template: string): string {
  return template.replace(STAMP_RE, "");
}

export function readStamp(template: string): Stamp | null {
  const m = STAMP_RE.exec(template);
  if (!m) return null;
  try {
    const s = JSON.parse(fromBase64(m[1])) as Stamp;
    return s && s.v === 1 && typeof s.base === "string" && Array.isArray(s.edits) ? s : null;
  } catch {
    return null;
  }
}

/**
 * The changes that turn `original` into `current`, when `current` was written by this app from that
 * original. Null when it wasn't, or when it was edited by hand since.
 */
export function changesFromStamp(original: string, current: string): Edit[] | null {
  const s = readStamp(current);
  if (!s || s.base !== hashTemplate(original)) return null;
  return applyEdits(original, s.edits).source === removeStamp(current) ? s.edits : null;
}
