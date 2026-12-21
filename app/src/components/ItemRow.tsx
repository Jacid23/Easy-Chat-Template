import type React from "react";
import { useMemo, useState } from "react";
import { prettyOption, showValue, type EditValue, type Item, type Mode, type OptionDescription, type SettingDescription, type Voice } from "@ect/core";
import { Icon } from "../icons";
import { InfoTip } from "./InfoTip";

export interface RowProps {
  item: Item;
  mode: Mode;
  value: EditValue | undefined;
  /** Differs from what LM Studio has now (or from the original, for other sources). */
  changed: boolean;
  onChange: (value: EditValue | undefined) => void;
  /** Back to what LM Studio has now. */
  onReset: () => void;
  resetLabel: string;
  /** AI-written descriptions for this item, when it isn't one the app knows. */
  ai?: SettingDescription;
  aiPending: boolean;
  optionDescs: Record<string, OptionDescription>;
  breakFixed: boolean;
  index?: number;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function voices(item: Item, ai?: SettingDescription): { easy: Voice; advanced: Voice } {
  if (!ai) return { easy: item.easy, advanced: item.advanced };
  return {
    easy: { label: item.name ? ai.label : item.easy.label, what: ai.what, effect: ai.effect },
    advanced: { ...item.advanced, what: item.advanced.what ? `${ai.technical} ${item.advanced.what}` : ai.technical },
  };
}

export function ItemRow(p: RowProps) {
  const { item, mode, value, changed, onChange, onReset, resetLabel, ai, aiPending, optionDescs, breakFixed } = p;
  const v = voices(item, ai);
  const voice = mode === "easy" ? v.easy : v.advanced;
  const set = (x: EditValue | undefined) =>
    onChange(x === undefined || same(x, item.defaultValue) || (x === "" && item.defaultValue === undefined) ? undefined : x);
  const c = item.control;
  const inline = c.type === "toggle" || c.type === "segmented" || c.type === "number";

  const extra = {
    easy: [
      item.sentBy ? "Your chat app (like LM Studio) can switch this per chat. This sets what happens when it doesn't." : "",
      item.noEffect ? "It made no difference in the sample chats, so it may only matter with pictures, tools or long chats." : "",
    ].filter(Boolean).join(" "),
    advanced: [item.sentBy ? `Sent by: ${item.sentBy}. Editing changes the template default only.` : "", item.noEffect ? "No render difference across the sample scenarios." : ""]
      .filter(Boolean)
      .join(" "),
  };

  return (
    <div className={`row${changed ? " changed" : ""}`} style={{ "--i": p.index ?? 0 } as React.CSSProperties}>
      <div className="row-head">
        <div className="row-text">
          <div className={`row-title${mode === "advanced" && item.name ? " mono" : ""}`}>
            <span className="name">{voice.label}</span>
            <InfoTip mode={mode} easy={v.easy} advanced={v.advanced} extra={extra} pending={aiPending} />
          </div>
          {voice.what ? (
            <div className="row-desc">{voice.what}</div>
          ) : aiPending ? (
            <div className="row-desc pending">Writing a plain-English description…</div>
          ) : null}
        </div>
        <div className="row-control">
          {changed && (
            <>
              <span className="tag changed">Changed</span>
              <button className="reset" onClick={onReset} title={resetLabel} aria-label={resetLabel}>
                <Icon name="reset" />
              </button>
            </>
          )}
          {inline && <InlineControl item={item} mode={mode} value={value} set={set} />}
        </div>
      </div>
      {!inline && (
        <div className="row-body">
          <BodyControl item={item} mode={mode} value={value} set={set} optionDescs={optionDescs} />
        </div>
      )}
      <ModelDefault item={item} mode={mode} value={value} />
      {item.breaks.length > 0 && (
        <div className={`row-note ${breakFixed ? "good" : "bad"}`}>
          <Icon name={breakFixed ? "check" : "alert"} />
          <span>
            {breakFixed
              ? mode === "easy" ? "This used to make the model fail. Your fix handles it." : `Fixed: ${item.breaks[0].advanced}`
              : mode === "easy" ? item.breaks[0].easy : item.breaks[0].advanced}
          </span>
        </div>
      )}
    </div>
  );
}

/** The model's own value, for reference only: a note under the option, never something applied. */
function ModelDefault({ item, mode, value }: { item: Item; mode: Mode; value: EditValue | undefined }) {
  const d = item.defaultValue;
  const isText = item.control.type === "text";
  const label = mode === "easy" ? "Model default" : "Default";
  let shown: string;
  if (isText) {
    const t = d === undefined || d === null ? "" : String(d);
    if (same(value ?? "", t)) shown = mode === "easy" ? "the text above, unchanged" : "unchanged";
    else if (!t) shown = mode === "easy" ? "empty" : '""';
    else shown = `“${t.length > 160 ? `${t.slice(0, 160).trimEnd()}…` : t}”`;
  } else if (Array.isArray(d)) {
    shown = d.length ? d.map((x) => (mode === "easy" ? prettyOption(String(x)) : String(x))).join(", ") : mode === "easy" ? "none" : "[]";
  } else if (d === undefined) {
    shown = mode === "easy" ? "not set" : "undefined";
  } else {
    shown = mode === "easy" && typeof d === "string" ? prettyOption(d) : showValue(d, mode);
  }
  return (
    <div className="model-default">
      {label}: <span className="mdv">{shown}</span>
    </div>
  );
}

function InlineControl({ item, mode, value, set }: { item: Item; mode: Mode; value: EditValue | undefined; set: (v: EditValue | undefined) => void }) {
  const c = item.control;
  if (c.type === "toggle") {
    const on = value === true;
    return (
      <label className="switch">
        <span className="state">{mode === "easy" ? (on ? "On" : "Off") : String(on)}</span>
        <input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} aria-label={item.easy.label} />
        <span className="track" />
      </label>
    );
  }
  if (c.type === "segmented") {
    return (
      <div className="seg" role="group" aria-label={item.easy.label}>
        {c.options.map((o) => (
          <button key={o} aria-pressed={value === o} onClick={() => set(o)}>
            {mode === "easy" ? prettyOption(o) : o}
          </button>
        ))}
      </div>
    );
  }
  // number
  return (
    <input
      className="field num"
      type="number"
      aria-label={item.easy.label}
      value={value === undefined || value === null ? "" : String(value)}
      onChange={(e) => set(e.target.value === "" ? undefined : Number(e.target.value))}
    />
  );
}

