import type { AiComplete, AiMessage } from "@ect/core";
import { getSecret, httpRequest } from "./platform";

export type FrontierProvider = "none" | "anthropic" | "openai" | "gemini" | "custom";

export interface AiSettings {
  local: { enabled: boolean; baseUrl: string; model: string };
  frontier: { provider: FrontierProvider; model: string; baseUrl: string };
}

export const DEFAULT_AI: AiSettings = {
  local: { enabled: true, baseUrl: "http://localhost:1234", model: "" },
  frontier: { provider: "none", model: "", baseUrl: "" },
};

export const FRONTIER_LABELS: Record<FrontierProvider, string> = {
  none: "None",
  anthropic: "Claude (Anthropic)",
  openai: "OpenAI",
  gemini: "Google Gemini",
  custom: "Other OpenAI-compatible API",
};

/** Suggested model ids; the user can type any model their account has. */
export const FRONTIER_MODEL_HINT: Record<FrontierProvider, string> = {
  none: "",
  anthropic: "claude-opus-5-5",
  openai: "",
  gemini: "",
  custom: "",
};

export const secretName = (p: FrontierProvider) => `frontier-key-${p}`;

const trimSlash = (s: string) => s.replace(/\/+$/, "");

function check(status: number, body: string, who: string) {
  if (status < 200 || status >= 300) {
    let msg = body.slice(0, 300);
    try {
      const j = JSON.parse(body);
      msg = j.error?.message ?? j.error ?? j.message ?? msg;
    } catch {
      /* keep raw text */
    }
    throw new Error(`${who} answered ${status}: ${typeof msg === "string" ? msg : JSON.stringify(msg)}`);
  }
}

/** Common local servers, tried in order. */
export const LOCAL_CANDIDATES = [
  { label: "LM Studio", url: "http://localhost:1234" },
  { label: "Ollama", url: "http://localhost:11434" },
  { label: "llama.cpp server", url: "http://localhost:8080" },
  { label: "Jan", url: "http://localhost:1337" },
];

export async function listLocalModels(baseUrl: string): Promise<string[]> {
  const r = await httpRequest(`${trimSlash(baseUrl)}/v1/models`, { timeoutSecs: 5 });
  check(r.status, r.body, "The local server");
  const j = JSON.parse(r.body) as { data?: Array<{ id: string; type?: string }> };
  return (j.data ?? []).filter((m) => !/embed/i.test(m.id) && m.type !== "embeddings").map((m) => m.id);
}

export async function detectLocal(): Promise<{ url: string; label: string; models: string[] } | null> {
  for (const c of LOCAL_CANDIDATES) {
    try {
      const models = await listLocalModels(c.url);
      return { ...c, models };
    } catch {
      /* try the next one */
    }
  }
  return null;
}

/** OpenAI-style chat completion. Reads `reasoning_content` too: some servers put the whole answer there. */
function openAiCompatible(baseUrl: string, model: string, apiKey: string | null, who: string, temperature?: number): AiComplete {
  return async (messages: AiMessage[]) => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const body: Record<string, unknown> = { model, messages, max_tokens: 2000 };
    if (temperature !== undefined) body.temperature = temperature;
    const r = await httpRequest(`${trimSlash(baseUrl)}/v1/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      timeoutSecs: 300,
    });
    check(r.status, r.body, who);
    const m = JSON.parse(r.body).choices?.[0]?.message ?? {};
    return String(m.content || m.reasoning_content || m.reasoning || "");
  };
}

/** Claude via the Messages API (raw HTTP from the desktop side). */
function anthropic(model: string, apiKey: string): AiComplete {
  return async (messages: AiMessage[]) => {
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const r = await httpRequest("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2026-10-21",
        // If a safety classifier declines, the API retries on a suitable fallback model.
        "anthropic-beta": "server-side-fallback-2026-07-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 16000,
        system,
        fallbacks: "default",
        messages: messages.filter((m) => m.role === "user").map((m) => ({ role: "user", content: m.content })),
      }),
      timeoutSecs: 600,
    });
    check(r.status, r.body, "Claude");
    const j = JSON.parse(r.body) as { stop_reason?: string; content?: Array<{ type: string; text?: string }> };
    if (j.stop_reason === "refusal") throw new Error("Claude declined this request.");
    return (j.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
  };
}

function gemini(model: string, apiKey: string): AiComplete {
  return async (messages: AiMessage[]) => {
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const r = await httpRequest(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.filter((m) => m.role === "user").map((m) => ({ role: "user", parts: [{ text: m.content }] })),
      }),
      timeoutSecs: 300,
    });
    check(r.status, r.body, "Gemini");
    const j = JSON.parse(r.body) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    return (j.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
  };
}

export function localClient(s: AiSettings): AiComplete | null {
  if (!s.local.enabled || !s.local.baseUrl || !s.local.model) return null;
  return openAiCompatible(s.local.baseUrl, s.local.model, null, "The local AI", 0);
}

export async function frontierClient(s: AiSettings): Promise<AiComplete | null> {
  const { provider, model, baseUrl } = s.frontier;
  if (provider === "none" || !model) return null;
  const key = await getSecret(secretName(provider));
  if (!key) return null;
  switch (provider) {
    case "anthropic":
      return anthropic(model, key);
    case "openai":
      return openAiCompatible("https://api.openai.com", model, key, "OpenAI");
    case "gemini":
      return gemini(model, key);
    case "custom":
      return baseUrl ? openAiCompatible(baseUrl, model, key, "The API") : null;
  }
}
