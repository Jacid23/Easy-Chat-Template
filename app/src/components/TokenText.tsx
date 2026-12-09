import { Fragment, useMemo } from "react";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Shows rendered prompt text with special tokens highlighted and line breaks marked. */
export function TokenText({ text, tokens }: { text: string; tokens: string[] }) {
  const parts = useMemo(() => {
    const list = [...new Set([...tokens, "<think>", "</think>"])].filter(Boolean).sort((a, b) => b.length - a.length);
    const re = list.length ? new RegExp(`(${list.map(esc).join("|")}|\\n)`, "g") : /(\n)/g;
    return text.split(re).filter((p) => p !== "");
  }, [text, tokens]);

  return (
    <pre className="rendered mono">
      {parts.map((p, i) =>
        p === "\n" ? (
          <Fragment key={i}>
            <span className="nl" aria-hidden="true">↵</span>
            {"\n"}
          </Fragment>
        ) : tokens.includes(p) || p === "<think>" || p === "</think>" ? (
          <span key={i} className="tok">{p}</span>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </pre>
  );
}
