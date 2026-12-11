import { useEffect, useState } from "react";
import { AlertTriangle, Box, Download, FolderOpen, Link2, RefreshCw, Wand2 } from "lucide-react";
import { useStore } from "@/state/store";
import { refreshMods, useMods } from "@/lib/mods";

export function ModsSettings() {
  const { settings, updateSettings, projects, createSession, send, setSettingsOpen, toast, revealPath } = useStore();
  const { mods } = useMods();
  const [idea, setIdea] = useState("");
  const [link, setLink] = useState("");
  const [installing, setInstalling] = useState(false);
  const on = settings.mods ?? [];

  /** From a zip the user picks, or from the pasted link. The mod stays off until it is switched on below. */
  const install = async (url?: string) => {
    const bridge = window.gcreation;
    if (!bridge) return;
    setInstalling(true);
    try {
      const result = await bridge.mods.install(url ? { url } : undefined);
      if (result.canceled) return;
      if (!result.ok) {
        toast("Could not install the mod", result.error, "error");
        return;
      }
      setLink("");
      toast("Mod installed", `Turn on "${result.folder}" below when you're ready.`, "success");
      await refreshMods();
    } finally {
      setInstalling(false);
    }
  };

  useEffect(() => {
    void refreshMods();
  }, []);

  const toggle = (id: string, enabled: boolean) =>
    void updateSettings({ mods: enabled ? [...on.filter((value) => value !== id), id] : on.filter((value) => value !== id) });

  const openFolder = async () => {
    const folder = await window.gcreation?.mods.folder();
    if (folder) await revealPath(folder);
  };

  const build = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = idea.trim();
    if (!text) return;
    const project = projects.find((item) => item.id === settings.lastProject) ?? projects[0];
    if (!project) {
      toast("Open a project first", "The agent runs inside a project. The mod is saved in your mods folder.", "error");
      return;
    }
    const session = createSession(project.id);
    if (!session) return;
    setIdea("");
    setSettingsOpen(false);
    await send(
      session.id,
      `Build a G-Creation mod: ${text}\n\nUse the g-creation-mods skill. Save it in my mods folder, then tell me its name so I can turn it on in Settings → Mods.`,
    );
  };

  return (
    <section className="settings-page">
      <h2>Mods</h2>
      <p className="page-sub">
        Mods change how G-Creation looks: a stylesheet that can restyle every part of the app, and an optional
        scene behind it, from simple gradients to full 3D. Turn on several to combine their styles; the first one
        with a scene draws the background.
      </p>

      <form className="mod-build" onSubmit={(event) => void build(event)}>
        <Wand2 size={14} />
        <input
          value={idea}
          onChange={(event) => setIdea(event.target.value)}
          placeholder="Describe a mod, e.g. a synthwave theme with a 3D neon grid"
          aria-label="Describe a mod for the agent to build"
        />
        <button className="btn primary sm" type="submit" disabled={!idea.trim()}>
          Build with the agent
        </button>
      </form>

      <form
        className="mod-build"
        onSubmit={(event) => {
          event.preventDefault();
          if (link.trim()) void install(link.trim());
        }}
      >
        <Link2 size={14} />
        <input
          value={link}
          onChange={(event) => setLink(event.target.value)}
          placeholder="Or paste a link to a mod .zip or GitHub repository"
          aria-label="Link to a mod to install"
          spellCheck={false}
        />
        <button className="btn ghost sm" type="submit" disabled={!link.trim() || installing}>
          Install
        </button>
      </form>

      {mods.length === 0 ? (
        <div className="mcp-empty">
          <Box size={18} />
          <div>
            <strong>No mods yet</strong>
            <p>Describe one above, or put a folder with a <code>mod.json</code> into your mods folder.</p>
          </div>
        </div>
      ) : (
        <div className="mcp-list">
          {mods.map((mod) => {
            const enabled = on.includes(mod.id);
            return (
              <div key={mod.id} className={`mcp-card ${enabled ? "connected" : "disabled"}`}>
                <div className="mcp-card-row">
                  <span className={`mcp-status ${mod.error ? "error" : enabled ? "connected" : "disabled"}`}>
                    <span />
                  </span>
                  <div className="mcp-main">
                    <div className="mcp-name-row">
                      <strong>{mod.name}</strong>
                      <span className="chip">{mod.scope === "builtin" ? "built-in" : "yours"}</span>
                      {mod.css && <span className="chip">styles</span>}
                      {mod.background && <span className="chip">scene</span>}
                      {mod.version && <span className="chip">v{mod.version}</span>}
                    </div>
                    {mod.description && <span className="skill-desc">{mod.description}</span>}
                    {mod.error && (
                      <span className="mod-error">
                        <AlertTriangle size={11} /> {mod.error}
                      </span>
                    )}
                    <span className="mcp-target mono">{mod.scope === "builtin" ? `built-in/${mod.folder}` : `mods/${mod.folder}`}</span>
                  </div>
                  <div className="mcp-actions">
                    <button
                      className="icon-btn tiny"
                      onClick={() => void revealPath(mod.dir)}
                      aria-label={`Show ${mod.name} folder`}
                      title="Show mod folder"
                      type="button"
                    >
                      <FolderOpen size={13} />
                    </button>
                    <button
                      className={`switch tiny ${enabled ? "on" : ""}`}
                      onClick={() => toggle(mod.id, !enabled)}
                      role="switch"
                      aria-checked={enabled}
                      aria-label={`Turn on ${mod.name}`}
                      disabled={!!mod.error}
                      type="button"
                    >
                      <span />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mcp-actions-bar">
        <button className="btn ghost sm" onClick={() => void install()} disabled={installing} type="button">
          <Download size={12} /> Install from zip…
        </button>
        <button className="btn ghost sm" onClick={() => void openFolder()} type="button">
          <FolderOpen size={12} /> Open mods folder
        </button>
        <button className="btn ghost sm" onClick={() => void refreshMods()} type="button">
          <RefreshCw size={12} /> Reload
        </button>
      </div>

      <p className="mcp-hint">
        <AlertTriangle size={11} /> A mod's styles can change or hide any part of the app, including approval buttons.
        Only turn on mods you trust; an installed mod stays off until you switch it on. Scenes run sandboxed, without access to your files or commands. Mods in your
        folder reload as soon as they change, and the agent may always edit that folder.
      </p>
    </section>
  );
}
