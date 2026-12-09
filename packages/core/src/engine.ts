import { Template } from "@huggingface/jinja";

export type RenderResult = { ok: true; text: string } | { ok: false; error: string };

export interface Compiled {
  source: string;
  template: Template | null;
  parseError: string | null;
}

const cache = new Map<string, Compiled>();

/** Parse a template once; parse errors are returned, not thrown. */
export function compile(source: string): Compiled {
  const hit = cache.get(source);
  if (hit) return hit;
  let compiled: Compiled;
  try {
    compiled = { source, template: new Template(source), parseError: null };
  } catch (e) {
    compiled = { source, template: null, parseError: errorText(e) };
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
