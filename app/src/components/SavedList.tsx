import { Icon } from "../icons";
import type { SavedTemplate } from "../store";

const when = (iso: string) => {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), hour: "numeric", minute: "2-digit" });
};

/** The part of the file name after the model: "3c_think_low" from "Model 3c_think_low.jinja". */
const shortTag = (s: SavedTemplate) => {
  const base = s.fileName.replace(/\.jinja$/i, "");
  const model = s.model.split("/").pop() ?? "";
  return base.startsWith(model) && base.length > model.length ? base.slice(model.length).trim() : base;
};

export function SavedList(props: {
  saved: SavedTemplate[];
  /** Files that are no longer where they were saved. */
  missing: Set<string>;
  /** Show the model name on each row (the start page lists every model's saves). */
  showModel?: boolean;
  activeId?: string | null;
  onOpen: (s: SavedTemplate) => void;
  onReveal?: (s: SavedTemplate) => void;
  onRemove: (s: SavedTemplate) => void;
}) {
  const { saved, missing, showModel, activeId, onOpen, onReveal, onRemove } = props;
  return (
    <div className="saved-list">
      {saved.map((s) => {
        const gone = missing.has(s.id);
        return (
          <div key={s.id} className={`saved${activeId === s.id ? " active" : ""}`}>
            <button className="saved-open" onClick={() => onOpen(s)} title={`${s.path}\nOpen with these changes`}>
              <Icon name="file" />
              <span className="saved-text">
                <span className="saved-name">{showModel ? s.model.split("/").pop() : shortTag(s)}</span>
                <span className="saved-meta">
                  {showModel ? `${shortTag(s)} · ` : ""}
                  {when(s.savedAt)}
                  {gone ? " · file moved or deleted" : ""}
                </span>
              </span>
            </button>
            {onReveal && !gone && (
              <button className="btn subtle icon-only small" onClick={() => onReveal(s)} aria-label={`Show ${s.fileName} in its folder`} title="Show in folder">
                <Icon name="folder" />
              </button>
            )}
            <button className="btn subtle icon-only small" onClick={() => onRemove(s)} aria-label={`Remove ${s.fileName} from this list`} title="Remove from this list (the file stays)">
              <Icon name="close" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
