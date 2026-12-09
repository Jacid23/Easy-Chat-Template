import { readOverrideTemplate } from "@ect/core";

export interface Loaded {
  template: string;
  /** Where it came from, shown in the header. */
  origin: string;
}

/**
 * Accepts a raw template, a `tokenizer_config.json`, a `chat_template.json`, or an LM Studio override file,
 * and returns the template text inside it.
 */
export function extractTemplate(text: string, origin: string): Loaded {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const j = JSON.parse(trimmed) as Record<string, unknown>;
      const ct = j.chat_template;
      if (typeof ct === "string") return { template: ct, origin: `${origin} (chat_template)` };
      if (Array.isArray(ct)) {
        const named = ct as Array<{ name?: string; template?: string }>;
        const pick = named.find((t) => t.name === "default") ?? named[0];
        if (pick?.template) return { template: pick.template, origin: `${origin} (chat_template "${pick.name ?? "default"}")` };
      }
      const override = readOverrideTemplate(trimmed);
      if (override) return { template: override, origin: `${origin} (LM Studio override)` };
    } catch {
      /* not JSON: treat as a template */
    }
  }
  return { template: text, origin };
}
