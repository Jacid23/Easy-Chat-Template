import { useEffect, useRef, useState } from "react";
import { parseModelRef, searchModels, type ModelHit } from "@ect/core";
import { Icon } from "../icons";
import type { InstalledEntry, MachineState } from "../installed";
import { isDesktop } from "../platform";
import { hfGet, type SavedTemplate } from "../store";
import { SavedList } from "./SavedList";

const POPULAR = [
  { id: "Qwen/Qwen3-8B", label: "Qwen3 8B" },
  { id: "openai/gpt-oss-20b", label: "gpt-oss 20B" },
  { id: "google/gemma-4-31B-it", label: "Gemma 4 31B" },
  { id: "Qwen/Qwen3.6-35B-A3B", label: "Qwen3.6 35B-A3B" },
  { id: "dphn/Dolphin-Mistral-24B-Venice-Edition", label: "Dolphin Venice 24B" },
  { id: "DavidAU/Inkling-2-Mini-26B-Heretic-Uncensored-Turbo-Brilliance-v2.0-50X", label: "DavidAU Inkling 50X" },
];

const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));

export function StartScreen(props: {
  recent: string[];
  busy: string | null;
  error: string | null;
  onOpen: (input: string) => void;
  onOpenInstalled: (m: InstalledEntry) => void;
  onPaste: (text: string) => void;
  installed: InstalledEntry[];
  machines: MachineState[];
  onRefreshInstalled: () => void;
  onLinkMachines: () => void;
  saved: SavedTemplate[];
  missing: Set<string>;
  onOpenSaved: (s: SavedTemplate) => void;
  onRevealSaved: (s: SavedTemplate) => void;
  onRemoveSaved: (s: SavedTemplate) => void;
}) {
  const { recent, busy, error, onOpen, onOpenInstalled, onPaste, installed, machines } = props;
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ModelHit[]>([]);
  const [active, setActive] = useState(-1);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  /** On the desktop the search box searches your installed models; Hugging Face only when asked. */
  const [hfOn, setHfOn] = useState(!isDesktop);
  const input = useRef<HTMLInputElement>(null);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shownInstalled = words.length
    ? installed.filter((m) => {
        const hay = `${m.repo ?? ""} ${m.name} ${m.relPath} ${m.places.map((p) => p.label).join(" ")}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
    : installed;

  useEffect(() => input.current?.focus(), []);

  useEffect(() => {
    const text = q.trim();
    if (text.length < 2 || parseModelRef(text) || !hfOn) {
      setHits([]);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      searchModels(text, hfGet).then((h) => live && (setHits(h), setActive(-1))).catch(() => live && setHits([]));
    }, 280);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, hfOn]);

  const submit = () => {
    if (active >= 0 && hits[active]) onOpen(hits[active].id);
    else if (parseModelRef(q)) onOpen(q);
    else if (isDesktop && !hfOn && shownInstalled[0]) onOpenInstalled(shownInstalled[0]);
    else if (hits[0]) onOpen(hits[0].id);
  };
  const recentLabel = (r: string) => (r.split("/").length > 2 ? r.split("/")[1] : r);

  const machineChips = isDesktop && (
        <span className="machines">
          {machines.map((m) => (
            <span key={m.where} className={`machine ${m.status}`} title={m.error ?? (m.status === "ok" ? `${m.count} models` : "Reading…")}>
              {m.status === "loading" ? <span className="spinner" /> : <Icon name={m.status === "ok" ? "check" : "alert"} />}
              {m.label}
            </span>
          ))}
          <button className="btn subtle small" onClick={props.onRefreshInstalled} title="Read the model lists again"><Icon name="reset" /></button>
          <button className="btn subtle small" onClick={props.onLinkMachines}><Icon name="link" /> Link machines</button>
        </span>
  );

  const installedSection = isDesktop && (
    <>
      {machines.filter((m) => m.status === "error").map((m) => (
        <div key={m.where} className="hint">{m.label}: {m.error}</div>
      ))}
      {shownInstalled.length === 0 ? (
        <div className="hint">
          {machines.some((m) => m.status === "loading")
            ? "Looking…"
            : words.length
              ? `None of your models match "${q.trim()}".`
              : "No chat models found in LM Studio."}
        </div>
      ) : (
        <div className="local-list">
          {shownInstalled.map((m) => (
            <button key={m.relPath} className="result" onClick={() => onOpenInstalled(m)} disabled={busy !== null}>
              <span className="rid">{m.repo ?? m.name}</span>
              <span className="rmeta">
                {m.places.some((p) => p.overrideTemplate) ? "your template · " : ""}
                {m.places.map((p) => p.label).join(" + ")}
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );

  return (
    <div className="start home-screen">
      <div className="start-inner home">
        <div className="home-top">
          <div className="hero-text">
            <h1>Make your model <span className="grad">behave the way you want.</span></h1>
            <p className="lead">
              Pick a model. You'll get simple switches and choices for everything its chat template controls, with each one
              explained, then a new template you can use in LM Studio or anywhere else.
            </p>
          </div>
          <div className="hero-side">
            <div className="hero-art-wrap" aria-hidden="true">
            <svg className="hero-art" viewBox="0 0 200 200" aria-hidden="true">
              <rect x="46" y="46" width="128" height="128" rx="22" fill="#403d39" />
              <rect x="26" y="26" width="128" height="128" rx="22" fill="#eb5e28" />
              <path d="M54 70h56M54 92h40M54 114h50" stroke="#fffcf2" strokeWidth="11" strokeLinecap="round" />
              <circle cx="150" cy="148" r="30" fill="#252422" stroke="#fffcf2" strokeWidth="8" />
              <path d="M137 148l9 9 17-17" stroke="#fffcf2" strokeWidth="8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="178" cy="40" r="9" fill="#ccc5b9" />
              <circle cx="20" cy="178" r="6" fill="#ccc5b9" />
            </svg>
            </div>
            <div className="eyebrow"><Icon name="sparkle" /> Chat templates, made simple</div>
          </div>
        </div>

        <div className="home-grid">
          <section className="home-col side" aria-label="Recent and popular">
            <div className="col-head"><span className="section-label"><Icon name="reset" /> Recent</span></div>
            <div className="home-panel padded">
            {recent.length > 0 ? (
              <div className="chips">
                {recent.map((r) => (
                  <button key={r} className="chip" onClick={() => onOpen(r)} title={r} disabled={busy !== null}>{recentLabel(r)}</button>
                ))}
              </div>
            ) : (
              <div className="hint">Models you open show up here.</div>
            )}

            <div className="section-label">{isDesktop ? "Popular on Hugging Face" : "Popular to try"}</div>
            <div className="chips">
              {POPULAR.map((p) => (
                <button key={p.id} className="chip" onClick={() => onOpen(p.id)} title={p.id} disabled={busy !== null}>{p.label}</button>
              ))}
            </div>
            <div className="paste-row">
              {!pasting ? (
                <button className="link" onClick={() => setPasting(true)}>Model not on Hugging Face? Paste its template instead</button>
              ) : (
                <div>
                  <textarea
                    className="field"
                    style={{ fontFamily: "var(--mono)", fontSize: 12.5 }}
                    placeholder="Paste the chat template (or a tokenizer_config.json)"
                    value={pasted}
                    onChange={(e) => setPasted(e.target.value)}
                    aria-label="Chat template text"
                    spellCheck={false}
                  />
                  <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                    <button className="btn primary" disabled={!pasted.trim()} onClick={() => onPaste(pasted)}>Use this template</button>
                    <button className="btn subtle" onClick={() => setPasting(false)}>Cancel</button>
                  </div>
                </div>
              )}
            </div>
            </div>
          </section>

          <section className="home-col models" aria-label="Your models">
            <div className="col-head">
              <span className="section-label"><Icon name={isDesktop ? "server" : "search"} /> {isDesktop ? "In LM Studio" : "Find a model"}</span>
              {machineChips}
            </div>
            <div className="home-panel">
            <div className="search" role="combobox" aria-expanded={hits.length > 0} aria-haspopup="listbox">
              <Icon name="search" />
              <input
                ref={input}
                className="field"
                placeholder={isDesktop ? "Search your models in LM Studio" : "Search for a model, or paste its Hugging Face link"}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  if (isDesktop && !e.target.value.trim()) setHfOn(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submit();
                  else if (e.key === "ArrowDown") setActive((a) => Math.min(hits.length - 1, a + 1));
                  else if (e.key === "ArrowUp") setActive((a) => Math.max(-1, a - 1));
                }}
                aria-label={isDesktop ? "Search your models" : "Model name or Hugging Face link"}
                disabled={busy !== null}
              />
            </div>
            {parseModelRef(q) && !busy && (
              <div className="results">
                <button className="result active" onClick={submit}>
                  <Icon name="download" />
                  <span className="rid">Open {parseModelRef(q)!.repo}</span>
                  <span className="rmeta">from Hugging Face</span>
                </button>
              </div>
            )}
            {isDesktop && hfOn && hits.length > 0 && !busy && <div className="section-label"><Icon name="download" /> On Hugging Face</div>}
            {hits.length > 0 && !busy && (
              <div className="results" role="listbox">
                {hits.map((h, i) => (
                  <button key={h.id} role="option" aria-selected={i === active} className={`result${i === active ? " active" : ""}`} onClick={() => onOpen(h.id)}>
                    <span className="rid">{h.id}</span>
                    <span className="rmeta">{fmt(h.downloads)} downloads</span>
                  </button>
                ))}
              </div>
            )}
            {busy && (
              <div className="busy" role="status">
                <span className="spinner" /> {busy}
              </div>
            )}
            {error && <div className="error-banner" role="alert">{error}</div>}
            {installedSection}
            {isDesktop && q.trim().length >= 2 && !hfOn && !parseModelRef(q) && (
              <button className="link hf-more" onClick={() => setHfOn(true)}>
                <Icon name="search" /> Not downloaded yet? Search Hugging Face for “{q.trim()}”
              </button>
            )}
            </div>
          </section>

          <section className="home-col saved-col" aria-label="Your saved templates">
            <div className="col-head"><span className="section-label"><Icon name="file" /> Your saved templates</span></div>
            <div className="home-panel">
            {props.saved.length > 0 ? (
              <SavedList
                saved={props.saved}
                missing={props.missing}
                showModel
                onOpen={props.onOpenSaved}
                onReveal={isDesktop ? props.onRevealSaved : undefined}
                onRemove={props.onRemoveSaved}
              />
            ) : (
              <div className="hint saved-empty">Templates you save show up here. Click one to reopen it with all its changes.</div>
            )}
            </div>
          </section>
          <div className="explain home-explain">
            <div>
              <span className="tile big" data-cat="instructions"><Icon name="server" /></span>
              <span className="num">01</span>
              <b>Your models, as they are</b>
              <span>Starts from what LM Studio uses for each model now, on this computer and every machine you link.</span>
            </div>
            <div>
              <span className="tile big" data-cat="modes"><Icon name="info" /></span>
              <span className="num">02</span>
              <b>Explained in plain words</b>
              <span>Every setting says what it does and how changing it should change the model. Switch to Advanced for the real names.</span>
            </div>
            <div>
              <span className="tile big" data-cat="images"><Icon name="check" /></span>
              <span className="num">03</span>
              <b>Tested before you use it</b>
              <span>Every change is checked automatically, and what it replaces is backed up first.</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
