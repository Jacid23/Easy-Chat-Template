import { useCallback, useEffect, useRef, useState } from "react";
import { describeOption, describeSetting, isEffortWord, showValue, type Family, type OptionDescription, type Presentation, type SettingDescription } from "@ect/core";
import { frontierClient, localClient, FRONTIER_LABELS, type AiSettings } from "./ai-clients";
import { injectAsync } from "./engine-client";
import { readAiCache, writeAiCache } from "./store";

interface Cache {
  s: Record<string, SettingDescription>;
  o: Record<string, OptionDescription>;
}

export interface Describer {
  settings: Record<string, SettingDescription>;
  options: Record<string, OptionDescription>;
  /** Item keys still waiting for a description. */
  pending: Set<string>;
  progress: { done: number; total: number } | null;
  /** Only a paid API is set up: the user starts it. */
  askToStart: string | null;
  /** No AI is set up and some items need it. */
  needsSetup: boolean;
  error: string | null;
  start: () => void;
}

type Job = { kind: "setting"; key: string; name: string; snippet: string; current: string } | { kind: "options"; setting: string; options: string[] };

/**
 * Writes plain-English descriptions for settings and modes the app doesn't know, once per template.
 * Runs on its own with a local model; with only a paid API it waits for the user to start it.
 */
export function useDescriber(args: { templateKey: string | null; presentation: Presentation | null; source: string; family: Family | null; ai: AiSettings }): Describer {
  const { templateKey, presentation, source, family, ai } = args;
  const [cache, setCache] = useState<Cache>({ s: {}, o: {} });
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const run = useRef(0);
  const running = useRef(false);
  const attempted = useRef<string | null>(null);

  useEffect(() => {
    if (!templateKey) return;
    const c = readAiCache(templateKey) as Partial<Cache>;
    setCache({ s: c.s ?? {}, o: c.o ?? {} });
    setProgress(null);
    setError(null);
    setStarted(false);
  }, [templateKey]);

  const jobs: Job[] = [];
  if (presentation) {
    for (const cat of presentation.categories) {
      for (const it of cat.items) {
        if (it.needsAi && !cache.s[it.key]) {
          jobs.push({ kind: "setting", key: it.key, name: it.name, snippet: it.aiSnippet, current: showValue(it.defaultValue, "advanced") });
        }
        if (it.control.type === "cards" && it.target.kind === "default") {
          const missing = it.control.groups.flatMap((g) => g.options).filter((o) => !cache.o[o] && !isEffortWord(o));
          if (missing.length) jobs.push({ kind: "options", setting: it.name, options: missing });
        }
      }
    }
  }
  const pending = new Set(jobs.filter((j) => j.kind === "setting").map((j) => (j as { key: string }).key));
  const hasLocal = Boolean(localClient(ai));
  const hasFrontier = ai.frontier.provider !== "none" && Boolean(ai.frontier.model);
  const auto = hasLocal || started;
  const jobCount = jobs.reduce((n, j) => n + (j.kind === "setting" ? 1 : j.options.length), 0);
  const jobsKey = `${templateKey}|${jobCount}`;

  const execute = useCallback(async () => {
    if (!templateKey || !presentation || !family || jobs.length === 0) return;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const my = ++run.current;
    running.current = true;
    try {
      await work(my);
    } finally {
      if (my === run.current) running.current = false;
    }
  }, [jobsKey, ai, source, family]);

  const work = async (my: number) => {
    if (!templateKey || !presentation || !family) return;
    const local = localClient(ai);
    const frontier = await frontierClient(ai);
    if (!local && !frontier) {
      setError(hasFrontier ? "Add your API key in Settings to write descriptions." : null);
      return;
    }
    const next: Cache = { s: { ...cache.s }, o: { ...cache.o } };
    let done = 0;
    let failures = 0;
    setProgress({ done, total: jobCount });
    setError(null);
    const save = () => {
      if (my !== run.current) return false;
      setCache({ s: { ...next.s }, o: { ...next.o } });
      writeAiCache(templateKey, next as unknown as Record<string, unknown>);
      return true;
    };
    for (const j of jobs) {
      if (my !== run.current) return;
      if (j.kind === "setting") {
        try {
          next.s[j.key] = (await describeSetting({ name: j.name, snippet: j.snippet, current: j.current }, local, frontier)).value;
          failures = 0;
        } catch {
          failures++;
        }
        done++;
        if (!save()) return;
        setProgress({ done, total: jobCount });
      } else {
        const baseline = ["off", "none"].find((b) => presentation.categories.some((c) => c.items.some((i) => i.name === j.setting && i.control.type === "cards" && i.control.groups.some((g) => g.options.includes(b))))) ?? null;
        let injected: Record<string, string> = {};
        try {
          injected = await injectAsync(source, family, j.setting, j.options, baseline);
        } catch {
          /* describe from names only */
        }
        for (const o of j.options) {
          if (my !== run.current) return;
          const text = injected[o];
          if (text && text.trim()) {
            try {
              next.o[o] = (await describeOption({ setting: j.setting, option: o, injected: text }, local, frontier)).value;
              failures = 0;
            } catch {
              failures++;
            }
          }
          done++;
          if (done % 3 === 0 || done === jobCount) {
            if (!save()) return;
          }
          setProgress({ done, total: jobCount });
          if (failures >= 4) break;
        }
        save();
      }
      if (failures >= 4) {
        setError("The AI isn't answering usefully, so descriptions stopped. Check AI settings.");
        break;
      }
    }
    if (my === run.current) setProgress(null);
  };

  useEffect(() => {
    // One pass per set of missing descriptions; later passes only pick up what's still missing.
    if (auto && jobs.length > 0 && !running.current && attempted.current !== jobsKey) {
      attempted.current = jobsKey;
      void execute();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobsKey, auto, execute]);

  // Stop when the template changes.
  useEffect(
    () => () => {
      run.current++;
      running.current = false;
    },
    [templateKey],
  );

  return {
    settings: cache.s,
    options: cache.o,
    pending: auto || hasFrontier ? pending : new Set(),
    progress,
    askToStart: !hasLocal && hasFrontier && !started && jobs.length > 0 ? FRONTIER_LABELS[ai.frontier.provider] : null,
    needsSetup: !hasLocal && !hasFrontier && jobs.length > 0,
    error,
    start: () => setStarted(true),
  };
}
