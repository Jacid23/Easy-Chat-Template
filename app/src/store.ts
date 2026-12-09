import type { HttpGet, Mode } from "@ect/core";
import { DEFAULT_AI, type AiSettings } from "./ai-clients";
import { httpRequest, loadSettings, saveSettings } from "./platform";

export interface AppSettings {
  ai: AiSettings;
  mode: Mode;
  /** Model IDs opened recently, newest first. */
  recent: string[];
}

export const DEFAULT_SETTINGS: AppSettings = { ai: DEFAULT_AI, mode: "easy", recent: [] };

export async function loadAppSettings(): Promise<AppSettings> {
  const s = await loadSettings<AppSettings & Partial<AiSettings>>(DEFAULT_SETTINGS);
  // Version 0.1 stored the AI settings at the top level.
  const ai = s.ai ?? (s.local && s.frontier ? { local: s.local, frontier: s.frontier } : DEFAULT_AI);
  return { ai: { ...DEFAULT_AI, ...ai }, mode: s.mode === "advanced" ? "advanced" : "easy", recent: Array.isArray(s.recent) ? s.recent : [] };
}

export const storeAppSettings = (s: AppSettings) => saveSettings(s);

export const HF_TOKEN = "hf-token";

/** Hugging Face requests go through the desktop side when available (same as AI calls). */
export const hfGet: HttpGet = (url, headers) => httpRequest(url, { headers, timeoutSecs: 30 });

/** Cached AI descriptions, per template, so each template is described once. */
export function readAiCache(templateKey: string): Record<string, unknown> {
  try {
    return JSON.parse(localStorage.getItem(`ect.ai.${templateKey}`) ?? "{}");
  } catch {
    return {};
  }
}
export function writeAiCache(templateKey: string, value: Record<string, unknown>) {
  try {
    localStorage.setItem(`ect.ai.${templateKey}`, JSON.stringify(value));
  } catch {
    /* storage full: descriptions are simply not cached */
  }
}

export function hashText(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + s.length.toString(36);
}
