import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  analyze, applyEdits, compile, detectFamily, lineDiff, optionInjection, parseJsonLoose, readOverrideTemplate,
  renderScenario, SCENARIOS, splitPersonas, verifyEdits, writeOverrideTemplate, type Edit,
} from "../src";

const dir = path.join(__dirname, "../fixtures");
const fixture = (name: string) => fs.readFileSync(path.join(dir, name), "utf8");
const all = fs.readdirSync(dir).filter((f) => f.endsWith(".jinja"));

function renderNoSettings(source: string, settings: Record<string, unknown> = {}) {
  const c = compile(source);
  const family = detectFamily(source);
  return SCENARIOS.map((s) => renderScenario(c, s, settings, family));
}

describe("every fixture", () => {
  it.each(all)("%s parses and renders every sample conversation", (f) => {
    const src = fixture(f);
    expect(compile(src).parseError).toBeNull();
    for (const r of renderNoSettings(src)) expect(r.ok ? "ok" : r.error).toBe("ok");
  });

  it.each(all)("%s is analyzed in under 3 s", (f) => {
    const t0 = performance.now();
    analyze(fixture(f));
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});

describe("DavidAU Inkling: the thinking-off crash", () => {
  const src = fixture("davidau-inkling-heretic-50x.jinja");
  const a = analyze(src);

  it("finds the crash and the fallback that causes it", () => {
    const p = a.problems.find((x) => x.id === "break-enable_thinking");
    expect(p?.title).toBe("Turning thinking off crashes this template");
    expect(p?.fix?.edits).toEqual([{ kind: "constant", name: "default_effort_instruct", value: "off" }]);
    expect(a.constants.find((k) => k.name === "default_effort_instruct")?.outsideOptions).toBe(true);
  });

  it("lists every named mode as options", () => {
    const effort = a.settings.find((s) => s.name === "reasoning_effort")!;
    expect(effort.kind).toBe("select");
    for (const mode of ["vader", "deeptree", "socrates", "holodeck", "agi-pkd-vader-comedy"]) expect(effort.options).toContain(mode);
  });

  it("the fix renders with thinking off and breaks nothing else", () => {
    const edits = a.problems.find((x) => x.id === "break-enable_thinking")!.fix!.edits;
    const next = applyEdits(src, edits).source;
    const report = verifyEdits(src, next, edits);
    expect(report.ok).toBe(true);
    expect(report.rows.filter((r) => r.variant === "enable_thinking = false").every((r) => r.status === "fixed")).toBe(true);
    expect(report.rows.some((r) => r.status === "broken")).toBe(false);
    // Only the one literal changed.
    const changed = lineDiff(src, next).filter((l) => l.kind === "add" || l.kind === "remove");
    expect(changed.map((l) => l.text)).toEqual([
      "{%- set default_effort_instruct = 'minimal' %}",
      "{%- set default_effort_instruct = 'off' %}",
    ]);
  });

  it("extracts the text a mode injects and splits combined personas", () => {
    const family = detectFamily(src);
    expect(optionInjection(src, family, "reasoning_effort", "vader", "off")).toContain("Darth Vader");
    const mix = optionInjection(src, family, "reasoning_effort", "agi-pkd-vader-comedy", "off");
    expect(splitPersonas(mix).length).toBeGreaterThanOrEqual(3);
  });
});

describe("baking in defaults", () => {
  const cases: Array<[string, Edit, string]> = [
    ["qwen3-8b.jinja", { kind: "default", name: "enable_thinking", value: false }, "added-default"],
    ["gemma-4-31b-it.jinja", { kind: "default", name: "enable_thinking", value: true }, "replaced-default"],
    ["gpt-oss-20b.jinja", { kind: "default", name: "reasoning_effort", value: "high" }, "replaced-default"],
    ["qwen4-35b-a3b.jinja", { kind: "default", name: "preserve_thinking", value: false }, "replaced-default"],
    ["davidau-inkling-heretic-50x.jinja", { kind: "default", name: "reasoning_effort", value: "vader" }, "added-default"],
  ];

  it.each(cases)("%s: %o renders exactly like sending that value", (f, edit, method) => {
    const src = fixture(f);
    const out = applyEdits(src, [edit]);
    expect(out.applied[0].method).toBe(method);
    const report = verifyEdits(src, out.source, [edit]);
    expect(report.defaultsMatch).toBe(true);
    expect(report.ok).toBe(true);
  });

  it("catches a default that would crash once thinking is turned off", () => {
    // Qwen4 refuses reasoning_effort=low together with enable_thinking=false.
    const src = fixture("qwen4-35b-a3b.jinja");
    const edit: Edit = { kind: "default", name: "reasoning_effort", value: "low" };
    const report = verifyEdits(src, applyEdits(src, [edit]).source, [edit]);
    expect(report.defaultsMatch).toBe(true);
    expect(report.ok).toBe(false);
    const broken = report.rows.filter((r) => r.status === "broken");
    expect(broken.length).toBeGreaterThan(0);
    expect(broken.every((r) => r.variant === "enable_thinking = false")).toBe(true);
    expect(broken[0].error).toContain("Conflicting thinking settings");
  });

  it("changes gpt-oss's identity line in place", () => {
    const src = fixture("gpt-oss-20b.jinja");
    const edit: Edit = { kind: "default", name: "model_identity", value: "You are Basement, a local model." };
    const next = applyEdits(src, [edit]).source;
    const r = renderScenario(compile(next), SCENARIOS[0], {}, detectFamily(next));
    expect(r.ok && r.text).toContain("You are Basement, a local model.");
    expect(r.ok && r.text).not.toContain("trained by OpenAI");
  });
});

describe("default system prompt", () => {
  it("finds Dolphin's built-in system prompt and edits it", () => {
    const src = fixture("dolphin-mistral-24b-venice.jinja");
    const a = analyze(src);
    expect(a.systemPrompt.length).toBeGreaterThan(0);
    const first = a.systemPrompt[0];
    const next = applyEdits(src, [{ kind: "literal", start: first.start, end: first.end, value: "You are a pirate." }]).source;
    const r = renderScenario(compile(next), SCENARIOS[1], {}, detectFamily(next));
    expect(r.ok && r.text).toContain("You are a pirate.");
  });
});

describe("findings that need no AI", () => {
  it("flags templates whose replies start inside <think>", () => {
    expect(analyze(fixture("qwen3.6-35b-a3b.jinja")).problems.map((p) => p.id)).toContain("opens-thinking");
  });

  it("knows Qwen3 thinks by default and Gemma 4 doesn't", () => {
    expect(analyze(fixture("qwen3-8b.jinja")).settings.find((s) => s.name === "enable_thinking")?.defaultValue).toBe(true);
    expect(analyze(fixture("gemma-4-31b-it.jinja")).settings.find((s) => s.name === "enable_thinking")?.defaultValue).toBe(false);
  });

  it("treats gpt-oss built-in tools as a list, not a switch", () => {
    const s = analyze(fixture("gpt-oss-20b.jinja")).settings.find((x) => x.name === "builtin_tools")!;
    expect(s.kind).toBe("list");
    expect(s.options).toEqual(["browser", "python"]);
    expect(s.breaks).toEqual([]);
  });
});

describe("LM Studio override files", () => {
  it("sets the template and keeps every other setting", () => {
    const existing = JSON.stringify({
      preset: "",
      operation: { fields: [{ key: "llm.prediction.reasoning.enableThinking", value: false }] },
      load: { fields: [{ key: "llm.load.contextLength", value: 32768 }] },
    });
    const out = writeOverrideTemplate(existing, "{{ messages }}");
    expect(readOverrideTemplate(out)).toBe("{{ messages }}");
    const parsed = JSON.parse(out);
    expect(parsed.operation.fields).toEqual([{ key: "llm.prediction.reasoning.enableThinking", value: false }]);
    expect(parsed.load.fields[0]).toEqual({ key: "llm.load.contextLength", value: 32768 });
  });
});

describe("AI answer parsing", () => {
  it("reads JSON wrapped in think tags, fences or prose", () => {
    expect(parseJsonLoose('<think>hmm {"x":1}</think>```json\n{"label":"A","n":2}\n```')).toEqual({ label: "A", n: 2 });
    expect(parseJsonLoose('Sure! {"a": "b}"} done')).toEqual({ a: "b}" });
    expect(parseJsonLoose("no json")).toBeNull();
  });
});
