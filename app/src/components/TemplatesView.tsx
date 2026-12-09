import { useMemo, useState } from "react";
import type { Mode } from "@ect/core";

/** The only place template code appears: the original that came in and the new one going out. */
export function TemplatesView(props: { original: string; edited: string; changed: boolean; mode: Mode; origin: string; onCopy: (text: string) => void }) {
  const { original, edited, changed, mode, origin, onCopy } = props;
  const [which, setWhich] = useState<"new" | "original">(changed ? "new" : "original");
  const text = which === "new" ? edited : original;
  const lines = useMemo(() => text.split("\n"), [text]);
  const originalLines = useMemo(() => new Set(original.split("\n")), [original]);

  return (
    <div className="page-inner">
      <h1>{mode === "easy" ? "Templates" : "Template source"}</h1>
      <p className="blurb">
        {mode === "easy"
          ? "The template that came in, and the new one with your changes. This is what you copy into LM Studio or another app."
          : `Original: ${origin}. The new template is the original plus surgical edits; added lines are highlighted.`}
      </p>
      <div className="code-tabs">
        <div className="mode-switch" role="group" aria-label="Which template">
          <button aria-pressed={which === "original"} onClick={() => setWhich("original")}>Original</button>
          <button aria-pressed={which === "new"} onClick={() => setWhich("new")}>New{changed ? "" : " (no changes yet)"}</button>
        </div>
        <span className="spacer" />
        <span className="hint">{lines.length.toLocaleString()} lines</span>
        <button className="btn small" onClick={() => onCopy(text)}>Copy {which === "new" ? "new" : "original"}</button>
      </div>
      <pre className="code" aria-label={`${which} template`}>
        {lines.map((l, i) => (
          <span key={i} className={`ln${which === "new" && changed && !originalLines.has(l) ? " added" : ""}`}>
            <span className="n">{i + 1}</span>
            <span className="t">{l || " "}{"\n"}</span>
          </span>
        ))}
      </pre>
    </div>
  );
}
