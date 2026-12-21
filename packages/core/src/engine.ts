import { Template } from "@huggingface/jinja";
import { compatRewrite, type CompatResult } from "./compat";

export type RenderResult = { ok: true; text: string } | { ok: false; error: string };

export interface Compiled {
  source: string;
  template: Template | null;
  parseError: string | null;
  /**
   * Set when the source as written can't be read, but can after swapping unsupported syntax for its
   * exact equivalent (see compat.ts). The template is compiled from the swapped source.
   */
  compat: { rawError: string; applied: CompatResult["applied"] } | null;
}

const cache = new Map<string, Compiled>();

/** Parse a template once; parse errors are returned, not thrown. */
export function compile(source: string): Compiled {
  const hit = cache.get(source);
  if (hit) return hit;
  let compiled: Compiled;
  try {
    compiled = { source, template: new Template(source), parseError: null, compat: null };
  } catch (e) {
    const rawError = errorText(e);
    const fixed = compatRewrite(source);
    compiled = { source, template: null, parseError: rawError, compat: null };
    if (fixed.applied.length) {
      try {
        compiled = { source, template: new Template(fixed.source), parseError: null, compat: { rawError, applied: fixed.applied } };
      } catch {
        // Still unreadable: report the original error.
      }
    }
  }
  if (cache.size > 64) cache.clear();
  cache.set(source, compiled);
  return compiled;
}

/** Render with a context; runtime errors (including raise_exception) come back as text. */
export function render(c: Compiled, context: Record<string, unknown>): RenderResult {
  if (!c.template) return { ok: false, error: c.parseError ?? "Template did not parse" };
  try {
    // The engine mutates nothing we pass, but clone so callers can reuse contexts safely.
    return { ok: true, text: c.template.render(structuredClone(context)) };
  } catch (e) {
    return { ok: false, error: errorText(e) };
  }
}

export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
