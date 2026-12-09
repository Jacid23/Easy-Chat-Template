import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Mode, Voice } from "@ect/core";
import { Icon } from "../icons";

/**
 * The ⓘ next to every setting. Hover or focus shows the explanation for the current mode;
 * the link at the bottom flips to the other mode's explanation without leaving the popup.
 */
export function InfoTip(props: { mode: Mode; easy: Voice; advanced: Voice; extra?: { easy?: string; advanced?: string }; pending?: boolean }) {
  const { mode, easy, advanced, extra, pending } = props;
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [shown, setShown] = useState<Mode>(mode);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const id = useId();

  const show = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    setOpen(true);
  }, []);
  const hideSoon = useCallback(() => {
    if (pinned) return;
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpen(false), 160);
  }, [pinned]);

  useEffect(() => {
    if (!open) setShown(mode);
  }, [open, mode]);

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const w = Math.min(340, window.innerWidth - 24);
    const h = tip.current?.offsetHeight ?? 160;
    const left = Math.max(12, Math.min(r.left - 20, window.innerWidth - w - 12));
    const below = r.bottom + 8;
    const top = below + h > window.innerHeight - 12 ? Math.max(12, r.top - h - 8) : below;
    setPos({ left, top });
  }, [open, shown]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setPinned(false);
        btn.current?.focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!tip.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) {
        setOpen(false);
        setPinned(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  const v = shown === "easy" ? easy : advanced;
  const more = shown === "easy" ? extra?.easy : extra?.advanced;

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="info-btn"
        aria-label={`About ${mode === "easy" ? easy.label : advanced.label}`}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onMouseEnter={show}
        onMouseLeave={hideSoon}
        onFocus={show}
        onBlur={hideSoon}
        onClick={() => {
          setPinned((p) => !p);
          setOpen(true);
        }}
      >
        <Icon name="info" />
      </button>
      {open &&
        createPortal(
          <div
            ref={tip}
            id={id}
            role="tooltip"
            className="tip"
            style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden", left: 0, top: 0 }}
            onMouseEnter={show}
            onMouseLeave={hideSoon}
          >
            <h4 className={shown === "advanced" ? "mono" : undefined}>{v.label}</h4>
            {v.what ? <p>{v.what}</p> : <p>{pending ? "A plain-English description is being written…" : "No description yet."}</p>}
            {v.effect && (
              <>
                <div className="label">{shown === "easy" ? "What changing it should do" : "Effect"}</div>
                <p>{v.effect}</p>
              </>
            )}
            {more && <p>{more}</p>}
            <div className="foot">
              <button className="link" onClick={() => setShown(shown === "easy" ? "advanced" : "easy")}>
                {shown === "easy" ? "Show the advanced explanation" : "Show the easy explanation"}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
