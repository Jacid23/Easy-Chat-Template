import type { Analysis, AppliedEdit, Edit, Family, VerifyReport } from "@ect/core";
import type { WorkerRequest } from "./worker";

export interface EditResult {
  edited: string;
  applied: AppliedEdit[];
  report: VerifyReport | null;
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };
type Body<T> = T extends unknown ? Omit<T, "id"> : never;

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data.result);
      else p.reject(new Error(e.data.error));
    };
  }
  return worker;
}

function call<T>(req: Body<WorkerRequest>): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({ ...req, id });
  });
}

export const analyzeAsync = (source: string, family?: Family) => call<Analysis>({ type: "analyze", source, family });
export const editAsync = (source: string, edits: Edit[], family: Family) => call<EditResult>({ type: "verify", source, edits, family });
export const injectAsync = (source: string, family: Family, setting: string, options: string[], baseline: string | null) =>
  call<Record<string, string>>({ type: "inject", source, family, setting, options, baseline });
