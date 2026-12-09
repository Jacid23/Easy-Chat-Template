import { useEffect, useState } from "react";
import { parseJsonLoose } from "@ect/core";
import {
  FRONTIER_LABELS, FRONTIER_MODEL_HINT, detectLocal, frontierClient, listLocalModels, localClient, secretName,
  type AiSettings, type FrontierProvider,
} from "../ai-clients";
import { getSecret, isDesktop, setSecret } from "../platform";
import { HF_TOKEN } from "../store";
import { Modal } from "./Modal";

export function SettingsDialog(props: { value: AiSettings; onSave: (v: AiSettings) => void; onClose: () => void }) {
  const [s, setS] = useState<AiSettings>(props.value);
  const [models, setModels] = useState<string[]>([]);
  const [localMsg, setLocalMsg] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [frontierMsg, setFrontierMsg] = useState<string | null>(null);
  const [hfToken, setHfToken] = useState("");
  const [hasHf, setHasHf] = useState(false);
  const provider = s.frontier.provider;

  useEffect(() => {
    if (s.local.baseUrl) listLocalModels(s.local.baseUrl).then(setModels).catch(() => setModels([]));
    getSecret(HF_TOKEN).then((t) => setHasHf(Boolean(t))).catch(() => setHasHf(false));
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

  const saveSecrets = async () => {
    if (provider !== "none" && key) {
      await setSecret(secretName(provider), key);
      setHasKey(true);
      setKey("");
    }
    if (hfToken) {
      await setSecret(HF_TOKEN, hfToken);
      setHasHf(true);
      setHfToken("");
    }
  };

  const testWith = async (which: "local" | "frontier") => {
    const setMsg = which === "local" ? setLocalMsg : setFrontierMsg;
    setMsg("Testing…");
    try {
      if (which === "frontier") await saveSecrets();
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
      title="Settings"
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button
            className="btn primary"
            onClick={async () => {
              await saveSecrets();
              props.onSave(s);
            }}
          >
            Save
          </button>
        </>
      }
    >
      <p className="hint" style={{ marginTop: 0 }}>
        The app understands common settings on its own. AI writes the plain-English descriptions for unusual ones (like
        a model's custom modes) once per model. Only template text is sent, never your chats.
      </p>

      <div className="mhead">Local AI · used first</div>
      <div className="form">
        <label htmlFor="le">Use local AI</label>
        <label className="switch" style={{ justifySelf: "start" }}>
          <input id="le" type="checkbox" role="switch" checked={s.local.enabled} onChange={(e) => setLocal({ enabled: e.target.checked })} />
          <span className="track" />
        </label>
        <label htmlFor="lu">Server address</label>
        <div style={{ display: "flex", gap: 8 }}>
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
              } else setLocalMsg("No local server answered on the usual ports. Enter its address (it can be another computer on your network).");
            }}
          >
            Find
          </button>
        </div>
        <label htmlFor="lm">Model</label>
        <div style={{ display: "flex", gap: 8 }}>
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
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button className="btn small" onClick={() => testWith("local")}>Test</button>
          {localMsg && <span className="hint">{localMsg}</span>}
        </div>
        <p className="hint full" style={{ margin: 0 }}>
          A ~4B instruct model or larger works well. {!isDesktop && "In the browser version the server must allow cross-origin requests (LM Studio: Enable CORS)."}
        </p>
      </div>

      <div className="mhead">Frontier API · fallback</div>
      <div className="form">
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
            <input id="fm" className="field" value={s.frontier.model} onChange={(e) => setFrontier({ model: e.target.value })} placeholder="Model ID from your provider" />
            <label htmlFor="fk">API key</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input id="fk" className="field" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={hasKey ? "Saved. Type to replace" : "Paste your key"} autoComplete="off" />
              {hasKey && (
                <button className="btn" onClick={async () => { await setSecret(secretName(provider), null); setHasKey(false); }}>Remove</button>
              )}
            </div>
            <span />
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <button className="btn small" onClick={() => testWith("frontier")}>Test</button>
              {frontierMsg && <span className="hint">{frontierMsg}</span>}
            </div>
          </>
        )}
      </div>
      <p className="hint">Only used when the local AI's answer isn't usable, or when there is no local AI. Calls are billed by your provider.</p>

      <div className="mhead">Hugging Face</div>
      <div className="form">
        <label htmlFor="hf">Access token</label>
        <div style={{ display: "flex", gap: 8 }}>
          <input id="hf" className="field" type="password" value={hfToken} onChange={(e) => setHfToken(e.target.value)} placeholder={hasHf ? "Saved. Type to replace" : "Only needed for gated models"} autoComplete="off" />
          {hasHf && <button className="btn" onClick={async () => { await setSecret(HF_TOKEN, null); setHasHf(false); }}>Remove</button>}
        </div>
      </div>
      <p className="hint">
        Some models (like Llama and Gemma) need you to accept their license on Hugging Face first. Then create a free
        read-only token in your Hugging Face settings and paste it here.{" "}
        {isDesktop ? "Keys and tokens are kept in your system's credential store." : "In the browser version they're kept for this tab only."}
      </p>
    </Modal>
  );
}
