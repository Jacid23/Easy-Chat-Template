import { useMemo, useState } from "react";
import { optionInjection, type Edit, type EditValue, type Family, type Setting } from "@ect/core";
import type { AiHelpers } from "../ai-helpers";
import { AiButton } from "./AiButton";

export function formatValue(v: EditValue | undefined): string {
  if (v === undefined) return "not set";
  if (v === null) return "none";
  if (typeof v === "boolean") return v ? "On" : "Off";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "none";
  if (typeof v === "string") return v.length > 60 ? `“${v.slice(0, 60)}…”` : `“${v}”`;
  return String(v);
}

interface Props {
  setting: Setting;
  edit: Extract<Edit, { kind: "default" }> | undefined;
  onChange: (value: EditValue | undefined) => void;
  source: string;
  family: Family;
  ai: AiHelpers;
  templateKey: string;
  /** The crash this setting causes is fixed by a change the user applied. */
  breakFixed?: boolean;
}

export function SettingRow({ setting: s, edit, onChange, source, family, ai, templateKey, breakFixed }: Props) {
  const changed = edit !== undefined;
  const sentByLmStudio = s.sentBy?.includes("LM Studio");

  return (
    <div className={`card${changed ? " changed" : ""}`}>
      <div className="setting-head">
        <h4>{s.label}</h4>
        <span className="setting-name">{s.name}</span>
        <span className="spacer" />
        {sentByLmStudio && <span className="badge accent" title={s.sentBy}>LM Studio can send this</span>}
        {changed && <span className="badge edit">New default</span>}
      </div>
      {s.description ? (
        <p className="setting-desc">{s.description}</p>
      ) : (
        <div style={{ margin: "6px 0 8px" }}>
          <AiButton
            ai={ai}
            cacheKey={`${templateKey}:setting:${s.name}`}
            label="Explain this setting"
            run={() => ai.describeSetting(s.name, s.snippet)}
            render={(v) => (
              <>
                <b>{v.label}.</b> {v.description}
              </>
            )}
          />
        </div>
      )}
      <div className="default-line">
        When the app doesn't send it: <b>{formatValue(s.defaultValue)}</b>
        {changed && <> → now <b>{formatValue(edit.value)}</b></>}
      </div>
      <Control setting={s} value={edit?.value} onChange={onChange} />
      {s.kind === "select" && s.options.length >= 2 && (
        <OptionExplorer setting={s} chosen={(edit?.value as string | undefined) ?? (s.defaultValue as string | undefined)} source={source} family={family} ai={ai} templateKey={templateKey} />
      )}
      {!s.hasEffect && (
        <div className="note info">No change showed up in the sample conversations. It may only matter for images, tools or long histories.</div>
      )}
      {s.breaks.length > 0 && (
        <div className={`note ${breakFixed ? "info" : "bad"}`}>
          {breakFixed ? "Used to crash" : "Crashes"} the template when set to {[...new Set(s.breaks.map((b) => formatValue(b.value)))].join(", ")}
          {breakFixed ? ". Your fix handles it." : "."}
        </div>
      )}
    </div>
  );
}

function Control({ setting: s, value, onChange }: { setting: Setting; value: EditValue | undefined; onChange: (v: EditValue | undefined) => void }) {
  const keepLabel = `Keep (${formatValue(s.defaultValue)})`;
  switch (s.kind) {
    case "boolean":
      return (
        <div className="segmented" role="group" aria-label={`${s.label} default`}>
          <button aria-pressed={value === undefined} onClick={() => onChange(undefined)}>{keepLabel}</button>
          <button aria-pressed={value === true} onClick={() => onChange(true)}>On</button>
          <button aria-pressed={value === false} onClick={() => onChange(false)}>Off</button>
        </div>
      );
    case "select":
      return (
        <select
          className="field"
          aria-label={`${s.label} default`}
          value={value === undefined ? "" : String(value)}
          onChange={(e) => onChange(e.target.value === "" ? undefined : e.target.value)}
        >
          <option value="">{keepLabel}</option>
          {s.options.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      );
    case "number":
      return (
        <div className="row">
          <input
            className="field"
            type="number"
            style={{ width: 140 }}
            aria-label={`${s.label} default`}
            value={value === undefined ? "" : String(value)}
            placeholder={s.defaultValue === undefined ? "" : String(s.defaultValue)}
            onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
          />
          {value !== undefined && <button className="btn small ghost" onClick={() => onChange(undefined)}>Keep original</button>}
        </div>
      );
    case "text":
      return <TextControl setting={s} value={value as string | undefined} onChange={onChange} />;
    case "list":
      return <ListControl setting={s} value={value} onChange={onChange} />;
  }
}

function TextControl({ setting: s, value, onChange }: { setting: Setting; value: string | undefined; onChange: (v: EditValue | undefined) => void }) {
  const original = typeof s.defaultValue === "string" ? s.defaultValue : "";
  return (
    <div>
      <textarea
        className="field"
        aria-label={`${s.label} default`}
        value={value ?? original}
        onChange={(e) => onChange(e.target.value === original ? undefined : e.target.value)}
      />
      {value !== undefined && <button className="btn small ghost" onClick={() => onChange(undefined)}>Keep original</button>}
    </div>
  );
}

function ListControl({ setting: s, value, onChange }: { setting: Setting; value: EditValue | undefined; onChange: (v: EditValue | undefined) => void }) {
  const current: string[] = Array.isArray(value) ? value : Array.isArray(s.defaultValue) ? s.defaultValue : [];
  const toggle = (o: string) => onChange(current.includes(o) ? current.filter((x) => x !== o) : [...current, o]);
  return (
    <div className="row wrap">
      {s.options.map((o) => (
        <label key={o} className="row small">
          <input type="checkbox" checked={current.includes(o)} onChange={() => toggle(o)} /> {o}
        </label>
      ))}
      {value !== undefined && <button className="btn small ghost" onClick={() => onChange(undefined)}>Keep original</button>}
    </div>
  );
}

/** Shows what a menu value actually adds to the prompt, and lets AI summarize it. */
function OptionExplorer({ setting: s, chosen, source, family, ai, templateKey }: { setting: Setting; chosen: string | undefined; source: string; family: Family; ai: AiHelpers; templateKey: string }) {
  const [open, setOpen] = useState(false);
  const baseline = s.options.includes("off") ? "off" : s.options.includes("none") ? "none" : null;
  const option = chosen ?? s.options[0];
  const injected = useMemo(
    () => (open && option ? optionInjection(source, family, s.name, option, option === baseline ? null : baseline) : ""),
    [open, option, source, family, s.name, baseline],
  );
  if (s.options.length < 3) return null;
  return (
    <details style={{ marginTop: 8 }} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>What does “{option}” add to the prompt? ({s.options.length} values)</summary>
      {open && (
        <>
          {injected ? (
            <>
              <div className="mode-text mono">{injected}</div>
              <div style={{ marginTop: 6 }}>
                <AiButton
                  ai={ai}
                  cacheKey={`${templateKey}:option:${s.name}:${option}`}
                  label="Summarize this value"
                  run={() => ai.describeOption(s.name, option, injected)}
                  render={(v) => (
                    <>
                      <b>{v.label}</b> <span className="badge">{v.category.replace("_", " ")}</span>
                      <div>{v.summary}</div>
                    </>
                  )}
                />
              </div>
            </>
          ) : (
            <p className="small muted">It adds no text of its own{baseline ? ` compared to “${baseline}”` : ""}.</p>
          )}
        </>
      )}
    </details>
  );
}
