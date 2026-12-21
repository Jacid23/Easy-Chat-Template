import { describe, expect, it } from "vitest";
import { analyze, applyEdits, compatRewrite, compile, makeEdit, present } from "../src";

// Written for this test to mirror what real templates (e.g. Muse-Glimmer) do: an identity line,
// dates, a strength table per effort level, an option that only matters with tools, `is sameas`,
// which LM Studio's reader can't parse, and a `unique` filter it can't run.
const TEMPLATE = `{%- set reasoning_effort = reasoning_effort | default('xhigh', true) -%}
{%- set cutoff_date = cutoff_date | default('2026-02-28') -%}
{%- set current_date = current_date | default(strftime_now('%Y-%m-%d') if strftime_now is defined else none) -%}
{%- set strength_map = {'low': 8, 'medium': 32, 'high': 256, 'xhigh': 512} -%}
{%- set deferred_render_mode = deferred_render_mode | default('tool_name_and_description') -%}
{%- set flags = namespace(t=false) -%}
{%- for m in messages -%}{%- set flags.t = flags.t or m.get('hidden') is not sameas false -%}{%- endfor -%}
<|start|>system<|message|>You are a friendly open model trained by an example lab.
Knowledge cutoff: {{ cutoff_date }}.
{%- if current_date %}
Current date: {{ current_date }}.{% endif %}
Reasoning strength: {{ strength_map[reasoning_effort] }}.
{%- if tools %}
Tools:{% for t in tools | map(attribute='function') | map(attribute='name') | unique(case_sensitive=true) | list %} {{ t }}{% if deferred_render_mode == 'tool_name_only' %}{% endif %}{% endfor %}
{%- endif %}<|eot|>
{%- for m in messages %}<|start|>{{ m.role }}<|message|>{{ m.content }}<|eot|>{% endfor %}
{%- if add_generation_prompt %}<|start|>assistant{% endif %}`;

describe("templates LM Studio can't read", () => {
  it("swaps `is sameas` only inside tags and never in text or strings", () => {
    const r = compatRewrite(`{{ x is sameas false }} is sameas false {{ 'is sameas false' }} {% if y is not sameas none %}{% endif %}`);
    expect(r.source).toBe(`{{ x is false }} is sameas false {{ 'is sameas false' }} {% if y is not none %}{% endif %}`);
    expect(r.applied[0].count).toBe(2);
  });

  it("reads the template anyway, offers a Fix, and the fixed output parses as written", () => {
    expect(compile(TEMPLATE).compat).not.toBeNull();
    const a = analyze(TEMPLATE);
    expect(a.parseError).toBeNull();
    const p = present(a);
    const notice = p.notices.find((n) => n.id === "compat")!;
    expect(notice.easy.title).toBe("LM Studio can't read this template");
    const fixed = applyEdits(TEMPLATE, notice.fix!.edits).source;
    const c = compile(fixed);
    expect(c.parseError).toBeNull();
    expect(c.compat).toBeNull();
  });

  it("says plainly when tools will fail in LM Studio and why", () => {
    const p = present(analyze(TEMPLATE));
    const tools = p.notices.find((n) => n.id === "base-tools")!;
    expect(tools.easy.title).toBe("This model fails when tools are used in LM Studio");
    expect(tools.easy.detail).toMatch(/"unique" filter/);
  });
});

describe("every option the template offers", () => {
  const a = analyze(TEMPLATE);
  const items = present(a).categories.flatMap((c) => c.items);
  const byLabel = (l: string) => items.find((i) => i.easy.label === l)!;

  it("finds the effort levels, the strength per level and what the model reads", () => {
    expect(byLabel("How hard it thinks").control).toEqual({ type: "slider", stops: ["low", "medium", "high", "xhigh"] });
    const low = byLabel("Reasoning strength at Low");
    expect(low.defaultValue).toBe(8);
    expect(low.category).toBe("thinking");
    expect(low.easy.what).toBe('The number the model is told as "Reasoning strength: 8" when "How hard it thinks" is set to Low.');
    // Changing it writes the new number into the table and nothing else.
    const out = applyEdits(TEMPLATE, [makeEdit(low.target, 12)]).source;
    expect(out).toContain("{'low': 12, 'medium': 32");
  });

  it("shows dates as text, never borrowing another setting's choices", () => {
    const cutoff = byLabel("Knowledge cutoff date");
    expect(cutoff.control.type).toBe("text");
    expect(cutoff.defaultValue).toBe("2026-02-28");
    const today = byLabel("Today's date");
    expect(today.control.type).toBe("text");
    expect(today.placeholder?.easy).toBe("Filled in automatically with today's date");
  });

  it("finds the identity line and the option that only matters with tools", () => {
    expect(byLabel("Who the model says it is").defaultValue).toBe("You are a friendly open model trained by an example lab.");
    const hidden = byLabel("How hidden tools are listed");
    expect(hidden.category).toBe("tools");
    expect(hidden.defaultValue).toBe("tool_name_and_description");
  });
});
