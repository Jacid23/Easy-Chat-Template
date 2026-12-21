import { useCallback, useEffect, useMemo, useState } from "react";
import {
  clearOverrideTemplate, detectFamily, editKey, saveFileName, thinkingTag, fetchTemplate, HfError, makeEdit, parseModelRef, present, snippetFor, verdict, writeOverrideTemplate,
  type Analysis, type CategoryId, type Edit, type EditValue, type Family, type FetchedTemplate, type Item, type Mode,
} from "@ect/core";
import { DEFAULT_AI, type AiSettings } from "./ai-clients";
import { useDescriber } from "./describer";
import { analyzeAsync, editAsync, type EditResult } from "./engine-client";
import { Icon } from "./icons";
import { extractTemplate } from "./loader";
import { backupOriginal, copyText, getSecret, isDesktop, openBackupsFolder, saveTextFile, writeLmStudioOverride } from "./platform";
import { DEFAULT_SETTINGS, HF_TOKEN, hashText, hfGet, loadAppSettings, storeAppSettings, type AppSettings } from "./store";
import { ItemRow } from "./components/ItemRow";
import { SettingsDialog } from "./components/SettingsDialog";
import { StartScreen, type LocalModel } from "./components/StartScreen";
import { TemplatesView } from "./components/TemplatesView";

type Origin =
  | { kind: "hf"; repo: string; sha: string; file: FetchedTemplate["source"]; templateName?: string }
  | { kind: "local-file"; path: string }
  | { kind: "pasted" };

interface Doc {
  template: string;
  family: Family;
  origin: Origin;
  /** Display name, e.g. "Qwen/Qwen3-8B". */
  name: string;
  local?: LocalModel;
}

type Page = CategoryId | "templates";

const CATEGORY_ICON: Record<CategoryId, string> = {
  thinking: "thinking", modes: "modes", instructions: "instructions", tools: "tools", images: "images", history: "history", other: "other",
};

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

