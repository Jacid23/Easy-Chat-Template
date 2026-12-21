import { describe, expect, it } from "vitest";
import { installedModels, parseRemoteDump } from "../src";

const cache = (paths: string[]) =>
  JSON.stringify({
    json: { map: paths.map((p) => [p, { metadata: { name: p.split("/").pop(), arch: "qwen3", chatTemplate: "{{ messages }}" } }]) },
    meta: {},
  });

const dump = (files: string[], cached: string[], overrides: Record<string, string> = {}) =>
  [
    "@@ECT dir",
    "/home/me/.lmstudio",
    "@@ECT settings",
    JSON.stringify({ downloadsFolder: "/data/models", language: "en" }, null, 2),
    "@@ECT cache",
    cache(cached.map((c) => `/data/models/${c}`)),
    ...Object.entries(overrides).flatMap(([rel, json]) => [`@@ECT override ${rel}.json`, json]),
    "@@ECT files",
    ...files,
    "@@ECT end",
    "",
  ].join("\n");

const withTemplate = JSON.stringify(
  { preset: "", load: { fields: [{ key: "llm.load.promptTemplate", value: { type: "jinja", jinjaPromptTemplate: { template: "MINE" } } }] } },
  null,
  2,
);

describe("LM Studio on another machine", () => {
  it("reads the sections the server sends back", () => {
    const raw = parseRemoteDump(dump(["a/b/c.gguf"], ["a/b/c.gguf"], { "a/b/c.gguf": withTemplate }));
    expect(raw.lmstudioDir).toBe("/home/me/.lmstudio");
    expect(raw.modelsFolder).toBe("/data/models");
    expect(raw.files).toEqual(["a/b/c.gguf"]);
    expect(raw.overrides).toEqual([{ relPath: "a/b/c.gguf", json: withTemplate }]);
  });

  it("lists only models whose files are still there, with any template set for them", () => {
    const raw = parseRemoteDump(dump(["q/Qwen3-8B-GGUF/q4.gguf"], ["q/Qwen3-8B-GGUF/q4.gguf", "old/Renamed-GGUF/q4.gguf"], { "q/Qwen3-8B-GGUF/q4.gguf": withTemplate }));
    const models = installedModels(raw);
    expect(models.map((m) => m.model.relPath)).toEqual(["q/Qwen3-8B-GGUF/q4.gguf"]);
    expect(models[0].overrideTemplate).toBe("MINE");
  });

  it("falls back to the models folder inside LM Studio's folder", () => {
    const text = dump([], []).replace(/"downloadsFolder": "\/data\/models",\n/, "");
    expect(parseRemoteDump(text).modelsFolder).toBe("/home/me/.lmstudio/models");
  });
});
