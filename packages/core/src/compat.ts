/**
 * Syntax that some templates use but LM Studio's template reader (and this app's, the same
 * @huggingface/jinja engine) does not understand. Each rule swaps it for syntax that means exactly
 * the same thing, so the template behaves identically in Python's Jinja and becomes readable here.
 * Only add a rule when the two forms are equivalent in every case.
 */

export interface CompatRule {
  id: string;
  /** Applied to the code inside `{% %}` and `{{ }}`, never to string literals or plain text. */
  pattern: RegExp;
  replace: (...m: string[]) => string;
  easy: string;
  advanced: string;
}

export const COMPAT_RULES: CompatRule[] = [
  {
    // `x is sameas false` is an identity test; `x is false` is the same identity test.
    id: "sameas",
    pattern: /\bis(\s+not)?\s+sameas\s*\(?\s*(true|false|none|True|False|None)(?:\s*\))?(?![\w.(])/g,
    replace: (_m, not, value) => `is${not ? " not" : ""} ${value.toLowerCase()}`,
    easy: "a \"sameas\" check",
    advanced: "`is sameas <true|false|none>` → `is <true|false|none>` (identical identity test)",
  },
];

export interface CompatResult {
  source: string;
  /** Rules that changed something, with how many places each changed. */
  applied: Array<{ rule: CompatRule; count: number }>;
}

/** Rewrite every known-unsupported construct. Text outside tags and inside quotes is never touched. */
export function compatRewrite(source: string): CompatResult {
  const counts = new Map<CompatRule, number>();
  const out = source.replace(/\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/g, (tag) =>
    // Split the tag into code and string literals; rewrite code parts only.
    tag.replace(/('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")|[^'"]+/g, (part, quoted) => {
      if (quoted) return part;
      let code = part;
      for (const rule of COMPAT_RULES) {
        code = code.replace(rule.pattern, (...m) => {
          counts.set(rule, (counts.get(rule) ?? 0) + 1);
          return rule.replace(...(m as string[]));
        });
      }
      return code;
    }),
  );
  return { source: out, applied: [...counts].map(([rule, count]) => ({ rule, count })) };
}
