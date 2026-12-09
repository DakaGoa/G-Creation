import { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive, ArchiveRestore, ChevronDown, Download, Folder, FolderPlus, MoreHorizontal, Pencil,
  Pin, PinOff, Plus, Search, Settings, Trash2,
} from "lucide-react";
import { useStore } from "@/state/store";
import { plural } from "@/lib/config";
import type { Session } from "@/types";

function relative(timestamp: number) {
  const diff = Date.now() - timestamp;
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function groupOf(timestamp: number) {
  const now = new Date();
  const date = new Date(timestamp);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (date.getTime() >= startOfToday) return "Today";
  if (date.getTime() >= startOfToday - 86_400_000) return "Yesterday";
  if (date.getTime() >= startOfToday - 7 * 86_400_000) return "This week";
  return "Earlier";
}

export function Sidebar() {
  const {
    projects, sessions, order, activeId, running, openSession, createSession, goHome, addProject,
    renameSession, deleteSession, togglePin, archiveSession, exportSession, setSettingsOpen,
    setProject, settings, sidebarOpen, setSidebarOpen, projects: projectList, searchSessions,
  } = useStore();
  const [query, setQuery] = useState("");
  /** Sessions whose messages contain the query, with the matching snippet. */
  const [contentHits, setContentHits] = useState<Record<string, string>>({});
  const [projectMenu, setProjectMenu] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const currentProject = projects.find((p) => p.id === settings.lastProject) ?? projects[0] ?? null;

  useEffect(() => {
    if (!projectMenu && !menuFor) return;
    const close = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setProjectMenu(false);
        setMenuFor(null);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [projectMenu, menuFor]);

  // Titles filter as you type; message text is searched in the main process after a short pause.
  useEffect(() => {
    const needle = query.trim();
    if (!needle) {
      setContentHits({});
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const matches = await searchSessions(needle);
      if (!cancelled) setContentHits(Object.fromEntries(matches.filter((m) => m.snippet).map((m) => [m.id, m.snippet])));
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, searchSessions]);

  const visible = useMemo(() => {
    const list = order.map((id) => sessions[id]).filter(Boolean);
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? list.filter((s) => s.title.toLowerCase().includes(needle) || s.projectPath.toLowerCase().includes(needle) || s.id in contentHits)
      : list;
    return filtered.filter((s) => (showArchived ? s.archived : !s.archived));
  }, [order, sessions, query, showArchived, contentHits]);

  const pinned = visible.filter((s) => s.pinned);
  const rest = visible.filter((s) => !s.pinned);
  const groups = ["Today", "Yesterday", "This week", "Earlier"].map((label) => ({
    label,
    items: rest.filter((s) => groupOf(s.updatedAt) === label),
  }));

  if (!sidebarOpen) return null;

  const startNew = () => {
    if (!currentProject) {
      void addProject();
      return;
    }
    setProject(currentProject.id);
    createSession(currentProject.id);
  };

  const rowActions = (session: Session) => (
    <div className="row-menu" onClick={(event) => event.stopPropagation()}>
      <button
        className={`icon-btn tiny ${menuFor === session.id ? "is-active" : ""}`}
        onClick={() => setMenuFor(menuFor === session.id ? null : session.id)}
        aria-label="Session options"
        type="button"
      >
        <MoreHorizontal size={14} />
      </button>
      {menuFor === session.id && (
        <div className="menu" role="menu">
          <button onClick={() => { setRenaming({ id: session.id, value: session.title }); setMenuFor(null); }} type="button">
            <Pencil size={13} /> Rename
          </button>
          <button onClick={() => { togglePin(session.id); setMenuFor(null); }} type="button">
            {session.pinned ? <PinOff size={13} /> : <Pin size={13} />} {session.pinned ? "Unpin" : "Pin"}
          </button>
          <button onClick={() => { void exportSession(session.id); setMenuFor(null); }} type="button">
            <Download size={13} /> Export JSON
          </button>
          <button onClick={() => { archiveSession(session.id, !session.archived); setMenuFor(null); }} type="button">
            {session.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />} {session.archived ? "Unarchive" : "Archive"}
          </button>
          <span className="menu-sep" />
          <button className="danger" onClick={() => { deleteSession(session.id); setMenuFor(null); }} type="button">
            <Trash2 size={13} /> Delete
          </button>
        </div>
      )}
    </div>
  );

  return (
    <aside className="sidebar" ref={rootRef}>
      <div className="sidebar-top">
        <div className="project-switch">
          <button className="project-button" onClick={() => setProjectMenu(!projectMenu)} type="button">
            <span className="project-badge">{(currentProject?.name || "G").slice(0, 1).toUpperCase()}</span>
            <span className="project-meta">
              <span className="project-name">{currentProject?.name ?? "No project"}</span>
              <span className="project-path">{currentProject?.path ?? "Add a folder to begin"}</span>
            </span>
            <ChevronDown size={14} className="chev" />
          </button>
          {projectMenu && (
            <div className="menu project-menu" role="menu">
              {projectList.map((project) => (
                <button
                  key={project.id}
                  className={project.id === currentProject?.id ? "selected" : ""}
                  onClick={() => { setProject(project.id); setProjectMenu(false); }}
                  type="button"
                >
                  <Folder size={13} />
                  <span className="grow">{project.name}</span>
                </button>
              ))}
              <span className="menu-sep" />
              <button onClick={() => { setProjectMenu(false); void addProject(); }} type="button">
                <FolderPlus size={13} /> Open folder…
              </button>
            </div>
          )}
        </div>

        <button className="new-session" onClick={startNew} type="button">
          <Plus size={15} />
          <span>New session</span>
          <kbd>Ctrl N</kbd>
        </button>

        <div className="sidebar-search">
          <Search size={14} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search sessions" spellCheck={false} />
          {query && <button className="clear-search" onClick={() => setQuery("")} type="button">×</button>}
        </div>
      </div>

      <div className="session-list">
        <button className={`home-row ${activeId === null ? "active" : ""}`} onClick={goHome} type="button">
          <span className="dot" /> Home
        </button>

        {pinned.length > 0 && (
          <div className="session-group">
            <div className="group-label">Pinned</div>
            {pinned.map((session) => renderRow(session))}
          </div>
        )}

        {groups.map(
          (group) =>
            group.items.length > 0 && (
              <div className="session-group" key={group.label}>
                <div className="group-label">{group.label}</div>
                {group.items.map((session) => renderRow(session))}
              </div>
            ),
        )}

        {visible.length === 0 && (
          <div className="empty-sessions">
            <p>{query ? "No sessions match that search." : "Nothing here yet."}</p>
            <span>Start a session to see it here.</span>
          </div>
        )}

        <button className="archived-toggle" onClick={() => setShowArchived(!showArchived)} type="button">
          <Archive size={13} /> {showArchived ? "Hide archived" : "Show archived"}
        </button>
      </div>

      <div className="sidebar-footer">
        <button className="footer-btn" onClick={() => setSettingsOpen(true)} type="button">
          <Settings size={14} /> Settings
        </button>
        <button className="icon-btn subtle" onClick={() => setSidebarOpen(false)} title="Hide sidebar" type="button">
          <ChevronDown size={14} className="rotate-90" />
        </button>
      </div>
    </aside>
  );

  function renderRow(session: Session) {
    const isRunning = running[session.id];
    return (
      <div
        key={session.id}
        className={`session-row ${session.id === activeId ? "active" : ""}`}
        onClick={() => openSession(session.id)}
        onDoubleClick={() => setRenaming({ id: session.id, value: session.title })}
        role="button"
        tabIndex={0}
      >
        <span className={`status-dot ${isRunning ? "running" : ""}`} />
        <div className="session-info">
          {renaming?.id === session.id ? (
            <input
              className="rename-input"
              autoFocus
              value={renaming.value}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setRenaming({ id: session.id, value: e.target.value })}
              onBlur={() => { renameSession(session.id, renaming.value); setRenaming(null); }}
              onKeyDown={(e) => {
                if (e.key === "Enter") { renameSession(session.id, renaming.value); setRenaming(null); }
                if (e.key === "Escape") setRenaming(null);
              }}
            />
          ) : (
            <span className="session-title">{session.title}</span>
          )}
          {query.trim() && contentHits[session.id] ? (
            <span className="session-sub" title={contentHits[session.id]}>…{contentHits[session.id].trim()}…</span>
          ) : (
            <span className="session-sub">{session.messages.length ? plural(session.messages.length, "message") : "Empty"} · {relative(session.updatedAt)}</span>
          )}
        </div>
        {rowActions(session)}
      </div>
    );
  }
}
