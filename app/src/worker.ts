/// <reference lib="webworker" />
/** Runs the analysis and the verification off the main thread so large templates don't freeze the window. */
import { analyze, applyEdits, optionInjection, verifyEdits, type Edit, type Family } from "@ect/core";

export type WorkerRequest =
  | { id: number; type: "analyze"; source: string; family?: Family }
  | { id: number; type: "verify"; source: string; edits: Edit[]; family: Family }
  | { id: number; type: "inject"; source: string; family: Family; setting: string; options: string[]; baseline: string | null };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  try {
    if (req.type === "analyze") {
      const result = analyze(req.source, { family: req.family });
      postMessage({ id: req.id, ok: true, result });
    } else if (req.type === "inject") {
      const result: Record<string, string> = {};
      for (const o of req.options) {
        try {
          result[o] = optionInjection(req.source, req.family, req.setting, o, o === req.baseline ? null : req.baseline);
        } catch {
          result[o] = "";
        }
      }
      postMessage({ id: req.id, ok: true, result });
    } else {
      const { source: edited, applied } = applyEdits(req.source, req.edits);
      const report = req.edits.length ? verifyEdits(req.source, edited, req.edits, req.family) : null;
      postMessage({ id: req.id, ok: true, result: { edited, applied, report } });
    }
  } catch (err) {
    postMessage({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
