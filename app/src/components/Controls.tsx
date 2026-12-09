import type { Analysis, ConstantControl, Edit, EditValue, Family, Problem } from "@ect/core";
import type { AiHelpers } from "../ai-helpers";
import { AiButton } from "./AiButton";
import { SettingRow } from "./SettingRow";

type Edits = Record<string, Edit>;

export function Controls(props: {
  analysis: Analysis;
  family: Family;
  edits: Edits;
  setEdit: (key: string, edit: Edit | null) => void;
  ai: AiHelpers;
  templateKey: string;
}) {
  const { analysis: a, family, edits, setEdit, ai, templateKey } = props;
  const problems = a.problems.filter((p) => p.id !== "nothing");
  const nothing = a.problems.find((p) => p.id === "nothing");
  const isApplied = (p: Problem) => Boolean(p.fix && p.fix.edits.every((e) => JSON.stringify(edits[editKey(e)]) === JSON.stringify(e)));
  const fixedBreaks = new Set(a.problems.filter((p) => p.id.startsWith("break-") && isApplied(p)).map((p) => p.id.slice(6)));

  return (
    <div>
      <section className="section" aria-labelledby="ov">
        <h3 className="section-title" id="ov">What this template is</h3>
        <div className="card">
          <dl className="facts">
            <dt>Format</dt>
            <dd>{a.family.label}</dd>
            <dt>Size</dt>
            <dd>
              {a.stats.chars.toLocaleString()} characters, {a.stats.lines.toLocaleString()} lines
              {a.stats.macros ? `, ${a.stats.macros} macro${a.stats.macros > 1 ? "s" : ""}` : ""}
            </dd>
            <dt>Settings</dt>
            <dd>{a.settings.length === 0 ? "none" : a.settings.length}</dd>
          </dl>
          {a.tokens.length > 0 && (
            <details style={{ marginTop: 8 }}>
              <summary>{a.tokens.length} special tokens</summary>
              <div className="chips" style={{ marginTop: 6 }}>
                {a.tokens.map((t) => (
                  <span key={t} className="chip">{t}</span>
                ))}
              </div>
            </details>
          )}
        </div>
      </section>

      {problems.length > 0 && (
        <section className="section" aria-labelledby="pr">
          <h3 className="section-title" id="pr">Found problems</h3>
          <div className="stack">
            {problems.map((p) => (
              <ProblemCard key={p.id} problem={p} edits={edits} setEdit={setEdit} ai={ai} templateKey={templateKey} analysis={a} />
            ))}
          </div>
        </section>
      )}

      {nothing && (
        <div className="note info" style={{ marginBottom: 16 }}>
          <b>{nothing.title}.</b> {nothing.detail}
        </div>
      )}

      {a.settings.length > 0 && (
        <section className="section" aria-labelledby="st">
          <h3 className="section-title" id="st">
            Settings
            <span className="faint" style={{ textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>change what happens when nothing is sent</span>
          </h3>
          {a.settings.map((s) => {
            const key = `default:${s.name}`;
            const edit = edits[key];
            return (
              <SettingRow
                key={s.name}
                setting={s}
                edit={edit?.kind === "default" ? edit : undefined}
                onChange={(value: EditValue | undefined) => setEdit(key, value === undefined ? null : { kind: "default", name: s.name, value })}
                source={a.source}
                family={family}
                ai={ai}
                templateKey={templateKey}
                breakFixed={fixedBreaks.has(s.name)}
              />
            );
          })}
        </section>
      )}

      {a.systemPrompt.length > 0 && (
        <section className="section" aria-labelledby="sp">
          <h3 className="section-title" id="sp">Built-in system prompt</h3>
          <div className={`card${a.systemPrompt.some((p) => edits[`literal:${p.start}`]) ? " changed" : ""}`}>
            <p className="setting-desc" style={{ marginTop: 0 }}>
              Used when a conversation has no system prompt of its own.
              {a.systemPrompt.length > 1 && ` It's built from ${a.systemPrompt.length} pieces with other text in between, such as today's date.`}
            </p>
            {a.systemPrompt.map((p, i) => {
              const key = `literal:${p.start}`;
              const e = edits[key];
              const value = e?.kind === "literal" ? e.value : p.value;
              return (
                <div key={key} style={{ marginTop: i ? 8 : 0 }}>
                  {a.systemPrompt.length > 1 && <div className="small muted">Piece {i + 1}</div>}
                  <textarea
                    className="field"
                    aria-label={`System prompt piece ${i + 1}`}
                    value={value}
                    onChange={(ev) =>
                      setEdit(key, ev.target.value === p.value ? null : { kind: "literal", start: p.start, end: p.end, value: ev.target.value })
                    }
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {a.constants.length > 0 && (
        <section className="section">
          <details>
            <summary>Advanced: {a.constants.length} values set inside the template</summary>
            <div style={{ marginTop: 8 }}>
              {a.constants.map((k) => (
                <ConstantRow key={k.name} constant={k} edit={edits[`constant:${k.name}`]} setEdit={setEdit} />
              ))}
            </div>
          </details>
        </section>
      )}
    </div>
  );
}

function ProblemCard(props: { problem: Problem; edits: Edits; setEdit: (k: string, e: Edit | null) => void; ai: AiHelpers; templateKey: string; analysis: Analysis }) {
  const { problem: p, edits, setEdit, ai, templateKey, analysis } = props;
  const fixKeys = p.fix?.edits.map(editKey) ?? [];
  const applied = fixKeys.length > 0 && fixKeys.every((k, i) => JSON.stringify(edits[k]) === JSON.stringify(p.fix!.edits[i]));
  const icon = p.severity === "error" ? "!" : p.severity === "warning" ? "!" : "i";
  const settingName = p.id.startsWith("break-") ? p.id.slice(6) : null;
  const snippet = settingName ? analysis.settings.find((s) => s.name === settingName)?.snippet ?? "" : "";

  return (
    <div className={`card problem ${p.severity}${applied ? " fixed" : ""}`}>
      <div className="icon" aria-hidden="true">{applied ? "✓" : icon}</div>
      <div>
        <h4>{p.title}</h4>
        <p>{p.detail}</p>
        {p.fix && (
          applied ? (
            <div className="row">
              <span className="badge good">Fix applied</span>
              <button className="linkish" onClick={() => fixKeys.forEach((k) => setEdit(k, null))}>Undo</button>
            </div>
          ) : (
            <button className="btn small primary" onClick={() => p.fix!.edits.forEach((e) => setEdit(editKey(e), e))}>
              Fix: {p.fix.label}
            </button>
          )
        )}
        {!p.fix && p.severity !== "info" && snippet && (
          <AiButton
            ai={ai}
            cacheKey={`${templateKey}:problem:${p.id}`}
            label="Ask AI how to fix it"
            run={() => ai.explainProblem(p.id, p.title, p.detail, snippet)}
            render={(v) => (
              <>
                <div><b>Cause:</b> {v.cause}</div>
                <div><b>Suggested fix:</b> {v.fix}</div>
                <div className="small muted">AI advice isn't applied automatically; the app only applies fixes it can test.</div>
              </>
            )}
          />
        )}
      </div>
    </div>
  );
}

function ConstantRow({ constant: k, edit, setEdit }: { constant: ConstantControl; edit: Edit | undefined; setEdit: (k: string, e: Edit | null) => void }) {
  const key = `constant:${k.name}`;
  const value = edit?.kind === "constant" ? edit.value : k.value;
  const set = (v: string | number) => setEdit(key, v === k.value ? null : { kind: "constant", name: k.name, value: v });
  return (
    <div className={`card${edit ? " changed" : ""}`}>
      <div className="setting-head">
        <span className="setting-name" style={{ fontSize: 12.5, color: "var(--text)" }}>{k.name}</span>
        {k.outsideOptions && <span className="badge bad">not in its own list</span>}
      </div>
      <div style={{ marginTop: 6 }}>
        {k.options.length > 1 ? (
          <select className="field" value={String(value)} onChange={(e) => set(e.target.value)} aria-label={k.name}>
            {!k.options.includes(String(k.value)) && <option value={String(k.value)}>{String(k.value)} (current, invalid)</option>}
            {k.options.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        ) : k.valueKind === "number" ? (
          <input className="field" type="number" value={String(value)} onChange={(e) => set(Number(e.target.value))} aria-label={k.name} />
        ) : String(k.value).length > 50 ? (
          <textarea className="field" value={String(value)} onChange={(e) => set(e.target.value)} aria-label={k.name} />
        ) : (
          <input className="field" value={String(value)} onChange={(e) => set(e.target.value)} aria-label={k.name} />
        )}
      </div>
    </div>
  );
}

export function editKey(e: Edit): string {
  return e.kind === "default" ? `default:${e.name}` : e.kind === "constant" ? `constant:${e.name}` : `literal:${e.start}`;
}
