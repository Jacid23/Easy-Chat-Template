import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyEdits, changesFromStamp, compile, readStamp, removeStamp, renderScenario, SCENARIOS, detectFamily, stampTemplate, type Edit } from "../src";

const fixtures = readdirSync("fixtures").filter((f) => f.endsWith(".jinja"));

describe("the note the app leaves in templates it writes", () => {
  it("changes nothing the model sees", () => {
    for (const f of fixtures) {
      const src = readFileSync(`fixtures/${f}`, "utf8");
      const stamped = stampTemplate(src, src, [{ kind: "default", name: "x", value: "ünïcode ✓" }]);
      const fam = detectFamily(src);
      for (const sc of SCENARIOS) {
        const a = renderScenario(compile(src), sc, {}, fam);
        const b = renderScenario(compile(stamped), sc, {}, fam);
        expect(b, `${f} / ${sc.id}`).toEqual(a);
      }
    }
  });

  it("reads back the exact changes, and only for the original it was made from", () => {
    const src = readFileSync(`fixtures/${fixtures[0]}`, "utf8");
    const edits: Edit[] = [{ kind: "default", name: "enable_thinking", value: false }];
    const out = stampTemplate(applyEdits(src, edits).source, src, edits);
    expect(readStamp(out)?.edits).toEqual(edits);
    expect(changesFromStamp(src, out)).toEqual(edits);
    expect(changesFromStamp(src + " ", out)).toBeNull();
    expect(changesFromStamp(src, out.replace("{%", "{%-"))).toBeNull();
    expect(removeStamp(out)).toBe(applyEdits(src, edits).source);
  });

  it("keeps a single note when stamped again", () => {
    const once = stampTemplate("hello\n", "hello\n", []);
    const twice = stampTemplate(once, "hello\n", []);
    expect(twice.match(/easy-chat-template/g)).toHaveLength(1);
    expect(twice.endsWith("#}\n")).toBe(true);
  });
});

import { analyze, changesByName, present } from "../src";

describe("reading a template changed outside the app", () => {
  it("finds changed settings by name", () => {
    const src = readFileSync("fixtures/gpt-oss-20b.jinja", "utf8");
    const changed = applyEdits(src, [{ kind: "default", name: "reasoning_effort", value: "low" }]).source;
    const p = (t: string) => present(analyze(t), () => "");
    expect(changesByName(p(src), p(changed))).toEqual([{ kind: "default", name: "reasoning_effort", value: "low" }]);
    expect(changesByName(p(src), p(src))).toEqual([]);
  });
});
