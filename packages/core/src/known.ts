/** Plain-English labels for settings that many templates share. AI is only asked about names not listed here. */
export interface KnownSetting {
  label: string;
  description: string;
  /** What front-ends usually send it, so users know whether a runtime can reach it. */
  sentBy?: string;
  /** Typical values when the template itself does not list them. */
  options?: string[];
}

export const KNOWN_SETTINGS: Record<string, KnownSetting> = {
  enable_thinking: {
    label: "Thinking",
    description: "Lets the model reason step by step before it answers.",
    sentBy: "LM Studio's thinking toggle, llama.cpp --chat-template-kwargs, vLLM",
  },
  thinking: { label: "Thinking", description: "Lets the model reason step by step before it answers." },
  reasoning_effort: {
    label: "Reasoning effort",
    description: "How much the model reasons before answering. Some templates also use it to pick a named mode.",
    sentBy: "LM Studio's reasoning selector (gpt-oss), OpenAI-style APIs",
    options: ["low", "medium", "high"],
  },
  reasoning_strength: { label: "Reasoning strength", description: "How much the model reasons before answering." },
  preserve_thinking: {
    label: "Keep earlier thinking",
    description: "Keeps the model's reasoning from earlier turns in the conversation instead of dropping it.",
  },
  preserve_reasoning: {
    label: "Keep earlier reasoning",
    description: "Keeps the model's reasoning from earlier turns in the conversation instead of dropping it.",
  },
  keep_past_thinking: {
    label: "Keep earlier thinking",
    description: "Keeps the model's reasoning from earlier turns in the conversation instead of dropping it.",
  },
  auto_disable_thinking_with_tools: {
    label: "No thinking when tools are on",
    description: "Turns thinking off automatically whenever tools are available.",
  },
  max_tool_arg_chars: {
    label: "Tool input length limit",
    description: "Cuts long tool inputs to this many characters in the history. 0 means no limit.",
  },
  max_tool_response_chars: {
    label: "Tool result length limit",
    description: "Cuts long tool results to this many characters in the history. 0 means no limit.",
  },
  add_vision_id: {
    label: "Number images and videos",
    description: "Adds labels like \"Picture 1:\" before each image or video.",
  },
  model_identity: {
    label: "Model identity line",
    description: "The sentence that tells the model who it is, placed at the top of every conversation.",
  },
  builtin_tools: {
    label: "Built-in tools",
    description: "Turns on tools the model was trained with, such as browsing or Python.",
    options: ["browser", "python"],
  },
  tools_in_user_message: {
    label: "Put tools in the user message",
    description: "Lists the available tools inside the first user message instead of the system prompt.",
  },
  date_string: { label: "Today's date", description: "The date written into the system prompt." },
  current_date: { label: "Today's date", description: "The date written into the system prompt." },
  knowledge_cutoff: { label: "Knowledge cutoff", description: "The training cutoff date written into the system prompt." },
  continue_final_message: {
    label: "Continue the last message",
    description: "Lets the model keep writing the final message instead of starting a new reply.",
  },
  add_system_prompt: { label: "Add system prompt", description: "Whether the template adds its system prompt." },
  tool_call_format: { label: "Tool call format", description: "Which format the model uses to call tools." },
  default_system_message: { label: "Default system prompt", description: "System prompt used when the conversation has none." },
};

/** Settings the thinking toggle in common front-ends sends. */
export const THINKING_SWITCHES = ["enable_thinking", "thinking"];
