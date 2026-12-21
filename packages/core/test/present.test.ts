import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyze, saveFileName, thinkingTag, fetchTemplate, HfError, parseModelRef, present, prettyOption, repoFromLmStudioPath, searchModels, snippetFor, verdict, verifyEdits, applyEdits, type HttpGet } from "../src";

const fixture = (n: string) => readFileSync(join(__dirname, "..", "fixtures", `${n}.jinja`), "utf8");
const view = (n: string) => {
  const src = fixture(n);
  const a = analyze(src);
  return { a, p: present(a, (name) => snippetFor(src, name)) };
};
const items = (p: ReturnType<typeof present>) => p.categories.flatMap((c) => c.items);

describe("presentation", () => {
  it("describes DavidAU's values from what testing shows, never with filler", () => {
    const { a, p } = view("davidau-inkling-heretic-50x");
    const all = items(p);
    for (const it of all) {
      expect(it.easy.what).not.toMatch(/A value set inside this template|changes the text or behavior/);
      expect(it.easy.effect).not.toMatch(/changes what the template does with it/);
    }
    const medium = all.find((i) => i.name === "system_instruction_DAU_medium" || i.name === "system_instruction_dau_medium")!;
    expect(medium.category).toBe("instructions");
    expect(medium.easy.label).toBe("Instructions for Medium");
    expect(medium.easy.what).toMatch(/^The text added to the model's instructions when "Mode" is set to Medium\. It's empty right now/);
    expect(a.usage[`constant:${medium.name}`]).toEqual({ where: "instructions", when: [{ setting: "reasoning_effort", values: ["medium"] }] });

    const tag = all.find((i) => i.name === "reasoning_tag")!;
    expect(a.usage["constant:reasoning_tag"].where).toBe("pattern");
    expect(tag.easy.label).toBe('Typed code "{REASON:"');

    // Scratch values the template overwrites itself are not settings.
    expect(all.some((i) => i.name === "l_car" || i.name === "reasoning_instructions")).toBe(false);
  });

  it("puts Qwen3's thinking switch under Thinking as a toggle with plain words", () => {
    const { p } = view("qwen3-8b");
    const thinking = p.categories.find((c) => c.info.id === "thinking")!;
    const item = thinking.items.find((i) => i.name === "enable_thinking")!;
    expect(item.control.type).toBe("toggle");
    expect(item.defaultValue).toBe(true);
    expect(item.easy.label).toBe("Think before answering");
    expect(item.easy.effect).toMatch(/faster/);
    expect(item.advanced.label).toBe("enable_thinking");
    expect(item.needsAi).toBe(false);
  });

  it("makes gpt-oss reasoning effort a slider from low to high", () => {
    const { p } = view("gpt-oss-20b");
    const effort = items(p).find((i) => i.name === "reasoning_effort")!;
    expect(effort.control).toEqual({ type: "slider", stops: ["low", "medium", "high"] });
  });

  it("turns DavidAU's 74 modes into grouped cards under Personality & modes", () => {
    const { p } = view("davidau-inkling-heretic-50x");
    const modes = p.categories.find((c) => c.info.id === "modes")!;
    const mode = modes.items.find((i) => i.name === "reasoning_effort")!;
    expect(mode.easy.label).toBe("Mode");
    expect(mode.control.type).toBe("cards");
    if (mode.control.type !== "cards") throw new Error();
    const titles = mode.control.groups.map((g) => g.title);
    expect(titles).toEqual(["Modes", "Mixes", "Effort levels"]);
    expect(mode.control.groups.flatMap((g) => g.options).length).toBe(new Set(mode.control.groups.flatMap((g) => g.options)).size);
  });

  it("explains the DavidAU crash in plain words with a fix", () => {
    const { p } = view("davidau-inkling-heretic-50x");
    const n = p.notices.find((x) => x.id === "break-enable_thinking")!;
    expect(n.easy.title).toBe("Turning thinking off breaks this model");
    expect(n.easy.detail).not.toMatch(/UndefinedValue|join/);
    expect(n.advanced.detail).toMatch(/UndefinedValue/);
    expect(n.fix?.edits[0]).toEqual({ kind: "constant", name: "default_effort_instruct", value: "off" });
  });

  it("gives Inkling's named effort levels an ordered slider", () => {
    const { p } = view("inkling-2-mini");
    const effort = items(p).find((i) => i.name === "reasoning_effort")!;
    expect(effort.control).toEqual({ type: "slider", stops: ["none", "minimal", "low", "medium", "high", "xhigh", "max"] });
  });

  it("shows Dolphin's built-in system prompt as editable instructions", () => {
    const { p } = view("dolphin-mistral-24b-venice");
    const ins = p.categories.find((c) => c.info.id === "instructions")!;
    expect(ins.items.some((i) => i.target.kind === "literal" && i.control.type === "text")).toBe(true);
  });

  it("never lists the same variable twice", () => {
    for (const n of ["davidau-inkling-heretic-50x", "qwen4-35b-a3b", "gpt-oss-20b", "qwen3-coder-next"]) {
      const keys = items(view(n).p).map((i) => i.key);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it("prettifies persona mixes", () => {
    expect(prettyOption("agi-pkd-vader-comedy")).toBe("AGI · PKD + Vader + Comedy");
    expect(prettyOption("xultra")).toBe("Xultra");
  });

  it("writes a plain verdict for a tested fix", () => {
    const src = fixture("davidau-inkling-heretic-50x");
    const edits = [{ kind: "constant" as const, name: "default_effort_instruct", value: "off" }];
    const report = verifyEdits(src, applyEdits(src, edits).source, edits);
    expect(verdict(report, "easy")).toEqual({ ok: true, text: "Tested: works, and fixes 4 problems." });
  });
});

describe("Hugging Face", () => {
  it("reads model IDs, links and LM Studio paths", () => {
    expect(parseModelRef("Qwen/Qwen3-8B")).toEqual({ repo: "Qwen/Qwen3-8B" });
    expect(parseModelRef("https://huggingface.co/Qwen/Qwen3-8B/tree/abc123")).toEqual({ repo: "Qwen/Qwen3-8B", revision: "abc123" });
    expect(parseModelRef("hf.co/lmstudio-community/Qwen3-8B-GGUF?x=1")).toEqual({ repo: "lmstudio-community/Qwen3-8B-GGUF" });
    expect(parseModelRef("qwen3")).toBeNull();
    expect(repoFromLmStudioPath("lmstudio-community/Qwen3-8B-GGUF/Qwen3-8B-Q4_K_M.gguf")).toBe("lmstudio-community/Qwen3-8B-GGUF");
  });

  const fake = (routes: Record<string, { status?: number; body: unknown }>): HttpGet => async (url) => {
    const r = routes[url];
    if (!r) return { status: 404, body: "{}" };
    return { status: r.status ?? 200, body: typeof r.body === "string" ? r.body : JSON.stringify(r.body) };
  };

  it("takes a GGUF repo's template from the API and pins the commit", async () => {
    const get = fake({
      "https://huggingface.co/api/models/o/m-GGUF": { body: { sha: "abc", gguf: { chat_template: "{{ x }}", bos_token: "<s>", eos_token: "</s>" }, cardData: { base_model: "o/m" } } },
    });
    const t = await fetchTemplate({ repo: "o/m-GGUF" }, get);
    expect(t).toMatchObject({ sha: "abc", template: "{{ x }}", source: "gguf", bosToken: "<s>", baseModel: "o/m" });
  });

  it("prefers chat_template.jinja and reads tokens from tokenizer_config.json", async () => {
    const get = fake({
      "https://huggingface.co/api/models/o/m": { body: { sha: "s1", siblings: [{ rfilename: "chat_template.jinja" }, { rfilename: "tokenizer_config.json" }] } },
      "https://huggingface.co/o/m/resolve/s1/tokenizer_config.json": { body: { eos_token: { content: "<|im_end|>" }, chat_template: "old" } },
      "https://huggingface.co/o/m/resolve/s1/chat_template.jinja": { body: "new template" },
    });
    const t = await fetchTemplate({ repo: "o/m" }, get);
    expect(t).toMatchObject({ template: "new template", source: "chat_template.jinja", eosToken: "<|im_end|>" });
  });

  it("picks the default from a list of named templates", async () => {
    const get = fake({
      "https://huggingface.co/api/models/o/m": { body: { sha: "s", siblings: [{ rfilename: "tokenizer_config.json" }] } },
      "https://huggingface.co/o/m/resolve/s/tokenizer_config.json": { body: { chat_template: [{ name: "tool_use", template: "T" }, { name: "default", template: "D" }] } },
    });
    const t = await fetchTemplate({ repo: "o/m" }, get);
    expect(t).toMatchObject({ template: "D", templateName: "default", otherTemplates: ["tool_use"] });
  });

  it("explains gated, missing and template-less models", async () => {
    const gated = fake({
      "https://huggingface.co/api/models/o/g": { body: { sha: "s", siblings: [{ rfilename: "tokenizer_config.json" }] } },
      "https://huggingface.co/o/g/resolve/s/tokenizer_config.json": { status: 401, body: "{}" },
    });
    await expect(fetchTemplate({ repo: "o/g" }, gated)).rejects.toMatchObject({ code: "gated" });
    await expect(fetchTemplate({ repo: "o/nope" }, fake({}))).rejects.toBeInstanceOf(HfError);
    const none = fake({ "https://huggingface.co/api/models/o/n": { body: { sha: "s", siblings: [], cardData: { base_model: "o/base" } } } });
    await expect(fetchTemplate({ repo: "o/n" }, none)).rejects.toThrow(/o\/base/);
  });

  it("filters search results to chat models", async () => {
    const get: HttpGet = async () => ({
      status: 200,
      body: JSON.stringify([
        { id: "Qwen/Qwen3-8B", downloads: 5, pipeline_tag: "text-generation" },
        { id: "Qwen/Qwen3-Embedding-8B", downloads: 4, pipeline_tag: "feature-extraction" },
      ]),
    });
    expect((await searchModels("qwen3 8b", get)).map((m) => m.id)).toEqual(["Qwen/Qwen3-8B"]);
  });
});

describe("saved file names", () => {
  const tag = (n: string, changed: Record<string, unknown> = {}) => {
    const { p } = view(n);
    return thinkingTag(p, (it) => (it.name in changed ? (changed[it.name] as never) : it.defaultValue));
  };

  it("names thinking only when it's one of the changes", () => {
    expect(tag("qwen3-8b")).toBeNull();
    expect(tag("qwen3-8b", { enable_thinking: false })).toBe("think_off");
    expect(tag("gemma-4-31b-it", { enable_thinking: true })).toBe("think_on");
    expect(tag("gpt-oss-20b")).toBeNull();
    expect(tag("gpt-oss-20b", { reasoning_effort: "low" })).toBe("think_low");
    expect(tag("qwen4-35b-a3b", { reasoning_effort: "xhigh" })).toBe("think_xhigh");
    expect(tag("davidau-inkling-heretic-50x", { reasoning_effort: "high" })).toBe("think_high");
    expect(tag("dolphin-mistral-24b-venice")).toBeNull();
  });

  it("puts the change count first", () => {
    expect(saveFileName("Muse-Glimmer", 3, "think_low")).toBe("Muse-Glimmer 3c_think_low.jinja");
    expect(saveFileName("Dolphin", 2, null)).toBe("Dolphin 2c.jinja");
  });
});
