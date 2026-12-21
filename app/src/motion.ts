// Hover motion: cards tilt toward the cursor, primary buttons drift toward it.
// One pointer listener for the whole page; it only sets CSS variables, so styles stay in styles.css.

const TILT = ".option, .chip, .explain > div, .row, .hero-art-wrap, .result, .nav-item";
const MAGNET = ".btn.primary, .mode-switch";
// Big start-page panels hold tilting rows and chips, so they follow the cursor on their own, more gently.
const PANEL = ".home-panel";
const PANEL_TILT = 1.2;

// How far each kind of element turns (degrees) at the edge.
function strength(el: Element): number {
  if (el.matches(".row")) return 1.6;
  if (el.matches(".result, .nav-item")) return 3;
  if (el.matches(".hero-art-wrap")) return 18;
  return 9;
}

export function installHoverMotion(): void {
  if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let tilted: HTMLElement | null = null;
  let magnet: HTMLElement | null = null;
  let panel: HTMLElement | null = null;

  const reset = (el: HTMLElement | null) => {
    if (!el) return;
    el.style.removeProperty("--rx");
    el.style.removeProperty("--ry");
    el.style.removeProperty("--mx");
    el.style.removeProperty("--my");
    el.style.removeProperty("--sx");
    el.style.removeProperty("--sy");
  };

  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType === "touch") return;
      const target = e.target instanceof Element ? e.target : null;

      const t = (target?.closest(TILT) as HTMLElement | null) ?? null;
      if (t !== tilted) {
        reset(tilted);
        tilted = t;
      }
      if (t) {
        const r = t.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        const s = strength(t);
        t.style.setProperty("--rx", `${(-py * s).toFixed(2)}deg`);
        t.style.setProperty("--ry", `${(px * s).toFixed(2)}deg`);
        // a spot that follows the cursor, for the sheen on cards
        t.style.setProperty("--sx", `${((px + 0.5) * 100).toFixed(1)}%`);
        t.style.setProperty("--sy", `${((py + 0.5) * 100).toFixed(1)}%`);
      }

      const pn = (target?.closest(PANEL) as HTMLElement | null) ?? null;
      if (pn !== panel) {
        reset(panel);
        panel = pn;
      }
      if (pn) {
        const r = pn.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        pn.style.setProperty("--rx", `${(-py * PANEL_TILT).toFixed(2)}deg`);
        pn.style.setProperty("--ry", `${(px * PANEL_TILT).toFixed(2)}deg`);
        pn.style.setProperty("--sx", `${e.clientX - r.left}px`);
        pn.style.setProperty("--sy", `${e.clientY - r.top}px`);
      }

      const m = (target?.closest(MAGNET) as HTMLElement | null) ?? null;
      if (m !== magnet) {
        reset(magnet);
        magnet = m;
      }
      if (m && !(m as HTMLButtonElement).disabled) {
        const r = m.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        m.style.setProperty("--mx", `${(px * 8).toFixed(1)}px`);
        m.style.setProperty("--my", `${(py * 6).toFixed(1)}px`);
      }
    },
    { passive: true },
  );

  document.addEventListener("pointerleave", () => {
    reset(tilted);
    reset(magnet);
    reset(panel);
    tilted = magnet = panel = null;
  });
}
