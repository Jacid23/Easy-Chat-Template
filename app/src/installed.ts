/**
 * Models installed in LM Studio, on this computer and on linked machines, read once when the app
 * starts (and again on request). One entry per model file; the same file on several machines is one
 * entry with several places.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { installedModels, repoFromLmStudioPath, type InstalledModel, type LmStudioModel } from "@ect/core";
import { isDesktop, readLmStudio, readRemoteLmStudio } from "./platform";
import type { LinkedServer } from "./store";

export const THIS_COMPUTER = "this";

/** One copy of a model in one LM Studio. */
export interface Place {
  /** THIS_COMPUTER or a linked server's id. */
  where: string;
  label: string;
  /** SSH address for a linked server. */
  host?: string;
  model: LmStudioModel;
  overrideJson: string | null;
  overrideTemplate: string | null;
}

export interface InstalledEntry {
  relPath: string;
  repo: string | null;
  name: string;
  places: Place[];
}

export interface MachineState {
  where: string;
  label: string;
  status: "loading" | "ok" | "error";
  error?: string;
  count?: number;
}

function toPlaces(where: string, label: string, host: string | undefined, models: InstalledModel[]): Place[] {
  return models.map((m) => ({ where, label, host, ...m }));
}

export function groupPlaces(places: Place[]): InstalledEntry[] {
  const byPath = new Map<string, InstalledEntry>();
  for (const p of places) {
    const e = byPath.get(p.model.relPath);
    if (e) e.places.push(p);
    else byPath.set(p.model.relPath, { relPath: p.model.relPath, repo: repoFromLmStudioPath(p.model.relPath), name: p.model.name, places: [p] });
  }
  return [...byPath.values()].sort((a, b) => (a.repo ?? a.name).localeCompare(b.repo ?? b.name, undefined, { sensitivity: "base" }));
}

/** Every copy of the model a document was opened for: the same file, or any file from the same repo. */
export function placesFor(entries: InstalledEntry[], repo: string | null, relPath?: string): Place[] {
  const r = repo?.toLowerCase();
  return entries.filter((e) => e.relPath === relPath || (r && e.repo?.toLowerCase() === r)).flatMap((e) => e.places);
}

export function useInstalled(servers: LinkedServer[], ready: boolean) {
  const [places, setPlaces] = useState<Place[]>([]);
  const [machines, setMachines] = useState<MachineState[]>([]);
  const [generation, setGeneration] = useState(0);
  const serversKey = servers.map((s) => `${s.id}=${s.name}=${s.host}`).join("|");

  useEffect(() => {
    if (!isDesktop || !ready) return;
    let live = true;
    const all: Array<{ where: string; label: string; host?: string }> = [
      { where: THIS_COMPUTER, label: "This computer" },
      ...servers.map((s) => ({ where: s.id, label: s.name || s.host, host: s.host })),
    ];
    setPlaces([]);
    setMachines(all.map((m) => ({ where: m.where, label: m.label, status: "loading" })));
    for (const m of all) {
      (m.host ? readRemoteLmStudio(m.host) : readLmStudio())
        .then((raw) => {
          if (!live) return;
          const found = toPlaces(m.where, m.label, m.host, installedModels(raw));
          setPlaces((prev) => [...prev.filter((p) => p.where !== m.where), ...found]);
          setMachines((prev) => prev.map((x) => (x.where === m.where ? { ...x, status: "ok", count: found.length } : x)));
        })
        .catch((e) => {
          if (!live) return;
          const msg = e instanceof Error ? e.message : String(e);
          setMachines((prev) => prev.map((x) => (x.where === m.where ? { ...x, status: "error", error: msg } : x)));
        });
    }
    return () => {
      live = false;
    };
    // serversKey stands for `servers`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serversKey, ready, generation]);

  /** After writing a settings file, keep what's shown in step with it. */
  const updatePlace = useCallback((where: string, relPath: string, json: string, template: string | null) => {
    setPlaces((prev) => prev.map((p) => (p.where === where && p.model.relPath === relPath ? { ...p, overrideJson: json, overrideTemplate: template } : p)));
  }, []);

  const entries = useMemo(() => groupPlaces(places), [places]);
  return { entries, places, machines, refresh: () => setGeneration((g) => g + 1), updatePlace };
}
