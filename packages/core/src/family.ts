export interface Family {
  id: string;
  label: string;
  /** Tokens most runtimes need when rendering this family. */
  bosToken: string;
  eosToken: string;
}

const FAMILIES: Array<Family & { marker: string | RegExp }> = [
  { id: "harmony", label: "Harmony (gpt-oss)", marker: "<|start|>", bosToken: "<|startoftext|>", eosToken: "<|return|>" },
  { id: "inkling", label: "Inkling", marker: "<|message_user|>", bosToken: "", eosToken: "<|end_message|>" },
  { id: "chatml", label: "ChatML (Qwen and many fine-tunes)", marker: "<|im_start|>", bosToken: "", eosToken: "<|im_end|>" },
  { id: "llama3", label: "Llama 3", marker: "<|start_header_id|>", bosToken: "<|begin_of_text|>", eosToken: "<|eot_id|>" },
  { id: "gemma4", label: "Gemma 4", marker: "<|turn>", bosToken: "<bos>", eosToken: "<turn|>" },
  { id: "gemma", label: "Gemma 2/3", marker: "<start_of_turn>", bosToken: "<bos>", eosToken: "<end_of_turn>" },
  { id: "mistral", label: "Mistral", marker: /\[INST\]|\[SYSTEM_PROMPT\]/, bosToken: "<s>", eosToken: "</s>" },
  { id: "deepseek", label: "DeepSeek", marker: "<｜User｜>", bosToken: "<｜begin▁of▁sentence｜>", eosToken: "<｜end▁of▁sentence｜>" },
  { id: "phi", label: "Phi", marker: "<|user|>", bosToken: "", eosToken: "<|end|>" },
  { id: "vicuna", label: "Vicuna / plain USER-ASSISTANT", marker: "USER:", bosToken: "<s>", eosToken: "</s>" },
];

export const UNKNOWN_FAMILY: Family = { id: "unknown", label: "Unrecognized format", bosToken: "", eosToken: "" };

export function detectFamily(source: string): Family {
  for (const f of FAMILIES) {
    const hit = typeof f.marker === "string" ? source.includes(f.marker) : f.marker.test(source);
    if (hit) {
      const { marker: _marker, ...family } = f;
      return family;
    }
  }
  return UNKNOWN_FAMILY;
}

/** Special tokens the template emits literally, for highlighting and summaries. */
export function specialTokens(source: string): string[] {
  const re = /<\|[^|<>\s]{1,40}\|>|<[a-z_]{2,30}\|>|<\|[a-z_]{2,30}>|<\/?(?:think|start_of_turn|end_of_turn|bos|eos|tool_call|tool_response|tools)>|\[\/?(?:INST|SYSTEM_PROMPT|TOOL_CALLS|AVAILABLE_TOOLS|TOOL_RESULTS|THINK)\]|<｜[^｜]{1,30}｜>/g;
  return [...new Set(source.match(re) ?? [])].sort();
}
