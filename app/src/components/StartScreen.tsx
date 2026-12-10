import { useEffect, useRef, useState } from "react";
import { parseMetadataCache, parseModelRef, readOverrideTemplate, repoFromLmStudioPath, searchModels, type LmStudioModel, type ModelHit } from "@ect/core";
import { Icon } from "../icons";
import { isDesktop, readLmStudio } from "../platform";
import { hfGet } from "../store";

export interface LocalModel {
  model: LmStudioModel;
  repo: string | null;
  overrideJson: string | null;
  overrideTemplate: string | null;
}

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
  onOpenLocal: (m: LocalModel) => void;
  onPaste: (text: string) => void;
}) {
  const { recent, busy, error, onOpen, onOpenLocal, onPaste } = props;
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ModelHit[]>([]);
  const [active, setActive] = useState(-1);
  const [local, setLocal] = useState<LocalModel[] | null>(null);
  const [localErr, setLocalErr] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  useEffect(() => {
    const text = q.trim();
    if (text.length < 2 || parseModelRef(text)) {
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
  }, [q]);

  useEffect(() => {
    if (!isDesktop) return;
    readLmStudio()
      .then((raw) => {
        if (!raw.cacheJson) {
          setLocal([]);
          return;
        }
        const overrides = new Map(raw.overrides.map((o) => [o.relPath, o.json]));
        setLocal(
          parseMetadataCache(raw.cacheJson, raw.modelsFolder).map((model) => {
            const json = overrides.get(model.relPath) ?? null;
            let tpl: string | null = null;
            try {
              tpl = json ? readOverrideTemplate(json) : null;
            } catch {
              tpl = null;
            }
            return { model, repo: repoFromLmStudioPath(model.relPath), overrideJson: json, overrideTemplate: tpl };
          }),
        );
      })
      .catch((e) => setLocalErr(e instanceof Error ? e.message : String(e)));
  }, []);

  const submit = () => {
    if (active >= 0 && hits[active]) onOpen(hits[active].id);
    else if (parseModelRef(q)) onOpen(q);
    else if (hits[0]) onOpen(hits[0].id);
  };

  return (
    <div className="start">
      <div className="start-inner">
        <div className="hero">
          <div className="hero-text">
            <div className="eyebrow"><Icon name="sparkle" /> Chat templates, made simple</div>
            <h1>Make your model <span className="grad">behave the way you want.</span></h1>
          </div>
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
        </div>
        <p className="lead">
          Pick a model. You'll get simple switches and choices for everything its chat template controls, with each one
          explained, then a new template you can use in LM Studio or anywhere else.
        </p>

        <div className="search" role="combobox" aria-expanded={hits.length > 0} aria-haspopup="listbox">
          <Icon name="search" />
          <input
            ref={input}
            className="field"
            placeholder="Search for a model, or paste its Hugging Face link"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
              else if (e.key === "ArrowDown") setActive((a) => Math.min(hits.length - 1, a + 1));
              else if (e.key === "ArrowUp") setActive((a) => Math.max(-1, a - 1));
            }}
            aria-label="Model name or Hugging Face link"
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

        {isDesktop && (
          <>
            <div className="section-label"><Icon name="computer" /> In LM Studio on this computer</div>
            {localErr ? (
              <div className="hint">{localErr}</div>
            ) : local === null ? (
              <div className="hint">Looking…</div>
            ) : local.length === 0 ? (
              <div className="hint">No chat models found in LM Studio.</div>
            ) : (
              <div className="local-list">
                {local.map((m) => (
                  <button key={m.model.relPath} className="result" onClick={() => onOpenLocal(m)} disabled={busy !== null}>
                    <span className="rid">{m.repo ?? m.model.name}</span>
                    <span className="rmeta">{m.overrideTemplate ? "your template · " : ""}{m.model.relPath.split("/").pop()}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {recent.length > 0 && (
          <>
            <div className="section-label">Recent</div>
            <div className="chips">
              {recent.map((r) => (
                <button key={r} className="chip" onClick={() => onOpen(r)} disabled={busy !== null}>{r}</button>
              ))}
            </div>
          </>
        )}

        <div className="section-label">Popular to try</div>
        <div className="chips">
          {POPULAR.map((p) => (
            <button key={p.id} className="chip" onClick={() => onOpen(p.id)} title={p.id} disabled={busy !== null}>{p.label}</button>
          ))}
        </div>

        <div className="explain">
          <div>
            <span className="tile big" data-cat="instructions"><Icon name="download" /></span>
            <span className="num">01</span>
            <b>Always the original</b>
            <span>The template comes straight from the model's page on Hugging Face, pinned to the exact version.</span>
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
            <span>Every change is checked automatically. A backup of the original is kept{isDesktop ? " in the app's data folder" : ""}.</span>
          </div>
        </div>

        <div style={{ marginTop: 28 }}>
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
    </div>
  );
}
