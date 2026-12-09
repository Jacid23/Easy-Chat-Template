/**
 * Pulls a model's original chat template from its Hugging Face repo, pinned to the exact commit.
 * Network access is passed in so this works from the desktop side, a browser, or tests.
 */

export interface HttpGetResult {
  status: number;
  body: string;
}
export type HttpGet = (url: string, headers: Record<string, string>) => Promise<HttpGetResult>;

export interface ModelRef {
  repo: string;
  revision?: string;
}

export interface FetchedTemplate {
  repo: string;
  /** Commit the template was read from. */
  sha: string;
  template: string;
  /** Where in the repo it came from. */
  source: "gguf" | "chat_template.jinja" | "chat_template.json" | "tokenizer_config.json";
  /** Name of the template when the repo has several (e.g. "default", "tool_use"). */
  templateName?: string;
  otherTemplates: string[];
  bosToken?: string;
  eosToken?: string;
  baseModel?: string;
}

export type HfErrorCode = "bad-id" | "not-found" | "gated" | "no-template" | "network";

export class HfError extends Error {
  constructor(public code: HfErrorCode, message: string) {
    super(message);
  }
}

const HUB = "https://huggingface.co";
const REPO = /^[\w.-]+\/[\w.-]+$/;

/**
 * Accepts `owner/name`, a huggingface.co / hf.co link (optionally with /tree/<rev>),
 * or an LM Studio model path `owner/name/file.gguf`.
 */
