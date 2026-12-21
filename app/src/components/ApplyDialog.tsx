import { useState } from "react";
import { clearOverrideTemplate, writeOverrideTemplate } from "@ect/core";
import { Icon } from "../icons";
import type { Place } from "../installed";
import { writeLmStudioOverride, writeRemoteOverride } from "../platform";
import { Modal } from "./Modal";

type Outcome = { place: Place; ok: boolean; text: string };

const placeKey = (p: Place) => `${p.where}:${p.model.relPath}`;

/**
 * Writes the new template into LM Studio's settings for this model, on this computer and on linked
 * machines (or, with `restore`, takes the template out again so LM Studio uses the model's own).
 * The file each write replaces is copied next to it first.
 */
export function ApplyDialog(props: {
  places: Place[];
  /** The template to write, or null to remove the custom template (back to the model's own). */
  template: string | null;
  onWritten: (place: Place, json: string, template: string | null) => void;
  onClose: () => void;
}) {
  const { places, template, onWritten, onClose } = props;
  const restore = template === null;
  const shown = places;
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(shown.map(placeKey)));
  const [working, setWorking] = useState(false);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  const files = new Set(shown.map((p) => p.model.relPath)).size;

  const run = async () => {
    setWorking(true);
    const results: Outcome[] = [];
    for (const place of shown.filter((p) => ticked.has(placeKey(p)))) {
      try {
        const json = template === null ? clearOverrideTemplate(place.overrideJson ?? "{}") : writeOverrideTemplate(place.overrideJson, template);
        const backup = place.host
          ? await writeRemoteOverride(place.host, place.model.relPath, json)
          : await writeLmStudioOverride(place.model.relPath, json);
        onWritten(place, json, template);
        results.push({ place, ok: true, text: backup ? "Done. Its previous settings file was kept as a backup." : "Done." });
      } catch (e) {
        results.push({ place, ok: false, text: e instanceof Error ? e.message : String(e) });
      }
    }
    setOutcomes(results);
    setWorking(false);
  };

  const label = (p: Place) => (files > 1 ? `${p.label} · ${p.model.relPath.split("/").pop()}` : p.label);
  const allOk = outcomes?.every((o) => o.ok);

  return (
    <Modal
      title="Apply to LM Studio"
      onClose={onClose}
      footer={
        outcomes ? (
          <button className="btn primary" onClick={onClose}>Done</button>
        ) : (
          <>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn primary" disabled={working || ticked.size === 0} onClick={() => void run()}>
              {working ? <><span className="spinner" /> Writing…</> : `Apply to ${ticked.size === shown.length && shown.length > 1 ? "all" : ticked.size}`}
            </button>
          </>
        )
      }
    >
      {!outcomes ? (
        <>
          <p className="hint" style={{ marginTop: 0 }}>
            {restore
              ? "Everything is back to the model's defaults, so the custom template is taken out and LM Studio uses the model's own template again."
              : "The new template goes into LM Studio's settings for this model, the same place LM Studio's own Chat Template setting saves to."}
          </p>
          <div className="place-list">
            {shown.map((p) => (
              <label key={placeKey(p)} className="place">
                <input
                  type="checkbox"
                  checked={ticked.has(placeKey(p))}
                  onChange={(e) =>
                    setTicked((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(placeKey(p));
                      else next.delete(placeKey(p));
                      return next;
                    })
                  }
                />
                <Icon name={p.host ? "server" : "computer"} />
                <span className="pname">{label(p)}</span>
                <span className="pmeta">{p.overrideTemplate ? "has a custom template now" : "uses the model's own now"}</span>
              </label>
            ))}
          </div>
        </>
      ) : (
        <div className="place-list">
          {outcomes.map((o) => (
            <div key={placeKey(o.place)} className={`place result-${o.ok ? "ok" : "bad"}`}>
              <Icon name={o.ok ? "check" : "alert"} />
              <span className="pname">{label(o.place)}</span>
              <span className="pmeta">{o.text}</span>
            </div>
          ))}
        </div>
      )}
      {(outcomes ? allOk || outcomes.some((o) => o.ok) : true) && (
        <div className="reload-note">
          <Icon name="info" />
          <span>If this model is loaded right now, reload it in LM Studio for the {restore ? "change" : "new template"} to take effect.</span>
        </div>
      )}
    </Modal>
  );
}
