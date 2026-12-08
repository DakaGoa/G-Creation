import { useCallback, useEffect, useRef } from "react";
import { useStore } from "@/state/store";
import { useMods } from "@/lib/mods";
import type { Mod } from "@/types";

/**
 * Applies the mods that are on: their stylesheets after the app's own (so they win), and the first
 * mod's scene behind the interface. The scene runs sandboxed: scripts only, no access to the app.
 */
export function ModLayer() {
  const { settings, running } = useStore();
  const { mods, css, scene } = useMods();
  const frame = useRef<HTMLIFrameElement>(null);
  const on = (settings.mods ?? [])
    .map((id) => mods.find((mod) => mod.id === id))
    .filter((mod): mod is Mod => !!mod && !mod.error);
  const backdrop = on.find((mod) => mod.background);
  const busy = Object.values(running).some(Boolean);

  // The scene's origin is opaque, hence "*"; the messages only carry the look and the pointer.
  const post = useCallback((message: object) => frame.current?.contentWindow?.postMessage({ source: "g-creation", ...message }, "*"), []);

  const postState = useCallback(() => {
    // Next frame: the store applies the theme to <html> in its own effect, after this one.
    requestAnimationFrame(() => {
      const root = document.documentElement;
      post({ type: "state", theme: root.dataset.theme, accent: getComputedStyle(root).getPropertyValue("--accent").trim(), busy });
    });
  }, [busy, post]);

  useEffect(postState, [postState, settings.theme, settings.accent]);

  useEffect(() => {
    if (!backdrop) return;
    let raf = 0;
    const move = (event: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => post({ type: "pointer", x: event.clientX / window.innerWidth, y: event.clientY / window.innerHeight }));
    };
    window.addEventListener("pointermove", move);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
    };
  }, [backdrop, post]);

  return (
    <>
      {on
        .filter((mod) => mod.css)
        .map((mod) => (
          <link key={mod.id} rel="stylesheet" href={`${mod.url}${mod.css}?v=${css[mod.id] || 0}`} />
        ))}
      {backdrop && (
        <iframe
          key={`${backdrop.id}:${scene[backdrop.id] || 0}`}
          ref={frame}
          className="mod-scene"
          src={`${backdrop.url}${backdrop.background}?v=${scene[backdrop.id] || 0}`}
          sandbox="allow-scripts"
          title={`${backdrop.name} background`}
          aria-hidden="true"
          tabIndex={-1}
          onLoad={postState}
        />
      )}
    </>
  );
}