export function parseModelRef(input: string): ModelRef | null {
  let s = input.trim().replace(/^["']|["']$/g, "");
  s = s.replace(/^https?:\/\//, "").replace(/^(www\.)?(huggingface\.co|hf\.co)\//, "");
  s = s.replace(/^models\//, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
  const parts = s.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const repo = `${parts[0]}/${parts[1]}`;
  if (!REPO.test(repo)) return null;
  const rest = parts.slice(2);
  if ((rest[0] === "tree" || rest[0] === "blob" || rest[0] === "resolve") && rest[1]) return { repo, revision: rest[1] };
  return { repo };
}

function authHeaders(token?: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function tokenText(t: unknown): string | undefined {
  if (typeof t === "string") return t;
  if (t && typeof t === "object" && typeof (t as { content?: unknown }).content === "string") return (t as { content: string }).content;
  return undefined;
}

/** Picks the template out of `chat_template` (a string or a list of named templates). */
function pickTemplate(ct: unknown): { template: string; name?: string; others: string[] } | null {
  if (typeof ct === "string" && ct.trim()) return { template: ct, others: [] };
  if (Array.isArray(ct)) {
    const named = ct as Array<{ name?: string; template?: string }>;
    const pick = named.find((t) => t.name === "default") ?? named[0];
    if (pick?.template) {
      return { template: pick.template, name: pick.name, others: named.filter((t) => t !== pick && t.name).map((t) => t.name!) };
    }
  }
  return null;
}

async function getJson(get: HttpGet, url: string, token?: string | null): Promise<{ status: number; json: unknown; body: string }> {
  let r: HttpGetResult;
  try {
    r = await get(url, authHeaders(token));
  } catch (e) {
    throw new HfError("network", `Couldn't reach Hugging Face: ${e instanceof Error ? e.message : String(e)}`);
  }
  let json: unknown = null;
  try {
    json = JSON.parse(r.body);
  } catch {
    /* not JSON */
  }
  return { status: r.status, json, body: r.body };
}

function failFor(status: number, repo: string): never {
  if (status === 401 || status === 403) {
    throw new HfError("gated", `${repo} needs you to accept its license on Hugging Face and add a Hugging Face token in settings.`);
  }
  if (status === 404) throw new HfError("not-found", `There's no model called ${repo} on Hugging Face.`);
  throw new HfError("network", `Hugging Face answered ${status} for ${repo}.`);
}

export async function fetchTemplate(ref: ModelRef, get: HttpGet, token?: string | null): Promise<FetchedTemplate> {
  if (!REPO.test(ref.repo)) throw new HfError("bad-id", "That doesn't look like a model ID. It should look like owner/model-name.");
  const infoUrl = `${HUB}/api/models/${ref.repo}${ref.revision ? `/revision/${encodeURIComponent(ref.revision)}` : ""}`;
  const info = await getJson(get, infoUrl, token);
  if (info.status !== 200 || !info.json) failFor(info.status, ref.repo);

  const j = info.json as {
    sha?: string;
    gguf?: { chat_template?: string; bos_token?: string; eos_token?: string };
    siblings?: Array<{ rfilename: string }>;
    cardData?: { base_model?: string | string[] };
  };
  const sha = j.sha ?? ref.revision ?? "main";
  const base = j.cardData?.base_model;
  const baseModel = Array.isArray(base) ? base[0] : base;

  if (j.gguf?.chat_template) {
    return {
      repo: ref.repo, sha, template: j.gguf.chat_template, source: "gguf", otherTemplates: [],
      bosToken: j.gguf.bos_token, eosToken: j.gguf.eos_token, baseModel,
    };
  }

  const files = new Set((j.siblings ?? []).map((s) => s.rfilename));
  const fileUrl = (f: string) => `${HUB}/${ref.repo}/resolve/${sha}/${f}`;

  // Special tokens live in tokenizer_config.json for every non-GGUF layout.
  let tokCfg: Record<string, unknown> | null = null;
  if (files.has("tokenizer_config.json")) {
    const r = await getJson(get, fileUrl("tokenizer_config.json"), token);
    if (r.status !== 200) failFor(r.status, ref.repo);
    tokCfg = (r.json as Record<string, unknown>) ?? null;
  }
  const bosToken = tokenText(tokCfg?.bos_token);
  const eosToken = tokenText(tokCfg?.eos_token);

  if (files.has("chat_template.jinja")) {
    let r: HttpGetResult;
    try {
      r = await get(fileUrl("chat_template.jinja"), authHeaders(token));
    } catch (e) {
      throw new HfError("network", `Couldn't reach Hugging Face: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (r.status !== 200) failFor(r.status, ref.repo);
    return { repo: ref.repo, sha, template: r.body, source: "chat_template.jinja", otherTemplates: [], bosToken, eosToken, baseModel };
  }
  if (files.has("chat_template.json")) {
    const r = await getJson(get, fileUrl("chat_template.json"), token);
    if (r.status !== 200) failFor(r.status, ref.repo);
    const picked = pickTemplate((r.json as { chat_template?: unknown })?.chat_template);
    if (picked) {
      return { repo: ref.repo, sha, template: picked.template, source: "chat_template.json", templateName: picked.name, otherTemplates: picked.others, bosToken, eosToken, baseModel };
    }
  }
  const picked = pickTemplate(tokCfg?.chat_template);
  if (picked) {
    return { repo: ref.repo, sha, template: picked.template, source: "tokenizer_config.json", templateName: picked.name, otherTemplates: picked.others, bosToken, eosToken, baseModel };
  }
  throw new HfError(
    "no-template",
    baseModel
      ? `${ref.repo} doesn't include a chat template. Try the model it's based on: ${baseModel}.`
      : `${ref.repo} doesn't include a chat template.`,
  );
}

export interface ModelHit {
  id: string;
  downloads: number;
  kind: string;
}

const NOT_CHAT = /feature-extraction|sentence-similarity|text-to-image|image-to-image|text-to-speech|automatic-speech|audio|depth|object-detection|image-classification|fill-mask|token-classification|text-classification|zero-shot|translation/;

export async function searchModels(query: string, get: HttpGet, token?: string | null): Promise<ModelHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const url = `${HUB}/api/models?search=${encodeURIComponent(q)}&limit=30&sort=downloads&direction=-1`;
  const r = await getJson(get, url, token);
  if (r.status !== 200 || !Array.isArray(r.json)) return [];
  return (r.json as Array<{ id: string; downloads?: number; pipeline_tag?: string }>)
    .filter((m) => !NOT_CHAT.test(m.pipeline_tag ?? "") && !/embed|rerank/i.test(m.id))
    .slice(0, 12)
    .map((m) => ({ id: m.id, downloads: m.downloads ?? 0, kind: m.pipeline_tag ?? "" }));
}

/** LM Studio keeps models in `<owner>/<repo>/<file>`, which is the Hugging Face repo they came from. */
export function repoFromLmStudioPath(relPath: string): string | null {
  const parts = relPath.split(/[\\/]/).filter(Boolean);
  return parts.length >= 3 && REPO.test(`${parts[0]}/${parts[1]}`) ? `${parts[0]}/${parts[1]}` : null;
}
