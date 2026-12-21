import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  detectFamily, editKey, saveFileName, thinkingTag, fetchTemplate, HfError, makeEdit, parseModelRef, present, snippetFor, verdict,
  type Analysis, type CategoryId, type Edit, type EditValue, type Family, type FetchedTemplate, type Item, type Mode,
} from "@ect/core";
import { DEFAULT_AI, type AiSettings } from "./ai-clients";
import { useDescriber } from "./describer";
import { analyzeAsync, editAsync, type EditResult } from "./engine-client";
import { Icon } from "./icons";
import { extractTemplate } from "./loader";
import { placesFor, useInstalled, type InstalledEntry, type Place } from "./installed";
import { backupOriginal, copyText, filesExist, getSecret, isDesktop, openBackupsFolder, revealFile, saveTextFile } from "./platform";
import { DEFAULT_SETTINGS, HF_TOKEN, hashText, hfGet, loadAppSettings, storeAppSettings, type AppSettings, type SavedTemplate } from "./store";
import { ApplyDialog } from "./components/ApplyDialog";
import { ItemRow } from "./components/ItemRow";
import { Modal } from "./components/Modal";
import { SavedList } from "./components/SavedList";
import { SettingsDialog } from "./components/SettingsDialog";
import { StartScreen } from "./components/StartScreen";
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
  /** The LM Studio model file it was opened from, if any. */
  relPath?: string;
  /** The saved template it was reopened from, if any. */
  savedId?: string;
}

