import type { OptionDescription, ProblemExplanation, SettingDescription, TieredResult } from "@ect/core";

/** AI actions the controls can ask for. Answers are cached per template. */
export interface AiHelpers {
  /** At least one AI tier is set up. */
  available: boolean;
  openSettings: () => void;
  cached: <T>(key: string) => TieredResult<T> | undefined;
  describeSetting: (name: string, snippet: string) => Promise<TieredResult<SettingDescription>>;
  describeOption: (setting: string, option: string, injected: string) => Promise<TieredResult<OptionDescription>>;
  explainProblem: (id: string, title: string, detail: string, snippet: string) => Promise<TieredResult<ProblemExplanation>>;
}

export const tierLabel = (r: TieredResult<unknown>) =>
  r.tier === "local" ? "Explained by your local AI" : `Explained by the frontier model${r.escalatedBecause ? ` (${r.escalatedBecause.toLowerCase()})` : ""}`;

/** Small, stable hash for cache keys. */
export function hashText(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + s.length.toString(36);
}