function BodyControl(props: { item: Item; mode: Mode; value: EditValue | undefined; set: (v: EditValue | undefined) => void; optionDescs: Record<string, OptionDescription> }) {
  const { item, mode, value, set, optionDescs } = props;
  const c = item.control;
  switch (c.type) {
    case "slider": {
      const idx = Math.max(0, c.stops.indexOf(String(value)));
      const known = c.stops.includes(String(value));
      const pos = known ? idx : c.stops.indexOf(String(item.defaultValue)) >= 0 ? c.stops.indexOf(String(item.defaultValue)) : c.stops.length - 1;
      const fill = c.stops.length > 1 ? (pos / (c.stops.length - 1)) * 100 : 0;
      return (
        <div className="stops">
          <input
            type="range"
            min={0}
            max={c.stops.length - 1}
            step={1}
            value={pos}
            style={{ "--fill": `${fill}%` } as React.CSSProperties}
            onChange={(e) => set(c.stops[Number(e.target.value)])}
            aria-label={item.easy.label}
            aria-valuetext={String(value)}
          />
          <div className="stop-labels">
            {c.stops.map((s, i) => (
              <span
                key={s}
                className={known && s === value ? "on" : undefined}
                style={{ left: `calc(10px + (100% - 20px) * ${c.stops.length > 1 ? i / (c.stops.length - 1) : 0.5})` }}
                onClick={() => set(s)}
              >
                {mode === "easy" ? prettyOption(s) : s}
              </span>
            ))}
          </div>
          {!known && value !== undefined && (
            <div className="hint" style={{ marginTop: 6 }}>
              {mode === "easy" ? `Right now it's set to ${showValue(value, mode)}, which is between these levels.` : `Current value ${String(value)} is numeric; pick a level to replace it.`}
            </div>
          )}
        </div>
      );
    }
    case "range": {
      const n = typeof value === "number" ? value : Number(value ?? c.min);
      return (
        <div className="range-row">
          <input type="range" min={c.min} max={c.max} step={c.step} value={n} style={{ "--fill": `${c.max > c.min ? ((n - c.min) / (c.max - c.min)) * 100 : 0}%` } as React.CSSProperties} onChange={(e) => set(Number(e.target.value))} aria-label={item.easy.label} />
          <span className="value">{n}</span>
        </div>
      );
    }
    case "cards":
      return <OptionCards groups={c.groups} mode={mode} value={value} descs={optionDescs} onPick={set} label={item.easy.label} />;
    case "checklist": {
      const cur = Array.isArray(value) ? value : [];
      return (
        <div className="checks">
          {c.options.map((o) => (
            <label key={o} className="check">
              <input type="checkbox" checked={cur.includes(o)} onChange={() => set(cur.includes(o) ? cur.filter((x) => x !== o) : [...cur, o])} />
              {mode === "easy" ? prettyOption(o) : o}
            </label>
          ))}
        </div>
      );
    }
    case "text":
    default: {
      const text = value === undefined || value === null ? "" : String(value);
      const placeholder = item.placeholder?.[mode];
      return c.type === "text" && c.multiline ? (
        <textarea className="field" value={text} placeholder={placeholder} onChange={(e) => set(e.target.value)} aria-label={item.easy.label} spellCheck />
      ) : (
        <input className="field" value={text} placeholder={placeholder} onChange={(e) => set(e.target.value)} aria-label={item.easy.label} />
      );
    }
  }
}

