import { useEffect, useMemo, useState } from "react";
import { parseMetadataCache, readOverrideTemplate, type LmStudioModel } from "@ect/core";
import { readLmStudio } from "../platform";
import { Modal } from "./Modal";

export interface PickedModel {
  model: LmStudioModel;
  /** The override file's JSON, if the user already changed this model's settings in LM Studio. */
  overrideJson: string | null;
  overrideTemplate: string | null;
}

export function LmStudioPicker({ onPick, onClose }: { onPick: (p: PickedModel) => void; onClose: () => void }) {
  const [state, setState] = useState<{ models: PickedModel[]; dir: string } | { error: string } | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    readLmStudio()
      .then((raw) => {
        if (!raw.cacheJson) throw new Error("LM Studio hasn't scanned any models on this computer yet.");
        const overrides = new Map(raw.overrides.map((o) => [o.relPath, o.json]));
        const models = parseMetadataCache(raw.cacheJson, raw.modelsFolder).map((model) => {
          const json = overrides.get(model.relPath) ?? null;
          let tpl: string | null = null;
          try {
            tpl = json ? readOverrideTemplate(json) : null;
          } catch {
            tpl = null;
          }
          return { model, overrideJson: json, overrideTemplate: tpl };
        });
        setState({ models, dir: raw.lmstudioDir });
      })
      .catch((e) => setState({ error: e instanceof Error ? e.message : String(e) }));
  }, []);

  const shown = useMemo(() => {
    if (!state || "error" in state) return [];
    const needle = q.toLowerCase();
    return state.models.filter((m) => !needle || m.model.relPath.toLowerCase().includes(needle));
  }, [state, q]);

  return (
    <Modal title="Pick a model from LM Studio" onClose={onClose}>
      {!state && <p className="muted">Reading LM Studio's model list…</p>}
      {state && "error" in state && <div className="note bad">{state.error}</div>}
      {state && !("error" in state) && (
        <>
          <p className="small muted" style={{ marginTop: 0 }}>
            {state.models.length} chat models in <span className="mono">{state.dir}</span>. Models you gave your own template show
            “your template”.
          </p>
          <input className="field" placeholder="Search models" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search models" />
          <ul className="model-list">
            {shown.map((m) => (
              <li key={m.model.relPath}>
                <button onClick={() => onPick(m)}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div>{m.model.name}</div>
                    <div className="path">{m.model.relPath}</div>
                  </div>
                  {m.model.arch && <span className="badge">{m.model.arch}</span>}
                  {m.overrideTemplate && <span className="badge edit">your template</span>}
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="muted small" style={{ padding: 10 }}>No models match.</li>}
          </ul>
        </>
      )}
    </Modal>
  );
}
