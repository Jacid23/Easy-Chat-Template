/** Sample conversations every template is rendered against. */
export interface Scenario {
  id: string;
  label: string;
  messages: Array<Record<string, unknown>>;
  tools?: Array<Record<string, unknown>>;
}

export const SAMPLE_TOOLS = [
  {
    type: "function",
    function: {
      name: "get_weather",
      description: "Get the current weather for a city",
      parameters: {
        type: "object",
        properties: { city: { type: "string", description: "City name" } },
        required: ["city"],
      },
    },
  },
];

export const SCENARIOS: Scenario[] = [
  {
    id: "chat",
    label: "System + user",
    messages: [
      { role: "system", content: "You are a helpful assistant." },
      { role: "user", content: "Hello! Who are you?" },
    ],
  },
  {
    id: "no-system",
    label: "User only (no system prompt)",
    messages: [{ role: "user", content: "Hello! Who are you?" }],
  },
  {
    id: "multi-turn",
    label: "Multi-turn with earlier thinking",
    messages: [
      { role: "system", content: "You are a helpful assistant." },
      { role: "user", content: "What is 2 + 2?" },
      { role: "assistant", content: "2 + 2 = 4.", reasoning_content: "Simple addition: 2 + 2 is 4." },
      { role: "user", content: "And times 3?" },
    ],
  },
  {
    id: "tools",
    label: "Tool call and result",
    tools: SAMPLE_TOOLS,
    messages: [
      { role: "system", content: "You are a helpful assistant." },
      { role: "user", content: "What's the weather in Paris?" },
      {
        role: "assistant",
        content: "",
        tool_calls: [{ id: "call0a1b2", type: "function", function: { name: "get_weather", arguments: { city: "Paris" } } }],
      },
      { role: "tool", tool_call_id: "call0a1b2", name: "get_weather", content: "{\"temp_c\": 18, \"sky\": \"clear\"}" },
    ],
  },
];

export function scenarioById(id: string): Scenario {
  return SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0];
}