export function App() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [result, setResult] = useState<EditResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [page, setPage] = useState<Page>("thinking");
  const [dialog, setDialog] = useState<"settings" | null>(null);
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const mode = settings.mode;

  useEffect(() => {
    loadAppSettings().then(setSettings);
  }, []);
  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      void storeAppSettings(next);
      return next;
    });
  }, []);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 4000);
  }, []);

  // ---------------------------------------------------------------- opening a model

  const startDoc = useCallback(
    async (next: Doc) => {
      setDoc(next);
      setEdits({});
      setResult(null);
      setAnalysis(null);
      setLoadError(null);
      setBusy(null);
      // Back up the untouched original before anything can change.
      try {
        const where = await backupOriginal(`${next.name.replace("/", " ")} ${stamp()}`, next.template, {
          model: next.name,
          origin: next.origin,
          savedAt: new Date().toISOString(),
          app: "Easy Chat Template",
        });
        if (where) notify("Original backed up.");
      } catch (e) {
        notify(`Couldn't back up the original: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
    [notify],
  );

  const familyFor = (template: string, bos?: string | null, eos?: string | null): Family => {
    const f = detectFamily(template);
    return { ...f, bosToken: bos ?? f.bosToken, eosToken: eos ?? f.eosToken };
  };

  const openRepo = useCallback(
    async (input: string, local?: LocalModel) => {
      const ref = parseModelRef(input);
      if (!ref) {
        setLoadError("Type a model name and pick it from the list, or paste a link like huggingface.co/Qwen/Qwen3-8B.");
        return;
      }
      setLoadError(null);
      setBusy(`Getting the original template for ${ref.repo} from Hugging Face…`);
      try {
        const token = await getSecret(HF_TOKEN).catch(() => null);
        const t = await fetchTemplate(ref, hfGet, token);
        updateSettings({ recent: [t.repo, ...settings.recent.filter((r) => r !== t.repo)].slice(0, 8) });
        await startDoc({
          template: t.template,
          family: familyFor(t.template, t.bosToken, t.eosToken),
          origin: { kind: "hf", repo: t.repo, sha: t.sha, file: t.source, templateName: t.templateName },
          name: t.repo,
          local,
        });
        if (t.otherTemplates.length) notify(`This model also has: ${t.otherTemplates.join(", ")}. Showing the default one.`);
      } catch (e) {
        if (local?.model.embeddedTemplate && e instanceof HfError && e.code !== "gated") {
          await startDoc({
            template: local.model.embeddedTemplate,
            family: familyFor(local.model.embeddedTemplate, local.model.bosToken, local.model.eosToken),
            origin: { kind: "local-file", path: local.model.relPath },
            name: local.repo ?? local.model.name,
            local,
          });
          notify("Hugging Face wasn't reachable, so this uses the template inside the model file on this computer.");
          return;
        }
        setBusy(null);
        setLoadError(e instanceof Error ? e.message : String(e));
      }
    },
    [startDoc, notify, updateSettings, settings.recent],
  );

  const openLocal = (m: LocalModel) => {
    if (m.repo) void openRepo(m.repo, m);
    else if (m.model.embeddedTemplate) {
      void startDoc({
        template: m.model.embeddedTemplate,
        family: familyFor(m.model.embeddedTemplate, m.model.bosToken, m.model.eosToken),
        origin: { kind: "local-file", path: m.model.relPath },
        name: m.model.name,
        local: m,
      });
    } else setLoadError("That model file doesn't include a chat template.");
  };

  const openPasted = (text: string) => {
    const t = extractTemplate(text, "Pasted template").template;
    void startDoc({ template: t, family: familyFor(t), origin: { kind: "pasted" }, name: "Pasted template" });
  };

  // ---------------------------------------------------------------- analysis and edits

  useEffect(() => {
    if (!doc) return;
    let live = true;
    analyzeAsync(doc.template, doc.family)
      .then((a) => live && setAnalysis(a))
      .catch((e) => live && setLoadError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [doc]);

  const presentation = useMemo(() => (analysis && doc ? present(analysis, (n) => snippetFor(doc.template, n)) : null), [analysis, doc]);

  useEffect(() => {
    if (presentation) setPage(presentation.categories[0]?.info.id ?? "templates");
  }, [presentation]);

  const editList = useMemo(() => Object.values(edits), [edits]);
  useEffect(() => {
    if (!doc || !analysis) return;
    if (editList.length === 0) {
      setResult(null);
      setTesting(false);
      return;
    }
    let live = true;
    setTesting(true);
    const timer = window.setTimeout(() => {
      editAsync(doc.template, editList, analysis.family)
        .then((r) => live && setResult(r))
        .catch((e) => live && notify(e instanceof Error ? e.message : String(e)))
        .finally(() => live && setTesting(false));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [doc, analysis, editList, notify]);

  const setItem = useCallback((item: Item, value: EditValue | undefined) => {
    setEdits((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next[item.key];
      else next[item.key] = makeEdit(item.target, value);
      return next;
    });
  }, []);

  const valueOf = (item: Item): EditValue | undefined => {
    const e = edits[item.key];
    return e && "value" in e ? (e.value as EditValue) : item.defaultValue;
  };

  const fixApplied = (fixEdits: Edit[]) => fixEdits.every((e) => JSON.stringify(edits[editKey(e)]) === JSON.stringify(e));
  const applyFix = (fixEdits: Edit[], on: boolean) =>
    setEdits((prev) => {
      const next = { ...prev };
      for (const e of fixEdits) {
        const key = editKey(e);
        if (on) next[key] = e;
        else delete next[key];
      }
      return next;
    });

  const edited = result?.edited ?? doc?.template ?? "";
  const changeCount = editList.length;
  const compatNotice = presentation?.notices.find((n) => n.id === "compat");
  const unreadableOutput = Boolean(compatNotice?.fix && !fixApplied(compatNotice.fix.edits));
  const tested = testing ? null : verdict(result?.report ?? null, mode);
  // The new template must load in LM Studio: until the syntax fix is on, say so instead of "works".
  const v = tested && unreadableOutput
    ? { ok: false, text: mode === "easy" ? "LM Studio still can't read this. Use Fix it at the top." : "Output still fails to parse in @huggingface/jinja; apply the compat fix." }
    : tested;

  // ---------------------------------------------------------------- AI descriptions

  const templateKey = useMemo(() => (doc ? hashText(doc.template) : null), [doc]);
  const describer = useDescriber({ templateKey, presentation, source: doc?.template ?? "", family: analysis?.family ?? null, ai: settings.ai });

  // ---------------------------------------------------------------- output

  const shortName = (doc?.name.split("/").pop() ?? "chat_template").replace(/[^\w.() -]+/g, "_");
  const onSave = async () => {
    try {
      const think = presentation ? thinkingTag(presentation, valueOf) : null;
      const p = await saveTextFile(saveFileName(shortName, changeCount, think), edited);
      if (p) notify(`Saved ${p}`);
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    }
  };
  const onCopy = async (text = edited) => {
    await copyText(text);
    notify("Copied.");
  };
  const applyToLmStudio = async (restore: boolean) => {
    const local = doc?.local;
    if (!local) return;
    try {
      const json = restore ? clearOverrideTemplate(local.overrideJson ?? "{}") : writeOverrideTemplate(local.overrideJson, edited);
      const backup = await writeLmStudioOverride(local.model.relPath, json);
      const updated: LocalModel = { ...local, overrideJson: json, overrideTemplate: restore ? null : edited };
      setDoc((d) => (d ? { ...d, local: updated } : d));
      notify(
        (restore ? "LM Studio will use the model's own template again." : "Applied to LM Studio. Reload the model there to use it.") +
          (backup ? " LM Studio's previous settings file was backed up." : ""),
      );
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    }
  };

  // ---------------------------------------------------------------- render

  const originText = doc
    ? doc.origin.kind === "hf"
      ? `${mode === "easy" ? "From Hugging Face" : `${doc.origin.file}${doc.origin.templateName ? ` [${doc.origin.templateName}]` : ""}`} · version ${doc.origin.sha.slice(0, 7)}`
      : doc.origin.kind === "local-file"
        ? "From the model file on this computer"
        : "Pasted"
    : "";

  const currentCategory = presentation?.categories.find((c) => c.info.id === page);

  return (
    <div className="app" data-mode={mode} onClick={() => menu && setMenu(false)}>
      <header className="topbar">
        <div className="brand">
          <img src="./icon.svg" alt="" />
          Easy Chat Template
        </div>
        <div className="model-chip">
          {doc && (
            <>
              <b title={doc.name}>{doc.name}</b>
              <span className="meta">{originText}</span>
            </>
          )}
        </div>
        {doc && describer.progress && (
          <div className="ai-progress" role="status">
            <span className="spinner" /> Writing descriptions {describer.progress.done}/{describer.progress.total}
          </div>
        )}
        {doc && describer.askToStart && !describer.progress && (
          <button className="btn small" onClick={describer.start}>
            <Icon name="sparkle" /> Describe unusual settings with {describer.askToStart}
          </button>
        )}
        {doc && describer.needsSetup && (
          <button className="btn small subtle" onClick={() => setDialog("settings")} title="Some settings need AI to explain them in plain words">
            <Icon name="sparkle" /> Set up AI for descriptions
          </button>
        )}
        <div className="mode-switch" role="group" aria-label="Explanation style">
          {(["easy", "advanced"] as Mode[]).map((m) => (
            <button key={m} aria-pressed={mode === m} onClick={() => updateSettings({ mode: m })}>
              {m === "easy" ? "Easy" : "Advanced"}
            </button>
          ))}
        </div>
        <div className="menu-wrap">
          <button
            className="btn subtle icon-only"
            aria-label="Menu"
            aria-expanded={menu}
            onClick={(e) => {
              e.stopPropagation();
              setMenu(!menu);
            }}
          >
            <Icon name="menu" />
          </button>
          {menu && (
            <div className="menu" role="menu">
              {doc && (
                <button role="menuitem" onClick={() => { setDoc(null); setAnalysis(null); setBusy(null); }}>
                  <Icon name="back" /> Choose another model
                </button>
              )}
              <button role="menuitem" onClick={() => setDialog("settings")}>
                <Icon name="sparkle" /> Settings
              </button>
              {isDesktop && (
                <button role="menuitem" onClick={() => void openBackupsFolder()}>
                  <Icon name="folder" /> Open backups folder
                </button>
              )}
              {doc?.local?.overrideTemplate && isDesktop && (
                <button role="menuitem" onClick={() => void applyToLmStudio(true)}>
                  <Icon name="undo" /> Put LM Studio back to the original
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {!doc ? (
        <StartScreen recent={settings.recent} busy={busy} error={loadError} onOpen={(i) => void openRepo(i)} onOpenLocal={openLocal} onPaste={openPasted} />
      ) : !presentation ? (
        <div className="start">
          <div className="start-inner">
            {loadError ? (
              <div className="error-banner">{loadError}</div>
            ) : (
              <>
                <div className="busy" role="status"><span className="spinner" /> Reading the template and testing every setting…</div>
                <div className="skeleton" aria-hidden="true"><div /><div /><div /><div /></div>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="body">
          <nav className="sidebar" aria-label="Categories">
            {presentation.categories.map((c) => {
              const changed = c.items.some((i) => edits[i.key]);
              return (
                <button key={c.info.id} className="nav-item" aria-current={page === c.info.id ? "page" : undefined} onClick={() => setPage(c.info.id)}>
                  <span className="tile" data-cat={c.info.id}><Icon name={CATEGORY_ICON[c.info.id]} /></span>
                  <span className="label">{c.info[mode].title}</span>
                  {changed ? <span className="dot" title="Changed" /> : <span className="count">{c.items.length}</span>}
                </button>
              );
            })}
            {presentation.categories.length === 0 && <div className="nav-heading">No settings</div>}
            <div className="nav-sep" />
            <button className="nav-item" aria-current={page === "templates" ? "page" : undefined} onClick={() => setPage("templates")}>
              <span className="tile" data-cat="templates"><Icon name="code" /></span>
              <span className="label">{mode === "easy" ? "Templates" : "Template source"}</span>
            </button>
          </nav>

          <main className="main">
            <div className="page">
              {page === "templates" ? (
                <TemplatesView original={doc.template} edited={edited} changed={changeCount > 0} mode={mode} origin={originText} onCopy={(t) => void onCopy(t)} />
              ) : (
                <div className="page-inner" key={page}>
                  {presentation.notices.length > 0 && (
                    <div className="notices">
                      {presentation.notices.map((n) => {
                        const done = n.fix ? fixApplied(n.fix.edits) : false;
                        return (
                          <div key={n.id} className={`notice ${done ? "done" : n.severity}`} role={n.severity === "error" && !done ? "alert" : undefined}>
                            <span className="nicon"><Icon name={done ? "check" : n.severity === "info" ? "info" : "alert"} /></span>
                            <div className="ntext">
                              <div className="ntitle">{done ? (mode === "easy" ? "Fixed: " : "Fix applied: ") : ""}{n[mode].title}</div>
                              <div className="ndetail">{n[mode].detail}</div>
                            </div>
                            {n.fix && (done ? (
                              <button className="btn small subtle" onClick={() => applyFix(n.fix!.edits, false)}>Undo</button>
                            ) : (
                              <button className="btn small primary" onClick={() => applyFix(n.fix!.edits, true)}>
                                {mode === "easy" ? "Fix it" : n.fix.advanced}
                              </button>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {currentCategory && (
                    <>
                      <div className="page-head">
                        <span className="tile big" data-cat={currentCategory.info.id}><Icon name={CATEGORY_ICON[currentCategory.info.id]} /></span>
                        <div>
                          <div className="kicker">
                            {currentCategory.items.length} {mode === "easy" ? (currentCategory.items.length === 1 ? "setting" : "settings") : currentCategory.items.length === 1 ? "variable" : "variables"}
                          </div>
                          <h1>{currentCategory.info[mode].title}</h1>
                          <p className="blurb">{currentCategory.info[mode].blurb}</p>
                        </div>
                      </div>
                      <div className="rows">
                        {currentCategory.items.map((it, i) => (
                          <ItemRow
                            key={it.key}
                            index={i}
                            item={it}
                            mode={mode}
                            value={valueOf(it)}
                            changed={Boolean(edits[it.key])}
                            onChange={(val) => setItem(it, val)}
                            ai={describer.settings[it.key]}
                            aiPending={describer.pending.has(it.key)}
                            optionDescs={describer.options}
                            breakFixed={Boolean(presentation.notices.find((n) => n.id === `break-${it.name}` && n.fix && fixApplied(n.fix.edits)))}
                          />
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="actionbar">
              {testing ? (
                <div className="verdict idle"><span className="spinner" /> Testing…</div>
              ) : v ? (
                <div className={`verdict ${v.ok ? "ok" : "bad"}`} role="status">
                  <span className="vicon"><Icon name={v.ok ? "check" : "alert"} /></span> <span className="vt" title={v.text}>{v.text}</span>
                </div>
              ) : (
                <div className="verdict idle">{mode === "easy" ? "No changes yet." : "No edits."}</div>
              )}
              {changeCount > 0 && (
                <>
                  <span className="changes-pill">{changeCount} change{changeCount > 1 ? "s" : ""}</span>
                  <button className="btn subtle small" onClick={() => setEdits({})}><Icon name="undo" /> Undo all</button>
                </>
              )}
              <button className="btn" onClick={() => void onCopy()} disabled={changeCount === 0}><Icon name="copy" /> Copy</button>
              {doc.local && isDesktop && (
                <button className="btn" onClick={() => void applyToLmStudio(false)} disabled={changeCount === 0}>Apply to LM Studio</button>
              )}
              <button className="btn primary" onClick={() => void onSave()} disabled={changeCount === 0}><Icon name="save" /> Save new template</button>
            </div>
          </main>
        </div>
      )}

      {dialog === "settings" && (
        <SettingsDialog
          value={settings.ai ?? DEFAULT_AI}
          onClose={() => setDialog(null)}
          onSave={(ai: AiSettings) => {
            updateSettings({ ai });
            setDialog(null);
            notify("Settings saved.");
          }}
        />
      )}
      {toast && <div className="toast" role="status"><Icon name="check" />{toast}</div>}
      {describer.error && doc && <div className="toast" role="alert" style={{ bottom: 130 }}>{describer.error}</div>}
    </div>
  );
}
