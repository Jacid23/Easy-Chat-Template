import { useEffect, useState } from "react";
import { parseJsonLoose } from "@ect/core";
import {
  DEFAULT_AI, FRONTIER_LABELS, FRONTIER_MODEL_HINT, detectLocal, frontierClient, listLocalModels, localClient, secretName,
  type AiSettings, type FrontierProvider,
} from "../ai-clients";
import { getSecret, isDesktop, setSecret } from "../platform";
import { Modal } from "./Modal";

export function SettingsDialog(props: { value: AiSettings; onSave: (v: AiSettings) => void; onClose: () => void }) {
  const [s, setS] = useState<AiSettings>(props.value ?? DEFAULT_AI);
  const [models, setModels] = useState<string[]>([]);
  const [localMsg, setLocalMsg] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [frontierMsg, setFrontierMsg] = useState<string | null>(null);
  const provider = s.frontier.provider;

  useEffect(() => {
    if (s.local.baseUrl) listLocalModels(s.local.baseUrl).then(setModels).catch(() => setModels([]));
    // Only on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setKey("");
    if (provider === "none") setHasKey(false);
    else getSecret(secretName(provider)).then((k) => setHasKey(Boolean(k))).catch(() => setHasKey(false));
  }, [provider]);

  const setLocal = (patch: Partial<AiSettings["local"]>) => setS({ ...s, local: { ...s.local, ...patch } });
  const setFrontier = (patch: Partial<AiSettings["frontier"]>) => setS({ ...s, frontier: { ...s.frontier, ...patch } });

  const saveKey = async () => {
    if (provider !== "none" && key) {
      await setSecret(secretName(provider), key);
      setHasKey(true);
      setKey("");
    }
  };

  const testWith = async (which: "local" | "frontier") => {
    const setMsg = which === "local" ? setLocalMsg : setFrontierMsg;
    setMsg("Testing…");
    try {
      if (which === "frontier") await saveKey();
      const client = which === "local" ? localClient(s) : await frontierClient(s);
      if (!client) throw new Error(which === "local" ? "Pick a model first." : "Choose a provider, a model and an API key first.");
      const t0 = performance.now();
      const reply = await client([{ role: "user", content: 'Reply with only this JSON: {"ok": true}' }]);
      const ok = parseJsonLoose(reply)?.ok === true;
      setMsg(ok ? `Works (${((performance.now() - t0) / 1000).toFixed(1)} s).` : `It answered, but not with the JSON asked for: ${reply.slice(0, 120)}`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Modal
      title="AI settings"
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button
            className="btn primary"
            onClick={async () => {
              await saveKey();
              props.onSave(s);
            }}
          >
            Save
          </button>
        </>
      }
    >
      <p className="small muted" style={{ marginTop: 0 }}>
        The app reads templates on its own. AI only writes plain-English labels and descriptions, and suggests fixes the app
        can't work out. Only template text is sent, never your chats.
      </p>

      <h3 className="section-title">Local AI (used first)</h3>
      <div className="form-grid">
        <label htmlFor="le">Use local AI</label>
        <input id="le" type="checkbox" checked={s.local.enabled} onChange={(e) => setLocal({ enabled: e.target.checked })} style={{ justifySelf: "start" }} />
        <label htmlFor="lu">Server address</label>
        <div className="row">
          <input id="lu" className="field" value={s.local.baseUrl} onChange={(e) => setLocal({ baseUrl: e.target.value })} placeholder="http://localhost:1234" />
          <button
            className="btn"
            onClick={async () => {
              setLocalMsg("Looking for a local server…");
              const found = await detectLocal();
              if (found) {
                setLocal({ baseUrl: found.url, model: s.local.model || found.models[0] || "" });
                setModels(found.models);
                setLocalMsg(`Found ${found.label} with ${found.models.length} model${found.models.length === 1 ? "" : "s"}.`);
              } else setLocalMsg("No local server answered on the usual ports. Enter its address (it can be another machine on your network).");
            }}
          >
            Find
          </button>
        </div>
        <label htmlFor="lm">Model</label>
        <div className="row">
          <select id="lm" className="field" value={s.local.model} onChange={(e) => setLocal({ model: e.target.value })}>
            <option value="">{models.length ? "Choose a model" : "No models listed"}</option>
            {[...new Set([...models, ...(s.local.model ? [s.local.model] : [])])].map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
          <button className="btn" onClick={() => listLocalModels(s.local.baseUrl).then(setModels).catch((e) => setLocalMsg(String(e.message ?? e)))}>
            Refresh
          </button>
        </div>
        <span />
        <div className="row wrap">
          <button className="btn small" onClick={() => testWith("local")}>Test</button>
          {localMsg && <span className="small muted">{localMsg}</span>}
        </div>
      </div>
      <p className="small faint">A ~4B instruct model is enough for labels and descriptions; 1–2B models struggle to read template code.</p>

      <h3 className="section-title" style={{ marginTop: 18 }}>Frontier API (fallback)</h3>
      <div className="form-grid">
        <label htmlFor="fp">Provider</label>
        <select
          id="fp"
          className="field"
          value={provider}
          onChange={(e) => {
            const p = e.target.value as FrontierProvider;
            setFrontier({ provider: p, model: FRONTIER_MODEL_HINT[p] || "" });
          }}
        >
          {(Object.keys(FRONTIER_LABELS) as FrontierProvider[]).map((p) => (
            <option key={p} value={p}>{FRONTIER_LABELS[p]}</option>
          ))}
        </select>
        {provider !== "none" && (
          <>
            {provider === "custom" && (
              <>
                <label htmlFor="fu">API address</label>
                <input id="fu" className="field" value={s.frontier.baseUrl} onChange={(e) => setFrontier({ baseUrl: e.target.value })} placeholder="https://example.com" />
              </>
            )}
            <label htmlFor="fm">Model</label>
            <input id="fm" className="field" value={s.frontier.model} onChange={(e) => setFrontier({ model: e.target.value })} placeholder="Model id from your provider" />
            <label htmlFor="fk">API key</label>
            <div className="row">
              <input id="fk" className="field" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={hasKey ? "Saved — type to replace" : "Paste your key"} autoComplete="off" />
              {hasKey && (
                <button className="btn" onClick={async () => { await setSecret(secretName(provider), null); setHasKey(false); }}>
                  Remove
                </button>
              )}
            </div>
            <span />
            <div className="row wrap">
              <button className="btn small" onClick={() => testWith("frontier")}>Test</button>
              {frontierMsg && <span className="small muted">{frontierMsg}</span>}
            </div>
          </>
        )}
      </div>
      <p className="small faint">
        {isDesktop
          ? "Keys are kept in your system's credential store, not in a file."
          : "In the browser version keys stay in this tab only and are forgotten when you close it."}
        {" "}Frontier calls are billed by your provider.
      </p>
    </Modal>
  );
}