const AI_GROUPS: Record<OptionDescription["category"], string> = {
  reasoning_style: "Thinking styles",
  persona: "Personalities",
  persona_mix: "Mixes",
  effort_level: "Effort levels",
  other: "Other modes",
};

function OptionCards(props: {
  groups: Array<{ title: string; options: string[] }>;
  mode: Mode;
  value: EditValue | undefined;
  descs: Record<string, OptionDescription>;
  onPick: (v: string) => void;
  label: string;
}) {
  const { mode, value, descs, onPick, label } = props;
  const [q, setQ] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const all = useMemo(() => props.groups.flatMap((g) => g.options), [props.groups]);

  // Once AI has described most options, group them by what they are.
  const groups = useMemo(() => {
    const described = all.filter((o) => descs[o]).length;
    if (described < all.length * 0.8 || all.length < 8) return props.groups;
    const by = new Map<string, string[]>();
    for (const o of all) {
      const t = descs[o] ? AI_GROUPS[descs[o].category] : "Other modes";
      by.set(t, [...(by.get(t) ?? []), o]);
    }
    const order = Object.values(AI_GROUPS);
    return [...by.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([title, options]) => ({ title, options }));
  }, [all, descs, props.groups]);

  const needle = q.trim().toLowerCase();
  const matches = (o: string) =>
    !needle || o.toLowerCase().includes(needle) || prettyOption(o).toLowerCase().includes(needle) ||
    (descs[o]?.label ?? "").toLowerCase().includes(needle) || (descs[o]?.summary ?? "").toLowerCase().includes(needle);
  const LIMIT = 12;

  return (
    <div>
      {all.length > LIMIT && (
        <div className="cards-toolbar">
          <input className="field" placeholder={`Search ${all.length} options`} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${label} options`} />
          {value !== undefined && (
            <span className="hint">
              Selected: <b>{mode === "easy" ? descs[String(value)]?.label ?? prettyOption(String(value)) : String(value)}</b>
            </span>
          )}
        </div>
      )}
      {value !== undefined && !all.includes(String(value)) && (
        <div className="row-note info" style={{ marginTop: 0, marginBottom: 10 }}>
          {mode === "easy"
            ? `Right now it's set to "${String(value)}", which isn't one of the choices below.`
            : `Current value "${String(value)}" is not in the option list.`}
        </div>
      )}
      {groups.map((g) => {
        const list = g.options.filter(matches);
        if (!list.length) return null;
        const open = expanded[g.title] || needle !== "" || list.length <= LIMIT;
        const shown = open ? list : list.slice(0, LIMIT);
        return (
          <div key={g.title || "all"}>
            {g.title && groups.length > 1 && <div className="card-group-title">{g.title} · {list.length}</div>}
            <div className="option-grid" role="group" aria-label={g.title || label}>
              {shown.map((o) => {
                const d = descs[o];
                return (
                  <button key={o} className="option" aria-pressed={value === o} onClick={() => onPick(o)}>
                    <span className={`oname${mode === "advanced" ? " mono" : ""}`}>{mode === "easy" ? d?.label ?? prettyOption(o) : o}</span>
                    {d?.summary && <span className="osum">{d.summary}</span>}
                  </button>
                );
              })}
            </div>
            {!open && (
              <div className="more-row">
                <button className="link" onClick={() => setExpanded({ ...expanded, [g.title]: true })}>Show all {list.length}</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
