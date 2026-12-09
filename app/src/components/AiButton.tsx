import { useState } from "react";
import type { TieredResult } from "@ect/core";
import { tierLabel, type AiHelpers } from "../ai-helpers";

/** "Explain with AI" button that shows a cached answer, a spinner, or an error. */
export function AiButton<T>(props: {
  ai: AiHelpers;
  cacheKey: string;
  label: string;
  run: () => Promise<TieredResult<T>>;
  render: (value: T) => React.ReactNode;
}) {
  const { ai, cacheKey, label, run, render } = props;
  const cached = ai.cached<T>(cacheKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TieredResult<T> | undefined>(cached);
  const shown = result ?? cached;

  if (shown) {
    return (
      <div className="ai-answer" role="note">
        {render(shown.value)}
        <div className="tier">{tierLabel(shown)}</div>
      </div>
    );
  }
  if (!ai.available) {
    return (
      <button className="linkish" onClick={ai.openSettings}>Set up AI to {label.toLowerCase()}</button>
    );
  }
  return (
    <div>
      <button
        className="btn small"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            setResult(await run());
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Thinking…" : `✦ ${label}`}
      </button>
      {error && <div className="note bad">{error}</div>}
    </div>
  );
}
