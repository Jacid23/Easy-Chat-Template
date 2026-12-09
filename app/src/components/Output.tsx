import type { VerifyReport } from "@ect/core";

export function Output(props: {
  text: string;
  report: VerifyReport | null;
  onCopy: () => void;
  onSave: () => void;
  onApply: (() => void) | null;
  onRestore: (() => void) | null;
  applyHint: string | null;
}) {
  const { text, report, onCopy, onSave, onApply, onRestore, applyHint } = props;
  return (
    <div className="stack">
      <div className="panel-bar">
        <button className="btn primary" onClick={onCopy}>Copy template</button>
        <button className="btn" onClick={onSave}>Save as .jinja…</button>
        {onApply && <button className="btn" onClick={onApply}>Apply to LM Studio</button>}
        {onRestore && <button className="btn ghost danger" onClick={onRestore}>Restore the model's own template</button>}
        <span className="spacer" />
        {report && <span className={`badge ${report.ok ? "good" : "bad"}`}>{report.ok ? "Tests passed" : "Tests failed"}</span>}
      </div>
      {report && !report.ok && (
        <div className="note bad">Some tests fail with your changes (see Changes). You can still copy it, but the model may not run.</div>
      )}
      {applyHint && <p className="small muted" style={{ margin: 0 }}>{applyHint}</p>}
      <p className="small muted" style={{ margin: 0 }}>
        Paste this into LM Studio under My Models → model settings → Prompt Template, or into llama.cpp with
        <code> --chat-template-file</code>.
      </p>
      <textarea className="field mono" readOnly value={text} style={{ minHeight: "60vh" }} aria-label="New template" spellCheck={false} />
    </div>
  );
}
