/**
 * LM Studio's on-disk formats (pure functions; file access lives in the desktop app).
 *
 * - `~/.lmstudio/.internal/gguf-metadata-cache.json`: the template embedded in each GGUF it has scanned.
 * - `~/.lmstudio/.internal/user-concrete-model-default-config/<publisher>/<folder>/<file>.gguf.json`:
 *   per-model settings, including a template override under `load.fields[llm.load.promptTemplate]`.
 */

export interface LmStudioModel {
  /** Path relative to the models folder, e.g. `qwen/Qwen3-8B-GGUF/Qwen3-8B-Q4_K_M.gguf`. */
  relPath: string;
  absPath: string;
  name: string;
  arch: string | null;
  embeddedTemplate: string | null;
  bosToken: string | null;
  eosToken: string | null;
}

interface CacheEntry {
  metadata?: {
    name?: string;
    arch?: string;
    chatTemplate?: string | null;
    bosToken?: string | null;
    eosToken?: string | null;
  };
}

export function parseMetadataCache(json: string, modelsFolder: string): LmStudioModel[] {
  const data = JSON.parse(json) as { json?: { map?: Array<[string, CacheEntry]> } };
  const norm = (p: string) => p.replace(/\\/g, "/");
  const root = norm(modelsFolder).replace(/\/+$/, "") + "/";
  const out: LmStudioModel[] = [];
  for (const [absPath, entry] of data.json?.map ?? []) {
    const p = norm(absPath);
    if (!p.startsWith(root)) continue; // bundled helpers (embedders) live elsewhere
    const md = entry.metadata ?? {};
    out.push({
      relPath: p.slice(root.length),
      absPath,
      name: md.name ?? p.split("/").pop() ?? p,
      arch: md.arch ?? null,
      embeddedTemplate: md.chatTemplate ?? null,
      bosToken: md.bosToken ?? null,
      eosToken: md.eosToken ?? null,
    });
  }
  return out.filter((m) => m.embeddedTemplate).sort((a, b) => a.relPath.localeCompare(b.relPath));
}

/** Override file path, relative to `.internal/user-concrete-model-default-config/`. */
export function overrideRelPath(model: LmStudioModel): string {
  return model.relPath + ".json";
}

interface Field {
  key: string;
  value: unknown;
}
interface OverrideFile {
  preset?: string;
  operation?: { fields: Field[] };
  load?: { fields: Field[] };
  [k: string]: unknown;
}

const TEMPLATE_KEYS = ["llm.load.promptTemplate", "llm.prediction.promptTemplate"];

export function readOverrideTemplate(json: string): string | null {
  const data = JSON.parse(json) as OverrideFile;
  for (const section of [data.load, data.operation]) {
    for (const f of section?.fields ?? []) {
      if (!TEMPLATE_KEYS.includes(f.key)) continue;
      const v = f.value as { type?: string; jinjaPromptTemplate?: { template?: string } };
      if (v?.type === "jinja" && typeof v.jinjaPromptTemplate?.template === "string") return v.jinjaPromptTemplate.template;
    }
  }
  return null;
}

/** Return the override file with the template set, keeping every other setting in it. */
export function writeOverrideTemplate(existingJson: string | null, template: string): string {
  const data: OverrideFile = existingJson ? (JSON.parse(existingJson) as OverrideFile) : { preset: "", operation: { fields: [] }, load: { fields: [] } };
  data.load ??= { fields: [] };
  data.load.fields = data.load.fields.filter((f) => f.key !== "llm.load.promptTemplate");
  if (data.operation) data.operation.fields = data.operation.fields.filter((f) => f.key !== "llm.prediction.promptTemplate");
  data.load.fields.push({ key: "llm.load.promptTemplate", value: { type: "jinja", jinjaPromptTemplate: { template } } });
  return JSON.stringify(data, null, 2);
}

/** Remove the template override (go back to the model's own template), keeping other settings. */
export function clearOverrideTemplate(existingJson: string): string {
  const data = JSON.parse(existingJson) as OverrideFile;
  if (data.load) data.load.fields = data.load.fields.filter((f) => f.key !== "llm.load.promptTemplate");
  if (data.operation) data.operation.fields = data.operation.fields.filter((f) => f.key !== "llm.prediction.promptTemplate");
  return JSON.stringify(data, null, 2);
}

/** What the desktop app reads from LM Studio, on this computer or on another machine. */
export interface LmStudioRawFiles {
  lmstudioDir: string;
  modelsFolder: string;
  cacheJson: string | null;
  overrides: Array<{ relPath: string; json: string }>;
  /** Model files that exist, relative to the models folder (the cache also lists deleted ones). */
  files?: string[];
}

/** A chat model that is really there, with its LM Studio settings file and any template set in it. */
export interface InstalledModel {
  model: LmStudioModel;
  overrideJson: string | null;
  overrideTemplate: string | null;
}

export function installedModels(raw: LmStudioRawFiles): InstalledModel[] {
  if (!raw.cacheJson) return [];
  const present = raw.files ? new Set(raw.files.map((f) => f.replace(/\\/g, "/"))) : null;
  const overrides = new Map(raw.overrides.map((o) => [o.relPath, o.json]));
  return parseMetadataCache(raw.cacheJson, raw.modelsFolder)
    .filter((m) => !present || present.has(m.relPath))
    .map((model) => {
      const json = overrides.get(model.relPath) ?? null;
      let tpl: string | null = null;
      try {
        tpl = json ? readOverrideTemplate(json) : null;
      } catch {
        tpl = null;
      }
      return { model, overrideJson: json, overrideTemplate: tpl };
    });
}

/**
 * Splits the text another machine sends back (sections that start with `@@ECT <name>` lines) into the
 * same shape as the local read. JSON never has a line starting with `@@ECT`, so the split is safe.
 */
export function parseRemoteDump(text: string): LmStudioRawFiles {
  const out: LmStudioRawFiles = { lmstudioDir: "", modelsFolder: "", cacheJson: null, overrides: [] };
  let settings = "";
  const parts = text.split(/^@@ECT /m).slice(1);
  for (const part of parts) {
    const nl = part.indexOf("\n");
    const head = nl < 0 ? part : part.slice(0, nl);
    const body = nl < 0 ? "" : part.slice(nl + 1).trim();
    if (head === "dir") out.lmstudioDir = body;
    else if (head === "settings") settings = body;
    else if (head === "cache") out.cacheJson = body || null;
    else if (head.startsWith("override ") && body) out.overrides.push({ relPath: head.slice(9).replace(/\.json$/, ""), json: body });
    else if (head === "files") out.files = body.split("\n").map((l) => l.trim()).filter(Boolean);
  }
  let folder: unknown;
  try {
    folder = settings ? (JSON.parse(settings) as { downloadsFolder?: unknown }).downloadsFolder : undefined;
  } catch {
    folder = undefined;
  }
  out.modelsFolder = typeof folder === "string" && folder ? folder : `${out.lmstudioDir}/models`;
  return out;
}
