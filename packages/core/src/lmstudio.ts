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
