import { useEffect, useRef } from "react";
import { Icon } from "../icons";

export function Modal(props: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  const { title, onClose, children, footer } = props;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    ref.current?.querySelector<HTMLElement>(".mbody input, .mbody select, .mbody button")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header>
          <h2>{title}</h2>
          <button className="btn subtle icon-only" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        <div className="mbody">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}