/** A stable text form of the edits, to tell whether anything changed since the last save. */
const editsKey = (edits: Record<string, Edit>) => JSON.stringify(Object.keys(edits).sort().map((k) => [k, edits[k]]));
const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, "");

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
  const [dialog, setDialog] = useState<"settings" | "machines" | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [cleanKey, setCleanKey] = useState("");
  const [applying, setApplying] = useState<"apply" | "restore" | null>(null);
  const [confirmLeave, setConfirmLeave] = useState<(() => void) | null>(null);
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const mode = settings.mode;

  useEffect(() => {
    loadAppSettings().then((s) => {
      setSettings(s);
      setLoaded(true);
    });
  }, []);
  const installed = useInstalled(settings.servers, loaded);

  // Saved files that were moved or deleted since.
  useEffect(() => {
    let live = true;
    filesExist(settings.saved.map((x) => x.path))
      .then((ok) => live && setMissing(new Set(settings.saved.filter((_, i) => !ok[i]).map((x) => x.id))))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [settings.saved]);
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
      setCleanKey("");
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
    async (input: string, entry?: InstalledEntry) => {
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
          relPath: entry?.relPath,
        });
        if (t.otherTemplates.length) notify(`This model also has: ${t.otherTemplates.join(", ")}. Showing the default one.`);
      } catch (e) {
        const m = entry?.places[0]?.model;
        if (entry && m?.embeddedTemplate && e instanceof HfError && e.code !== "gated") {
          await startDoc({
            template: m.embeddedTemplate,
            family: familyFor(m.embeddedTemplate, m.bosToken, m.eosToken),
            origin: { kind: "local-file", path: m.relPath },
            name: entry.repo ?? m.name,
            relPath: entry.relPath,
          });
          notify(
            e.code === "not-found"
              ? "This model isn't on Hugging Face under that name, so this uses the template inside the model file."
              : "Hugging Face wasn't reachable, so this uses the template inside the model file.",
          );
          return;
        }
        setBusy(null);
        setLoadError(e instanceof Error ? e.message : String(e));
      }
    },
    [startDoc, notify, updateSettings, settings.recent],
  );

  const openInstalled = (entry: InstalledEntry) => {
    const m = entry.places[0].model;
    if (entry.repo) void openRepo(entry.repo, entry);
    else if (m.embeddedTemplate) {
      void startDoc({
        template: m.embeddedTemplate,
        family: familyFor(m.embeddedTemplate, m.bosToken, m.eosToken),
        origin: { kind: "local-file", path: m.relPath },
        name: m.name,
        relPath: entry.relPath,
      });
    } else setLoadError("That model file doesn't include a chat template.");
  };

  const openPasted = (text: string) => {
    const t = extractTemplate(text, "Pasted template").template;
    void startDoc({ template: t, family: familyFor(t), origin: { kind: "pasted" }, name: "Pasted template" });
  };

  /** Run `go`, but ask first when there are changes that haven't been saved. */
  const leaveThen = (go: () => void) => {
    if (dirtyRef.current) setConfirmLeave(() => go);
    else go();
  };
  const goHome = () =>
    leaveThen(() => {
      setDoc(null);
      setAnalysis(null);
      setBusy(null);
      setLoadError(null);
    });

  const openSaved = (rec: SavedTemplate) =>
    leaveThen(() => {
      const template = settings.originals[rec.originalHash];
      if (!template) {
        notify("The original this was made from wasn't kept, so it can't be reopened with its changes.");
        return;
      }
      void startDoc({
        template,
        family: familyFor(template, rec.bosToken, rec.eosToken),
        origin: rec.origin as Origin,
        name: rec.model,
        relPath: rec.relPath,
        savedId: rec.id,
      }).then(() => {
        const restored = Object.fromEntries(rec.edits.map((e) => [editKey(e), e]));
        setEdits(restored);
        setCleanKey(editsKey(restored));
      });
    });

  const removeSaved = (rec: SavedTemplate) => {
    const saved = settings.saved.filter((x) => x.id !== rec.id);
    const used = new Set(saved.map((x) => x.originalHash));
    updateSettings({ saved, originals: Object.fromEntries(Object.entries(settings.originals).filter(([h]) => used.has(h))) });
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
  const dirty = changeCount > 0 && editsKey(edits) !== cleanKey;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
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
    if (!doc) return;
    try {
      const think = presentation ? thinkingTag(presentation, valueOf) : null;
      const p = await saveTextFile(saveFileName(shortName, changeCount, think), edited, settings.lastSaveFolder);
      if (!p) return;
      notify(`Saved ${p}`);
      setCleanKey(editsKey(edits));
      if (!isDesktop) return;
      const originalHash = hashText(doc.template);
      const rec: SavedTemplate = {
        id: `s${Date.now().toString(36)}`,
        path: p,
        fileName: p.split(/[\\/]/).pop() ?? p,
        model: doc.name,
        origin: doc.origin,
        originalHash,
        edits: editList,
        savedAt: new Date().toISOString(),
        relPath: doc.relPath,
        bosToken: doc.family.bosToken,
        eosToken: doc.family.eosToken,
      };
      updateSettings({
        saved: [rec, ...settings.saved.filter((x) => x.path !== p)],
        originals: { ...settings.originals, [originalHash]: doc.template },
        lastSaveFolder: folderOf(p),
      });
      setDoc((d) => (d ? { ...d, savedId: rec.id } : d));
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    }
  };
  const onCopy = async (text = edited) => {
    await copyText(text);
    notify("Copied.");
  };
  const docRepo = doc ? (doc.origin.kind === "hf" ? doc.origin.repo : doc.name) : null;
  const places: Place[] = useMemo(() => (doc ? placesFor(installed.entries, docRepo, doc.relPath) : []), [doc, docRepo, installed.entries]);
  const hasOwnTemplateSomewhere = places.some((p) => p.overrideTemplate);
  const savedHere = doc ? settings.saved.filter((x) => x.model === doc.name) : [];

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
        <button className="brand" onClick={goHome} title="Start page" aria-label="Easy Chat Template, go to the start page">
          <img src="./icon.svg" alt="" />
          Easy Chat Template
        </button>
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
                <button role="menuitem" onClick={goHome}>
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
              {hasOwnTemplateSomewhere && isDesktop && (
                <button role="menuitem" onClick={() => setApplying("restore")}>
                  <Icon name="undo" /> Use the model's own template in LM Studio again
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {!doc ? (
        <StartScreen
          recent={settings.recent}
          busy={busy}
          error={loadError}
          onOpen={(i) => void openRepo(i)}
          onOpenInstalled={openInstalled}
          onPaste={openPasted}
          installed={installed.entries}
          machines={installed.machines}
          onRefreshInstalled={installed.refresh}
          onLinkMachines={() => setDialog("machines")}
          saved={settings.saved}
          missing={missing}
          onOpenSaved={openSaved}
          onRevealSaved={(x) => void revealFile(x.path)}
          onRemoveSaved={removeSaved}
        />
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
          <aside className="sidebar">
          <nav className="side-top" aria-label="Settings for this model">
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
              <span className="label">{mode === "easy" ? "Template" : "Template source"}</span>
            </button>
          </nav>
          <section className="side-bottom" aria-label="Your saved templates for this model">
            <div className="side-heading"><Icon name="file" /> Your saved templates</div>
            {savedHere.length === 0 ? (
              <div className="side-empty">{isDesktop ? "Nothing saved for this model yet. Saves show up here so you can reopen them with their changes." : "Saves download as files in the browser version."}</div>
            ) : (
              <SavedList
                saved={savedHere}
                missing={missing}
                activeId={doc.savedId}
                onOpen={openSaved}
                onReveal={(x) => void revealFile(x.path)}
                onRemove={removeSaved}
              />
            )}
          </section>
          </aside>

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
              {places.length > 0 && isDesktop && (
                <button
                  className="btn"
                  onClick={() => setApplying("apply")}
                  disabled={changeCount === 0}
                  title={`On ${[...new Set(places.map((p) => p.label))].join(" and ")}`}
                >
                  <Icon name="server" /> Apply to LM Studio
                </button>
              )}
              <button className="btn primary" onClick={() => void onSave()} disabled={changeCount === 0}><Icon name="save" /> Save new template</button>
            </div>
          </main>
        </div>
      )}

      {(dialog === "settings" || dialog === "machines") && (
        <SettingsDialog
          value={settings.ai ?? DEFAULT_AI}
          servers={settings.servers}
          focus={dialog === "machines" ? "machines" : undefined}
          onClose={() => setDialog(null)}
          onSave={(ai: AiSettings, servers) => {
            updateSettings({ ai, servers });
            setDialog(null);
            notify("Settings saved.");
          }}
        />
      )}
      {applying && doc && (
        <ApplyDialog
          places={places}
          template={edited}
          restore={applying === "restore"}
          onWritten={(p, json, tpl) => installed.updatePlace(p.where, p.model.relPath, json, tpl)}
          onClose={() => setApplying(null)}
        />
      )}
      {confirmLeave && (
        <Modal
          title="Leave without saving?"
          onClose={() => setConfirmLeave(null)}
          footer={
            <>
              <button className="btn" onClick={() => setConfirmLeave(null)}>Stay</button>
              <button
                className="btn primary"
                onClick={() => {
                  const go = confirmLeave;
                  setConfirmLeave(null);
                  go();
                }}
              >
                Leave
              </button>
            </>
          }
        >
          <p style={{ marginTop: 0 }}>
            You have {changeCount} change{changeCount === 1 ? "" : "s"} that {changeCount === 1 ? "isn't" : "aren't"} saved. Leaving drops {changeCount === 1 ? "it" : "them"}.
          </p>
        </Modal>
      )}
      {toast && <div className="toast" role="status"><Icon name="check" />{toast}</div>}
      {describer.error && doc && <div className="toast" role="alert" style={{ bottom: 130 }}>{describer.error}</div>}
    </div>
  );
}
