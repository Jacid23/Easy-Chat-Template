/**
 * Settings many templates share, written by hand in two voices:
 * Easy (for anyone) and Advanced (correct terminology). AI is only asked about names not listed here.
 */

export type CategoryId = "thinking" | "modes" | "instructions" | "tools" | "images" | "history" | "other";

export interface CategoryInfo {
  id: CategoryId;
  easy: { title: string; blurb: string };
  advanced: { title: string; blurb: string };
}

export const CATEGORIES: CategoryInfo[] = [
  {
    id: "thinking",
    easy: { title: "Thinking", blurb: "Whether and how hard the model thinks before it answers." },
    advanced: { title: "Reasoning", blurb: "Reasoning toggles and effort kwargs that shape the generation prompt." },
  },
  {
    id: "modes",
    easy: { title: "Personality & modes", blurb: "Built-in personalities and styles the model can switch between." },
    advanced: { title: "Modes & personas", blurb: "Named modes the template maps to injected system-prompt text." },
  },
  {
    id: "instructions",
    easy: { title: "Instructions", blurb: "What the model is told about itself and how to behave." },
    advanced: { title: "System prompt", blurb: "Default system/developer message content and the literals it is built from." },
  },
  {
    id: "tools",
    easy: { title: "Tools", blurb: "How the model is told about tools it can use, like search or code." },
    advanced: { title: "Tool calling", blurb: "Tool schema placement, built-in tools and tool-history truncation." },
  },
  {
    id: "images",
    easy: { title: "Pictures & video", blurb: "How images and videos are shown to the model." },
    advanced: { title: "Vision", blurb: "Media placeholders and vision-ID labelling." },
  },
  {
    id: "history",
    easy: { title: "Conversation memory", blurb: "What the model sees of earlier messages." },
    advanced: { title: "History rendering", blurb: "How prior turns, reasoning content and the final message are rendered." },
  },
  {
    id: "other",
    easy: { title: "Other settings", blurb: "Everything else this template lets you change." },
    advanced: { title: "Other variables", blurb: "Remaining template kwargs and top-level constants." },
  },
];

export interface Voice {
  label: string;
  /** What it is. */
  what: string;
  /** How changing it should affect the model. */
  effect: string;
}

export interface KnownSetting {
  category: CategoryId;
  easy: Voice;
  /** Advanced label defaults to the variable name. */
  advanced: { what: string; effect: string };
  /** Easy label and description, kept for the analyzer. */
  label: string;
  description: string;
  /** What front-ends usually send it, so users know whether a runtime can reach it. */
  sentBy?: string;
  /** Typical values when the template itself does not list them. */
  options?: string[];
}

type Entry = Omit<KnownSetting, "label" | "description">;
const entry = (e: Entry): KnownSetting => ({ ...e, label: e.easy.label, description: e.easy.what });

const THINK: Entry = {
  category: "thinking",
  easy: {
    label: "Think before answering",
    what: "The model works through the problem privately before it replies.",
    effect: "On: slower but more careful answers, better at math, code and tricky questions. Off: faster replies that use fewer tokens, but weaker on hard problems.",
  },
  advanced: {
    what: "Boolean chat-template kwarg that gates the reasoning block. Front-ends can send it per request.",
    effect: "False usually pre-fills an empty <think></think> in the generation prompt so the model skips reasoning; true lets the model open its own reasoning block.",
  },
  sentBy: "LM Studio's thinking toggle, llama.cpp --chat-template-kwargs, vLLM",
};

const EFFORT: Entry = {
  category: "thinking",
  easy: {
    label: "How hard it thinks",
    what: "How much effort the model puts into thinking before it answers.",
    effect: "Higher: more thorough, slower, and uses more tokens. Lower: quicker and cheaper, but may miss details.",
  },
  advanced: {
    what: "Reasoning-effort kwarg (OpenAI-style low/medium/high). Some templates map it to named modes or numeric levels.",
    effect: "Changes the reasoning directive written into the system/developer message, or selects injected mode text.",
  },
  sentBy: "LM Studio's reasoning selector (gpt-oss), OpenAI-style APIs",
};

const KEEP_THINKING: Entry = {
  category: "history",
  easy: {
    label: "Remember earlier thinking",
    what: "Keeps the model's private thinking from earlier replies in what it sees next time.",
    effect: "On: more consistent in long chats, but the conversation fills up faster. Off: old thinking is dropped to save room.",
  },
  advanced: {
    what: "Controls whether reasoning_content of prior assistant turns is re-rendered into the history.",
    effect: "False strips reasoning from historical assistant messages (usually all but the latest turn); true re-emits it in think tags, lengthening the prompt but improving KV-cache reuse.",
  },
};

