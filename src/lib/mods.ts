import { useSyncExternalStore } from "react";
import type { Mod } from "@/types";

/** Installed mods, plus a reload counter per mod so live edits refetch only what changed. */
type ModState = { mods: Mod[]; css: Record<string, number>; scene: Record<string, number> };

let state: ModState = { mods: [], css: {}, scene: {} };
const listeners = new Set<() => void>();
let started = false;

function set(next: ModState) {
  state = next;
  for (const listener of listeners) listener();
}

export async function refreshMods() {
  const bridge = window.gcreation;
  if (!bridge) return;
  try {
    set({ ...state, mods: await bridge.mods.list() });
  } catch {
    // Keep the last list: a half-written mod.json should not switch the look off.
  }
}

/** Which counters an edit bumps: CSS edits restyle without restarting the scene; anything else reloads both. */
export function bumpFor(files: string[], current: Pick<ModState, "css" | "scene">) {
  const css = { ...current.css };
  const scene = { ...current.scene };
  for (const file of files) {
    const [folder, ...rest] = file.split("/");
    if (!folder) continue;
    const id = `user:${folder}`;
    css[id] = (css[id] || 0) + 1;
    if (!/\.css$/i.test(rest.join("/"))) scene[id] = (scene[id] || 0) + 1;
  }
  return { css, scene };
}

function start() {
  if (started || !window.gcreation) return;
  started = true;
  void refreshMods();
  window.gcreation.mods.onChange((files) => {
    set({ ...state, ...bumpFor(files, state) });
    void refreshMods();
  });
}

export function useMods() {
  start();
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}
