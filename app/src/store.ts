import type { Edit, HttpGet, Mode } from "@ect/core";
import { DEFAULT_AI, type AiSettings } from "./ai-clients";
import { httpRequest, loadSettings, saveSettings } from "./platform";

/** Another machine running LM Studio, reached over SSH with the user's own keys. */
export interface LinkedServer {
  id: string;
  /** Shown in lists, e.g. "GX10". */
  name: string;
  /** What you'd type after `ssh`: `user@address` or a Host from ~/.ssh/config. */
  host: string;
}

/** Where the original template of a saved file came from, so it can be opened again. */
export type SavedOrigin =
  | { kind: "hf"; repo: string; sha: string; file: string; templateName?: string }
  | { kind: "local-file"; path: string }
  | { kind: "lmstudio"; relPath: string; machine: string }
  | { kind: "pasted" };

/** A template saved from the app: enough to reopen it with every change in place. */
export interface SavedTemplate {
  id: string;
  path: string;
  fileName: string;
  /** Model name as shown in the app, e.g. "Qwen/Qwen3-8B". */
  model: string;
  origin: SavedOrigin;
  /** Key into `originals`. */
  originalHash: string;
  edits: Edit[];
  savedAt: string;
  /** The LM Studio model file it was opened from, if any. */
  relPath?: string;
  bosToken?: string | null;
  eosToken?: string | null;
}

export interface AppSettings {
  ai: AiSettings;
  mode: Mode;
  /** Model IDs opened recently, newest first. */
  recent: string[];
  servers: LinkedServer[];
  saved: SavedTemplate[];
  /** Original templates that saved files were made from, by hash (shared between saves). */
  originals: Record<string, string>;
  /** Folder of the last save, where the next Save dialog opens. */
  lastSaveFolder?: string;
}

export const DEFAULT_SETTINGS: AppSettings = { ai: DEFAULT_AI, mode: "easy", recent: [], servers: [], saved: [], originals: {} };

export async function loadAppSettings(): Promise<AppSettings> {
  const s = await loadSettings<AppSettings & Partial<AiSettings>>(DEFAULT_SETTINGS);
  // Version 0.1 stored the AI settings at the top level.
  const ai = s.ai ?? (s.local && s.frontier ? { local: s.local, frontier: s.frontier } : DEFAULT_AI);
  return {
    ai: { ...DEFAULT_AI, ...ai },
    mode: s.mode === "advanced" ? "advanced" : "easy",
    recent: Array.isArray(s.recent) ? s.recent : [],
    servers: Array.isArray(s.servers) ? s.servers.filter((x) => x && typeof x.host === "string") : [],
    saved: Array.isArray(s.saved) ? s.saved : [],
    originals: s.originals && typeof s.originals === "object" ? s.originals : {},
    lastSaveFolder: typeof s.lastSaveFolder === "string" ? s.lastSaveFolder : undefined,
  };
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