const DATE: Entry = {
  category: "instructions",
  easy: {
    label: "Today's date",
    what: "The date the model is told it is today.",
    effect: "The model uses it for anything involving dates, like \"how long until…\" or \"what year is it\".",
  },
  advanced: {
    what: "Date string interpolated into the system prompt (some templates fall back to strftime_now).",
    effect: "Replaces the date literal in the rendered system/developer message.",
  },
};

export const KNOWN_SETTINGS: Record<string, KnownSetting> = {
  enable_thinking: entry(THINK),
  thinking: entry({ ...THINK, sentBy: undefined }),
  reasoning_effort: entry({ ...EFFORT, options: ["low", "medium", "high"] }),
  reasoning_strength: entry({ ...EFFORT, sentBy: undefined }),
  preserve_thinking: entry(KEEP_THINKING),
  preserve_reasoning: entry(KEEP_THINKING),
  keep_past_thinking: entry(KEEP_THINKING),
  auto_disable_thinking_with_tools: entry({
    category: "tools",
    easy: {
      label: "Skip thinking when tools are on",
      what: "Turns thinking off automatically whenever the model has tools available.",
      effect: "On: quicker, more direct tool use. Off: the model also thinks things through when tools are available.",
    },
    advanced: {
      what: "Boolean kwarg that forces the reasoning block closed when tools are passed.",
      effect: "With tools present and this true, the generation prompt is rendered as if enable_thinking were false.",
    },
  }),
  max_tool_arg_chars: entry({
    category: "tools",
    easy: {
      label: "Shorten long tool inputs",
      what: "Cuts long tool inputs in earlier messages down to this many characters. 0 means no limit.",
      effect: "Lower: saves room in long tool-heavy chats, but the model sees less of what it sent earlier.",
    },
    advanced: {
      what: "Integer kwarg truncating tool_call arguments in historical turns.",
      effect: "Arguments longer than this are truncated when re-rendered; 0 disables truncation.",
    },
  }),
  max_tool_response_chars: entry({
    category: "tools",
    easy: {
      label: "Shorten long tool results",
      what: "Cuts long tool results in earlier messages down to this many characters. 0 means no limit.",
      effect: "Lower: saves room, but the model may forget details from earlier results.",
    },
    advanced: {
      what: "Integer kwarg truncating tool-role message content in history.",
      effect: "Tool responses longer than this are truncated when re-rendered; 0 disables truncation.",
    },
  }),
  add_vision_id: entry({
    category: "images",
    easy: {
      label: "Number pictures and videos",
      what: "Adds labels like \"Picture 1:\" before each image or video.",
      effect: "On: helps the model tell several images apart and talk about a specific one. Off: images aren't labelled.",
    },
    advanced: {
      what: "Boolean kwarg that prefixes each media placeholder with an index label.",
      effect: "Emits \"Picture N:\" / \"Video N:\" before vision tokens, with counters across the conversation.",
    },
  }),
  model_identity: entry({
    category: "instructions",
    easy: {
      label: "Who the model says it is",
      what: "The sentence at the top of every conversation that tells the model who it is.",
      effect: "Changing it changes how the model introduces and describes itself.",
    },
    advanced: {
      what: "Identity string rendered at the start of the system message.",
      effect: "Replaces the model-identity literal; affects self-description, not capabilities.",
    },
  }),
  builtin_tools: entry({
    category: "tools",
    easy: {
      label: "Built-in tools",
      what: "Tools the model was trained to use on its own, like web browsing or running Python.",
      effect: "Turning one on tells the model it may use it. Your chat app still has to actually run the tool.",
    },
    advanced: {
      what: "List kwarg naming native tools to declare in the system message.",
      effect: "Each entry adds that tool's namespace/description block to the system message.",
    },
    options: ["browser", "python"],
  }),
  tools_in_user_message: entry({
    category: "tools",
    easy: {
      label: "Describe tools in your message",
      what: "Puts the list of available tools in your first message instead of the model's instructions.",
      effect: "Most models work best the way they were trained (the default). Changing it can make tool use less reliable.",
    },
    advanced: {
      what: "Boolean kwarg (Llama 3 style) controlling where tool JSON schemas are rendered.",
      effect: "True renders tool definitions in the first user turn; false renders them in the system message.",
    },
  }),
  date_string: entry(DATE),
  current_date: entry(DATE),
  knowledge_cutoff: entry({
    category: "instructions",
    easy: {
      label: "Knowledge cutoff date",
      what: "When the model's training knowledge ends.",
      effect: "Helps the model know what it might not know about. A wrong date can make it overconfident about recent events.",
    },
    advanced: {
      what: "Cutoff date literal rendered into the system prompt.",
      effect: "Replaces the knowledge-cutoff line in the system/developer message.",
    },
  }),
  continue_final_message: entry({
    category: "history",
    easy: {
      label: "Continue the last message",
      what: "Lets the model keep writing the final message instead of starting a new reply.",
      effect: "On: good for \"finish this for me\" tasks. Off: the model always starts a fresh reply.",
    },
    advanced: {
      what: "Boolean kwarg that leaves the final message open (no end-of-turn token).",
      effect: "The last message is rendered without its closing token so generation continues it.",
    },
  }),
  add_system_prompt: entry({
    category: "instructions",
    easy: {
      label: "Use the built-in instructions",
      what: "Whether the model gets its built-in instructions when your chat doesn't give any.",
      effect: "Off: the model starts with no instructions at all, which can change its tone and behavior.",
    },
    advanced: {
      what: "Boolean kwarg gating the default system message.",
      effect: "False omits the default system block when the conversation has no system message.",
    },
  }),
  tool_call_format: entry({
    category: "tools",
    easy: {
      label: "Tool call style",
      what: "The format the model uses when it asks to use a tool.",
      effect: "Match it to what your chat app expects, or tool calls may not be recognized.",
    },
    advanced: {
      what: "Kwarg selecting the tool-call serialization (e.g. JSON vs XML-style).",
      effect: "Changes the tool-call instructions and examples rendered for the model.",
    },
  }),
  default_system_message: entry({
    category: "instructions",
    easy: {
      label: "Built-in instructions",
      what: "What the model is told when your chat doesn't give it instructions of its own.",
      effect: "Changing it changes the model's default personality and rules.",
    },
    advanced: {
      what: "Default system message string used when messages[0] is not a system turn.",
      effect: "Replaces the fallback system block content.",
    },
  }),
};

