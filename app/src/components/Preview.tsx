import { useMemo, useState } from "react";
import { compile, renderScenario, SCENARIOS, THINKING_SWITCHES, type Analysis, type Family } from "@ect/core";
import { TokenText } from "./TokenText";

type Thinking = "unsent" | "on" | "off";

export function Preview(props: { analysis: Analysis; original: string; edited: string; family: Family; hasEdits: boolean }) {
  const { analysis, original, edited, family, hasEdits } = props;
  const [scenarioId, setScenarioId] = useState("chat");
  const [thinking, setThinking] = useState<Thinking>("unsent");
  const [which, setWhich] = useState<"edited" | "original">("edited");
  const [genPrompt, setGenPrompt] = useState(true);

  const thinkingName = analysis.settings.find((s) => THINKING_SWITCHES.includes(s.name))?.name ?? null;
  const scenario = SCENARIOS.find((s) => s.id === scenarioId) ?? SCENARIOS[0];
  const source = which === "edited" ? edited : original;

  const result = useMemo(() => {
    const sent: Record<string, unknown> = {};
    if (thinkingName && thinking !== "unsent") sent[thinkingName] = thinking === "on";
    return renderScenario(compile(source), scenario, sent, family, { addGenerationPrompt: genPrompt });
  }, [source, scenario, thinking, thinkingName, family, genPrompt]);

  return (
    <div>
      <div className="panel-bar">
        <label className="row small">
          Conversation
          <select className="field" style={{ width: "auto" }} value={scenarioId} onChange={(e) => setScenarioId(e.target.value)}>
            {SCENARIOS.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </label>
        {thinkingName && (
          <div className="row small" role="group" aria-label="What the app sends for thinking">
            <span>App sends thinking</span>
            <div className="segmented">
              {(["unsent", "on", "off"] as Thinking[]).map((t) => (
                <button key={t} aria-pressed={thinking === t} onClick={() => setThinking(t)}>
                  {t === "unsent" ? "Nothing" : t === "on" ? "On" : "Off"}
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="row small">
          <input type="checkbox" checked={genPrompt} onChange={(e) => setGenPrompt(e.target.checked)} />
          Ready for a reply
        </label>
        <span className="spacer" />
        {hasEdits && (
          <div className="segmented" role="group" aria-label="Which template">
            <button aria-pressed={which === "edited"} onClick={() => setWhich("edited")}>Your version</button>
            <button aria-pressed={which === "original"} onClick={() => setWhich("original")}>Original</button>
          </div>
        )}
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        This is the exact text the model receives. <span className="tok mono">Highlighted</span> pieces are special tokens;
        ↵ marks a line break.
      </p>
      {result.ok ? (
        <TokenText text={result.text} tokens={analysis.tokens} />
      ) : (
        <div className="error-box">
          <b>The template stops with an error here.</b>
          {"\n"}
          {result.error}
        </div>
      )}
    </div>
  );
}
