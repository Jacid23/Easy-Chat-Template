/** Example templates bundled from the test fixtures (all Apache-2.0; see packages/core/fixtures/SOURCES.md). */
const files = import.meta.glob("../../packages/core/fixtures/*.jinja", { query: "?raw", import: "default" }) as Record<
  string,
  () => Promise<string>
>;

export interface Example {
  id: string;
  label: string;
  note: string;
  load: () => Promise<string>;
}

const META: Record<string, { label: string; note: string }> = {
  "davidau-inkling-heretic-50x": { label: "DavidAU Inkling 2 Mini \"50X\"", note: "244 KB, ~74 modes, crashes with thinking off" },
  "qwen3.6-35b-a3b": { label: "Qwen3.6 35B-A3B", note: "Thinking on by default" },
  "qwen4-35b-a3b": { label: "Qwen4 35B-A3B", note: "Thinking and reasoning effort" },
  "gpt-oss-20b": { label: "gpt-oss 20B", note: "Harmony format, reasoning effort, identity line" },
  "gemma-4-31b-it": { label: "Gemma 4 31B", note: "Thinking off by default" },
  "dolphin-mistral-24b-venice": { label: "Dolphin Mistral 24B Venice", note: "Built-in system prompt" },
  "inkling-2-mini": { label: "Inkling 2 Mini (original)", note: "Numeric effort levels" },
  "qwen3-8b": { label: "Qwen3 8B", note: "Classic thinking switch" },
  "qwen3-coder-next": { label: "Qwen3 Coder Next", note: "Tool calling" },
};

export const EXAMPLES: Example[] = Object.entries(files)
  .map(([path, load]) => {
    const id = path.split("/").pop()!.replace(/\.jinja$/, "");
    const meta = META[id] ?? { label: id, note: "" };
    return { id, ...meta, load };
  })
  .sort((a, b) => Object.keys(META).indexOf(a.id) - Object.keys(META).indexOf(b.id));