// Other names templates use for the same things.
KNOWN_SETTINGS.cutoff_date = KNOWN_SETTINGS.knowledge_cutoff;
KNOWN_SETTINGS.deferred_render_mode = entry({
  category: "tools",
  options: ["tool_name_and_description", "tool_name_only"],
  easy: {
    label: "How hidden tools are listed",
    what: "Some chat apps keep rarely used tools hidden until the model asks for them. This sets how those hidden tools are listed for the model.",
    effect: "Name and description: the model can tell what each one does, using a little more room. Name only: shortest list, but the model has to guess from the names.",
  },
  advanced: {
    what: "Render mode for tools marked defer_loading: \"tool_name_and_description\" or \"tool_name_only\".",
    effect: "Changes the deferred-tool lines in the tools section; only applies when the request includes deferred tools.",
  },
});

/** Settings the thinking toggle in common front-ends sends. */
export const THINKING_SWITCHES = ["enable_thinking", "thinking"];

/** Guess a category for a name we have no entry for. */
export function guessCategory(name: string): CategoryId {
  const n = name.toLowerCase();
  if (/think|reason|effort|budget/.test(n)) return "thinking";
  if (/persona|mode|style|character|role_?play|personality/.test(n)) return "modes";
  if (/tool|function|call/.test(n)) return "tools";
  if (/image|vision|video|media|picture/.test(n)) return "images";
  if (/system|instruct|identity|prompt|date|cutoff/.test(n)) return "instructions";
  if (/history|preserve|keep|past|previous|truncat/.test(n)) return "history";
  return "other";
}

/** "default_effort_instruct" -> "Default effort instruct". */
export function prettyName(name: string): string {
  const words = name.replace(/^_+/, "").replace(/[_\-.]+/g, " ").trim().split(/\s+/);
  return words
    .map((w, i) => (/^(ai|agi|id|url|api|llm|pkd)$/i.test(w) ? w.toUpperCase() : i === 0 ? w[0].toUpperCase() + w.slice(1) : w.toLowerCase()))
    .join(" ");
}
