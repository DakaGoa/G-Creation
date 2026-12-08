import { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive, Command, Download, FileText, FolderPlus, Keyboard, Plus, RefreshCw, Search,
  Settings as SettingsIcon, Sparkles, SquareTerminal, Sun, PanelRight, ListTodo,
} from "lucide-react";
import { useStore } from "@/state/store";

type Item = { id: string; label: string; hint?: string; group: string; icon: typeof Command; run: () => void | Promise<void> };

export function CommandPalette() {
  const {
    palette, setPalette, sessions, order, openSession, createSession, projects, settings, addProject,
    setSettingsOpen, updateSettings, setRightTab, toggleRight, searchFiles, fileMatches, active,
    openPath, exportSession, activeId, goHome,
  } = useStore();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const project = projects.find((p) => p.id === settings.lastProject) ?? projects[0] ?? null;

  useEffect(() => {
    if (!palette) return;
    setQuery("");
    setIndex(0);
    setTimeout(() => inputRef.current?.focus(), 20);
  }, [palette]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (palette && activeId) void searchFiles(query);
    }, 120);
    return () => clearTimeout(timer);
  }, [query, palette, activeId, searchFiles]);

  const items = useMemo<Item[]>(() => {
    const commands: Item[] = [
      project && { id: "new-session", label: "New session", hint: "Ctrl N", group: "Actions", icon: Plus, run: () => createSession(project.id) },
      { id: "new-tab-home", label: "Go to home", group: "Actions", icon: Sparkles, run: () => goHome() },
      { id: "settings", label: "Open settings", hint: "Ctrl ,", group: "Actions", icon: SettingsIcon, run: () => setSettingsOpen(true) },
      { id: "open-folder", label: "Open a project folder", group: "Actions", icon: FolderPlus, run: () => void addProject() },
      { id: "toggle-files", label: "Toggle file panel", hint: "Ctrl J", group: "Actions", icon: PanelRight, run: () => toggleRight() },
      { id: "review", label: "Review changes", group: "Actions", icon: ListTodo, run: () => { setRightTab("review"); } },
      { id: "toggle-accept", label: settings.autoAccept ? "Disable auto-accept" : "Enable auto-accept", group: "Actions", icon: Archive, run: () => void updateSettings({ autoAccept: !settings.autoAccept }) },
      { id: "theme", label: settings.theme === "dark" ? "Switch to light theme" : "Switch to dark theme", group: "Actions", icon: Sun, run: () => void updateSettings({ theme: settings.theme === "dark" ? "light" : "dark" }) },
      { id: "reload", label: "Reload workspace", group: "Actions", icon: RefreshCw, run: () => window.location.reload() },
      { id: "shortcuts", label: "Keyboard shortcuts", group: "Actions", icon: Keyboard, run: () => setSettingsOpen(true, "shortcuts") },
      activeId && { id: "export", label: "Export current session", group: "Actions", icon: Download, run: () => void exportSession(activeId) },
      { id: "shell", label: "Open a shell prompt", group: "Actions", icon: SquareTerminal, run: () => window.dispatchEvent(new Event("gcreation:focus-composer")) },
    ].filter(Boolean) as Item[];

    const sessionItems: Item[] = order
      .map((id) => sessions[id])
      .filter((s) => s && !s.archived)
      .slice(0, 30)
      .map((s) => ({
        id: `session-${s.id}`,
        label: s.title,
        hint: s.projectPath,
        group: "Sessions",
        icon: FileText,
        run: () => openSession(s.id),
      }));

    const fileItems: Item[] = active
      ? fileMatches.slice(0, 12).map((file) => ({
          id: `file-${file}`,
          label: file,
          group: "Files",
          icon: FileText,
          run: () => void openPath(file),
        }))
      : [];

    const all = [...commands, ...sessionItems, ...fileItems];
    const q = query.toLowerCase().replace(/^[>#@]/, "").trim();
    if (!q) return all.filter((i) => i.id !== "theme").slice(0, 14);
    return all
      .filter((item) => item.label.toLowerCase().includes(q) || item.group.toLowerCase().includes(q))
      .slice(0, 20);
  }, [
    project, settings, active, fileMatches, query, order, sessions, activeId, createSession, goHome,
    setSettingsOpen, addProject, toggleRight, setRightTab, updateSettings, exportSession, openSession, openPath,
  ]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  if (!palette) return null;

  const grouped = items.reduce<Record<string, Item[]>>((acc, item) => {
    (acc[item.group] ||= []).push(item);
    return acc;
  }, {});

  let flatIndex = -1;

  return (
    <div className="modal-backdrop palette-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setPalette(false); }}>
      <div className="palette" role="dialog" aria-label="Command palette">
        <div className="palette-input">
          <Search size={16} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((i) => Math.min(items.length - 1, i + 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
              }
              if (e.key === "Enter") {
                e.preventDefault();
                void items[index]?.run();
                setPalette(false);
              }
              if (e.key === "Escape") setPalette(false);
            }}
            placeholder="Search files, commands and sessions…"
            spellCheck={false}
          />
          <kbd>ESC</kbd>
        </div>

        <div className="palette-results" ref={scrollRef}>
          {items.length === 0 && <div className="palette-empty">No results found.</div>}
          {Object.entries(grouped).map(([group, groupItems]) => (
            <div key={group} className="palette-group">
              <div className="palette-group-label">{group}</div>
              {groupItems.map((item) => {
                flatIndex++;
                const selected = flatIndex === index;
                const Icon = item.icon;
                const currentIndex = flatIndex;
                return (
                  <button
                    key={item.id}
                    className={`palette-item ${selected ? "selected" : ""}`}
                    onMouseEnter={() => setIndex(currentIndex)}
                    onClick={() => { void item.run(); setPalette(false); }}
                    type="button"
                  >
                    <Icon size={14} />
                    <span className="palette-label">{item.label}</span>
                    {item.hint && <span className="palette-hint">{item.hint}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="palette-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
          <span><kbd>↵</kbd> run</span>
          <span><kbd>@</kbd> files</span>
        </div>
      </div>
    </div>
  );
}
