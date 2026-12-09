import { useMemo } from "react";
import { lineDiff, type VerifyReport } from "@ect/core";

const STATUS_LABEL = {
  same: { text: "Same", cls: "" },
  changed: { text: "Changed", cls: "edit" },
  fixed: { text: "Fixed", cls: "good" },
  broken: { text: "Now fails", cls: "bad" },
  "still-broken": { text: "Still fails", cls: "warn" },
} as const;

export function Changes({ original, edited, report }: { original: string; edited: string; report: VerifyReport | null }) {
  const diff = useMemo(() => lineDiff(original, edited), [original, edited]);

  if (!report) {
    return <div className="verdict neutral">No changes yet. Use the controls on the left; every change is tested here.</div>;
  }
  const interesting = report.rows.filter((r) => r.status !== "same");
  const sameCount = report.rows.length - interesting.length;

  return (
    <div className="stack">
      <div className={`verdict ${report.ok ? "ok" : "bad"}`} role="status">
        {report.ok ? "✓ Passed" : "✗ Problem"} — {report.summary}.
      </div>
      {report.defaultsMatch === true && (
        <p className="small muted">Each new default renders exactly like an app sending that value to the original template.</p>
      )}
      {report.defaultsMatch === false && (
        <div className="note bad">A new default doesn't behave like sending that value to the original. Check the preview before using it.</div>
      )}
      <table className="grid">
        <thead>
          <tr>
            <th>Conversation</th>
            <th>App sends</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {interesting.map((r, i) => (
            <tr key={i}>
              <td>{r.scenario}</td>
              <td className="mono small">{r.variant}</td>
              <td>
                <span className={`badge ${STATUS_LABEL[r.status].cls}`}>{STATUS_LABEL[r.status].text}</span>
                {r.error && <div className="small muted" style={{ marginTop: 4 }}>{r.error}</div>}
              </td>
            </tr>
          ))}
          {sameCount > 0 && (
            <tr>
              <td colSpan={3} className="small muted">{sameCount} other test{sameCount > 1 ? "s" : ""} render exactly as before.</td>
            </tr>
          )}
        </tbody>
      </table>
      <h3 className="section-title" style={{ marginTop: 18 }}>Template text that changed</h3>
      <div className="diff mono" role="region" aria-label="Line differences">
        {diff.map((l, i) =>
          l.kind === "skip" ? (
            <div key={i} className="diff-line skip">⋯ {l.text} ⋯</div>
          ) : (
            <div key={i} className={`diff-line ${l.kind}`}>
              <span className="ln">{l.kind === "add" ? l.newLine : l.oldLine}</span>
              <span aria-label={l.kind === "add" ? "added" : l.kind === "remove" ? "removed" : undefined}>
                {l.kind === "add" ? "+" : l.kind === "remove" ? "−" : " "}
              </span>
              <span>{l.text || " "}</span>
            </div>
          ),
        )}
      </div>
    </div>
  );
}
