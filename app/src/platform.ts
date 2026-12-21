/**
 * Everything that touches the machine goes through here. In the desktop app it calls the Rust side;
 * in a plain browser it falls back to what a web page can do.
 */
import { invoke } from "@tauri-apps/api/core";
import { parseRemoteDump, type LmStudioRawFiles } from "@ect/core";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";

export const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface HttpResponse {
  status: number;
  body: string;
}

/** JSON-over-HTTP that works for local servers too (no browser CORS rules in the desktop app). */
export async function httpRequest(
  url: string,
  init: { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string; timeoutSecs?: number } = {},
): Promise<HttpResponse> {
  if (isDesktop) {
    return invoke<HttpResponse>("http_request", {
      url,
      method: init.method ?? "GET",
      headers: init.headers ?? {},
      body: init.body ?? null,
      timeoutSecs: init.timeoutSecs ?? 120,
    });
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), (init.timeoutSecs ?? 120) * 1000);
  try {
    const r = await fetch(url, { method: init.method ?? "GET", headers: init.headers, body: init.body, signal: ctrl.signal });
    return { status: r.status, body: await r.text() };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- files

/** Opens the save dialog in `folder` (when given) with `defaultName` filled in. */
export async function saveTextFile(defaultName: string, text: string, folder?: string): Promise<string | null> {
  if (isDesktop) {
    const sep = folder?.includes("\\") ? "\\" : "/";
    const defaultPath = folder ? `${folder.replace(/[\\/]+$/, "")}${sep}${defaultName}` : defaultName;
    const path = await saveDialog({ defaultPath, filters: [{ name: "Jinja template", extensions: ["jinja"] }] });
    if (!path) return null;
    await invoke("write_text_file", { path, text });
    return path;
  }
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = defaultName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return defaultName;
}

/** Which of these files still exist (always true in the browser, where saves are downloads). */
export async function filesExist(paths: string[]): Promise<boolean[]> {
  if (!isDesktop || paths.length === 0) return paths.map(() => true);
  return invoke<boolean[]>("files_exist", { paths });
}

export async function revealFile(path: string): Promise<void> {
  if (isDesktop) await invoke("reveal_file", { path });
}

export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

// ---------------------------------------------------------------- backups (AppData, desktop only)

/** Saves the untouched original before anything changes. Returns the backup path, or null in the browser. */
export async function backupOriginal(baseName: string, template: string, source: unknown): Promise<string | null> {
  if (!isDesktop) return null;
  return invoke<string>("backup_save", { baseName, template, sourceJson: JSON.stringify(source, null, 2) });
}

export async function openBackupsFolder(): Promise<void> {
  if (isDesktop) await invoke("open_backups_folder");
}

// ---------------------------------------------------------------- LM Studio

export async function readLmStudio(): Promise<LmStudioRawFiles> {
  if (!isDesktop) throw new Error("Reading LM Studio's files needs the desktop app.");
  return invoke<LmStudioRawFiles>("lmstudio_read");
}

/** Reads LM Studio's models and settings on another machine over SSH (the user's own keys). */
export async function readRemoteLmStudio(host: string): Promise<LmStudioRawFiles> {
  if (!isDesktop) throw new Error("Reaching other machines needs the desktop app.");
  return parseRemoteDump(await invoke<string>("remote_lmstudio_read", { host }));
}

/** Writes one model's settings file on another machine; returns the backup's path there, if any. */
export async function writeRemoteOverride(host: string, relPath: string, json: string): Promise<string | null> {
  if (!isDesktop) throw new Error("Reaching other machines needs the desktop app.");
  return invoke<string | null>("remote_lmstudio_write", { host, relPath, json });
}

/** Writes an override file; returns the backup path when an older file was replaced. */
export async function writeLmStudioOverride(relPath: string, json: string): Promise<string | null> {
  if (!isDesktop) throw new Error("Writing to LM Studio needs the desktop app.");
  return invoke<string | null>("lmstudio_write_override", { relPath, json });
}

// ---------------------------------------------------------------- settings & secrets

const SETTINGS_KEY = "ect.settings.v1";

export async function loadSettings<T>(fallback: T): Promise<T> {
  try {
    const text = isDesktop ? await invoke<string | null>("settings_read") : localStorage.getItem(SETTINGS_KEY);
    return text ? { ...fallback, ...JSON.parse(text) } : fallback;
  } catch {
    return fallback;
  }
}

export async function saveSettings(value: unknown): Promise<void> {
  const text = JSON.stringify(value, null, 2);
  if (isDesktop) await invoke("settings_write", { text });
  else localStorage.setItem(SETTINGS_KEY, text);
}

/** API keys live in the OS credential store in the desktop app; the browser build keeps them in this tab only. */
const sessionSecrets = new Map<string, string>();

export async function getSecret(name: string): Promise<string | null> {
  if (isDesktop) return invoke<string | null>("secret_get", { name });
  return sessionSecrets.get(name) ?? null;
}

export async function setSecret(name: string, value: string | null): Promise<void> {
  if (isDesktop) {
    await invoke("secret_set", { name, value });
    return;
  }
  if (value) sessionSecrets.set(name, value);
  else sessionSecrets.delete(name);
}
