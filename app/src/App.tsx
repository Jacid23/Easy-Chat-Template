import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  clearOverrideTemplate, describeOption, describeSetting, detectFamily, explainProblem, writeOverrideTemplate,
  type Analysis, type Edit, type Family, type TieredResult,
} from "@ect/core";
import { DEFAULT_AI, frontierClient, localClient, type AiSettings } from "./ai-clients";
import { hashText, type AiHelpers } from "./ai-helpers";
import { analyzeAsync, editAsync, type EditResult } from "./engine-client";
import { EXAMPLES } from "./examples";
import { extractTemplate } from "./loader";
import { copyText, isDesktop, loadSettings, openTextFile, saveSettings, saveTextFile, writeLmStudioOverride } from "./platform";
import { Changes } from "./components/Changes";
import { Controls } from "./components/Controls";
import { LmStudioPicker, type PickedModel } from "./components/LmStudioPicker";
import { Output } from "./components/Output";
import { Preview } from "./components/Preview";
import { SettingsDialog } from "./components/SettingsDialog";

interface Doc {
  template: string;
  origin: string;
  /** Set when the template came from an LM Studio model. */
  model?: PickedModel;
}

type Tab = "preview" | "changes" | "output";

export function App() {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [result, setResult] = useState<EditResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [tab, setTab] = useState<Tab>("preview");
  const [dialog, setDialog] = useState<"lmstudio" | "settings" | null>(null);
  const [aiSettings, setAiSettings] = useState<AiSettings>(DEFAULT_AI);
  const [toast, setToast] = useState<string | null>(null);
  const aiCache = useRef(new Map<string, TieredResult<unknown>>());

  useEffect(() => {
    loadSettings<AiSettings>(DEFAULT_AI).then(setAiSettings);
  }, []);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 3500);
  }, []);

  // ---------------------------------------------------------------- loading

  const family: Family | undefined = useMemo(() => {
    if (!doc) return undefined;
    const base = detectFamily(doc.template);
    const m = doc.model?.model;
    return m ? { ...base, bosToken: m.bosToken ?? base.bosToken, eosToken: m.eosToken ?? base.eosToken } : base;
  }, [doc]);

  const open = useCallback((next: Doc) => {
    setDoc(next);
    setEdits({});
    setResult(null);
    setAnalysis(null);
    setLoadError(null);
    setTab("preview");
  }, []);

  useEffect(() => {
    if (!doc) return;
    let live = true;
    setAnalyzing(true);
    analyzeAsync(doc.template, family)
      .then((a) => live && setAnalysis(a))
      .catch((e) => live && setLoadError(e instanceof Error ? e.message : String(e)))
      .finally(() => live && setAnalyzing(false));
    return () => {
      live = false;
    };
  }, [doc, family]);

  const loadText = useCallback(
    (text: string, origin: string) => {
      if (!text.trim()) return;
      open(extractTemplate(text, origin));
    },
    [open],
  );

  const onOpenFile = async () => {
    try {
      const f = await openTextFile();
      if (f) loadText(f.text, f.name);
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    }
  };

  const onPickModel = (p: PickedModel) => {
    setDialog(null);
    const tpl = p.overrideTemplate ?? p.model.embeddedTemplate;
    if (!tpl) {
      notify("That model file doesn't include a chat template.");
      return;
    }
    open({
      template: tpl,
      origin: p.overrideTemplate ? `${p.model.name} — your template in LM Studio` : `${p.model.name} — built-in template`,
      model: p,
    });
  };

  // Drop a file anywhere in the window.
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = async (e: DragEvent) => {
      e.preventDefault();
      const f = e.dataTransfer?.files?.[0];
      if (f) loadText(await f.text(), f.name);
      else {
        const t = e.dataTransfer?.getData("text/plain");
        if (t) loadText(t, "Dropped text");
      }
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [loadText]);

  // ---------------------------------------------------------------- edits → new template, tested

  const editList = useMemo(() => Object.values(edits), [edits]);
  useEffect(() => {
    if (!doc || !analysis) return;
    if (editList.length === 0) {
      setResult(null);
      return;
    }
    let live = true;
    setTesting(true);
    const timer = window.setTimeout(() => {
      editAsync(doc.template, editList, analysis.family)
        .then((r) => live && setResult(r))
        .catch((e) => live && notify(e instanceof Error ? e.message : String(e)))
        .finally(() => live && setTesting(false));
    }, 200);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [doc, analysis, editList, notify]);

  const setEdit = useCallback((key: string, edit: Edit | null) => {
    setEdits((prev) => {
      const next = { ...prev };
      if (edit) next[key] = edit;
      else delete next[key];
      return next;
    });
  }, []);

  const edited = result?.edited ?? doc?.template ?? "";
  const notFound = result?.applied.filter((a) => a.method === "not-found") ?? [];

  // ---------------------------------------------------------------- AI

  const templateKey = useMemo(() => (doc ? hashText(doc.template) : ""), [doc]);
  const aiAvailable = Boolean(
    (aiSettings.local.enabled && aiSettings.local.model) || (aiSettings.frontier.provider !== "none" && aiSettings.frontier.model),
  );

  const ai: AiHelpers = useMemo(() => {
    const cache = aiCache.current;
    const run = async <T,>(key: string, fn: (l: ReturnType<typeof localClient>, f: Awaited<ReturnType<typeof frontierClient>>) => Promise<TieredResult<T>>) => {
      const l = localClient(aiSettings);
      const f = await frontierClient(aiSettings);
      if (!l && !f) throw new Error("No AI is set up yet, or the frontier API key is missing. Open AI settings.");
      const r = await fn(l, f);
      cache.set(key, r);
      return r;
    };
    return {
      available: aiAvailable,
      openSettings: () => setDialog("settings"),
      cached: <T,>(key: string) => cache.get(key) as TieredResult<T> | undefined,
      describeSetting: (name, snippet) => run(`${templateKey}:setting:${name}`, (l, f) => describeSetting({ name, snippet }, l, f)),
      describeOption: (setting, option, injected) =>
        run(`${templateKey}:option:${setting}:${option}`, (l, f) => describeOption({ setting, option, injected }, l, f)),
      explainProblem: (id, title, detail, snippet) => run(`${templateKey}:problem:${id}`, (l, f) => explainProblem({ title, detail, snippet }, l, f)),
    };
  }, [aiSettings, aiAvailable, templateKey]);

  // ---------------------------------------------------------------- output actions

  const baseName = (doc?.model?.model.relPath.split("/").pop()?.replace(/\.gguf$/i, "") ?? "chat_template").replace(/[^\w.-]+/g, "_");

  const onCopy = async () => {
    await copyText(edited);
    notify("Template copied.");
  };
  const onSave = async () => {
    try {
      const p = await saveTextFile(`${baseName}.jinja`, edited);
      if (p) notify(`Saved ${p}`);
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    }
  };

  const applyToLmStudio = async (restore: boolean) => {
    const p = doc?.model;
    if (!p) return;
    try {
      const json = restore ? clearOverrideTemplate(p.overrideJson ?? "{}") : writeOverrideTemplate(p.overrideJson, edited);
      const backup = await writeLmStudioOverride(p.model.relPath, json);
      const updated: PickedModel = { ...p, overrideJson: json, overrideTemplate: restore ? null : edited };
      setDoc((d) => (d ? { ...d, model: updated } : d));
      notify(
        (restore ? "LM Studio will use the model's own template again." : "Saved to LM Studio. Reload the model there to use it.") +
          (backup ? " The old settings file was backed up." : ""),
      );
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    }
  };

  // ---------------------------------------------------------------- render

  const changeCount = editList.length;
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="./icon.svg" alt="" />
          Easy Chat Template
        </div>
        <div className="source-name" title={doc?.origin}>
          {doc && (
            <>
              <b>{doc.origin}</b>
              {analyzing && <span> · reading…</span>}
            </>
          )}
        </div>
        <div className="toolbar">
          {doc && <button className="btn ghost" onClick={() => setDoc(null)}>Start over</button>}
          <button className="btn" onClick={onOpenFile}>Open file…</button>
          {isDesktop && <button className="btn" onClick={() => setDialog("lmstudio")}>LM Studio models</button>}
          <button className="btn" onClick={() => setDialog("settings")} aria-label="AI settings">
            AI{aiAvailable ? " ✓" : ""}
          </button>
        </div>
      </header>

      {!doc ? (
        <StartScreen onText={loadText} onOpenFile={onOpenFile} onLmStudio={() => setDialog("lmstudio")} />
      ) : loadError ? (
        <div className="empty"><div className="error-box">Couldn't read this template: {loadError}</div></div>
      ) : !analysis ? (
        <div className="empty"><p className="muted">Reading the template and testing every setting…</p></div>
      ) : (
        <main className="main">
          <aside className="controls" aria-label="Template settings">
            {doc.model && doc.model.overrideTemplate && doc.model.model.embeddedTemplate && doc.template !== doc.model.model.embeddedTemplate && (
              <div className="note info" style={{ marginTop: 0, marginBottom: 12 }}>
                This is the template you set in LM Studio.{" "}
                <button className="linkish" onClick={() => open({ template: doc.model!.model.embeddedTemplate!, origin: `${doc.model!.model.name} — built-in template`, model: doc.model })}>
                  Load the model's built-in one instead
                </button>
              </div>
            )}
            <Controls analysis={analysis} family={analysis.family} edits={edits} setEdit={setEdit} ai={ai} templateKey={templateKey} />
          </aside>
          <section className="workspace">
            <div className="tabs" role="tablist">
              <button className="tab" role="tab" aria-selected={tab === "preview"} onClick={() => setTab("preview")}>Preview</button>
              <button className="tab" role="tab" aria-selected={tab === "changes"} onClick={() => setTab("changes")}>
                Changes
                {changeCount > 0 && (
                  <span className={`badge ${testing ? "" : result?.report?.ok === false ? "bad" : "good"}`}>
                    {testing ? "testing" : changeCount}
                  </span>
                )}
              </button>
              <button className="tab" role="tab" aria-selected={tab === "output"} onClick={() => setTab("output")}>New template</button>
              <span className="spacer" />
              {changeCount > 0 && (
                <button className="btn small ghost" style={{ alignSelf: "center" }} onClick={() => setEdits({})}>Undo all changes</button>
              )}
            </div>
            <div className="tabpanel" role="tabpanel">
              {notFound.length > 0 && (
                <div className="note bad" style={{ marginTop: 0, marginBottom: 10 }}>
                  {notFound.length} change{notFound.length > 1 ? "s" : ""} couldn't be placed in the template and {notFound.length > 1 ? "were" : "was"} skipped.
                </div>
              )}
              {tab === "preview" && (
                <Preview analysis={analysis} original={doc.template} edited={edited} family={analysis.family} hasEdits={changeCount > 0} />
              )}
              {tab === "changes" && <Changes original={doc.template} edited={edited} report={result?.report ?? null} />}
              {tab === "output" && (
                <Output
                  text={edited}
                  report={result?.report ?? null}
                  onCopy={onCopy}
                  onSave={onSave}
                  onApply={doc.model && isDesktop ? () => applyToLmStudio(false) : null}
                  onRestore={doc.model?.overrideTemplate && isDesktop ? () => applyToLmStudio(true) : null}
                  applyHint={
                    doc.model
                      ? "Apply writes this template into the model's settings in LM Studio (other settings are kept, and the old file is backed up)."
                      : null
                  }
                />
              )}
            </div>
          </section>
        </main>
      )}

      {dialog === "lmstudio" && <LmStudioPicker onPick={onPickModel} onClose={() => setDialog(null)} />}
      {dialog === "settings" && (
        <SettingsDialog
          value={aiSettings}
          onClose={() => setDialog(null)}
          onSave={async (v) => {
            setAiSettings(v);
            await saveSettings(v);
            setDialog(null);
            notify("AI settings saved.");
          }}
        />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function StartScreen({ onText, onOpenFile, onLmStudio }: { onText: (t: string, origin: string) => void; onOpenFile: () => void; onLmStudio: () => void }) {
  const [text, setText] = useState("");
  const [over, setOver] = useState(false);
  return (
    <div style={{ overflow: "auto", flex: 1 }}>
      <div className="empty">
        <h1>Make a chat template say what you want.</h1>
        <p className="lead">
          Paste a model's chat template, open a file, or pick a model from LM Studio. You'll get real switches and menus for
          everything it can do, a preview of exactly what the model sees, and a fixed copy to paste back.
        </p>
        <div
          className={`dropzone${over ? " over" : ""}`}
          onDragEnter={() => setOver(true)}
          onDragLeave={() => setOver(false)}
          onDrop={() => setOver(false)}
        >
          <textarea
            className="field"
            placeholder="Paste a chat template here (Jinja), or a tokenizer_config.json — or drop a file anywhere on this window."
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const t = e.clipboardData.getData("text/plain");
              if (t && !text) {
                e.preventDefault();
                onText(t, "Pasted template");
              }
            }}
            aria-label="Chat template text"
            spellCheck={false}
          />
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn primary" disabled={!text.trim()} onClick={() => onText(text, "Pasted template")}>Read template</button>
            <button className="btn" onClick={onOpenFile}>Open file…</button>
            {isDesktop && <button className="btn" onClick={onLmStudio}>Pick an LM Studio model…</button>}
          </div>
        </div>

        <h3 className="section-title" style={{ marginTop: 26 }}>Or try one of these</h3>
        <div className="examples">
          {EXAMPLES.map((ex) => (
            <button key={ex.id} className="example" onClick={async () => onText(await ex.load(), `Example: ${ex.label}`)}>
              <b>{ex.label}</b>
              <span>{ex.note}</span>
            </button>
          ))}
        </div>

        <div className="explain">
          <h3>What's a chat template?</h3>
          <p style={{ margin: 0 }}>
            Every local model ships with a small program that turns your conversation into the exact text the model reads: where
            the system prompt goes, whether it “thinks” first, how tools are described. Apps like LM Studio run it for you, but
            they show only a few of its settings. This app reads the whole thing and gives you all of them.
          </p>
          <h3>Is it safe to change?</h3>
          <p style={{ margin: 0 }}>
            Every change is tested before you copy it: the app renders sample conversations with the old and new template and
            shows you exactly what differs. It never touches the model file itself.
          </p>
        </div>
      </div>
    </div>
  );
}
