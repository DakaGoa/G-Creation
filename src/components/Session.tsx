import { useEffect, useRef, useState } from "react";
import {
  ArrowDown, Check, CircleDot, Download, FolderTree, GitBranch, ListTodo, MoreHorizontal, PanelRight,
  Trash2, X,
} from "lucide-react";
import { useStore } from "@/state/store";
import { Composer } from "@/components/Composer";
import { Message } from "@/components/Timeline";
import type { GitStatus } from "@/types";

export function SessionView() {
  const {
    active, projects, running, settings, toggleRight, setRightTab, exportSession, deleteSession,
    archiveSession, renameSession, goHome,
  } = useStore();
  const [git, setGit] = useState<GitStatus | null>(null);
  const [showTodos, setShowTodos] = useState(true);
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const bridge = window.gcreation!;

  const project = active ? projects.find((p) => p.id === active.projectId) : null;
  const isRunning = active ? !!running[active.id] : false;
  const done = active?.todos.filter((t) => t.status === "completed").length ?? 0;
  const total = active?.todos.length ?? 0;

  const projectPath = active?.projectPath;
  useEffect(() => {
    followRef.current = true;
    if (!projectPath) return;
    let cancelled = false;
    void bridge.git.status(projectPath).then((status) => {
      if (!cancelled) setGit(status);
    });
    return () => {
      cancelled = true;
    };
  }, [projectPath, isRunning, bridge]);

  useEffect(() => {
    if (!followRef.current) return;
    endRef.current?.scrollIntoView({ block: "end" });
  }, [active?.messages, isRunning]);

  if (!active) return null;

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    followRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  };

  return (
    <div className="session">
      <header className="session-header">
        <div className="session-heading">
          <div className="crumb">
            <button className="crumb-project" onClick={goHome} type="button">{project?.name ?? "Project"}</button>
            <span className="crumb-sep">/</span>
            {renaming === active.id ? (
              <input
                className="title-input"
                autoFocus
                defaultValue={active.title}
                onBlur={(e) => { renameSession(active.id, e.target.value); setRenaming(null); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { renameSession(active.id, e.currentTarget.value); setRenaming(null); }
                  if (e.key === "Escape") setRenaming(null);
                }}
              />
            ) : (
              <button className="crumb-title" onDoubleClick={() => setRenaming(active.id)} onClick={() => setRenaming(active.id)} type="button">
                {active.title}
              </button>
            )}
            {isRunning && <span className="live-badge"><span /> live</span>}
          </div>
          <div className="session-meta">
            <span className="meta-chip mono" title={active.projectPath}>{active.projectPath}</span>
            {git?.repo && (
              <button
                className="meta-chip"
                onClick={() => { setRightTab("review"); if (!settings.showRightPanel) toggleRight(); }}
                type="button"
              >
                <GitBranch size={12} /> {git.branch}
                {git.changes.length > 0 && <em>{git.changes.length}</em>}
              </button>
            )}
            {!git?.repo && git && <span className="meta-chip muted"><GitBranch size={12} /> No git repository</span>}
          </div>
        </div>

        <div className="session-actions">
          <button
            className={`btn ghost sm ${settings.showRightPanel ? "is-on" : ""}`}
            onClick={() => { setRightTab("files"); toggleRight(); }}
            type="button"
          >
            <FolderTree size={14} /> Files
          </button>
          <button
            className={`btn ghost sm ${settings.showRightPanel ? "is-on" : ""}`}
            onClick={() => { setRightTab("review"); toggleRight(); }}
            type="button"
          >
            <PanelRight size={14} /> Review
            {git && git.changes.length > 0 && <span className="count">{git.changes.length}</span>}
          </button>
          <div className="more-wrap">
            <button className="icon-btn" onClick={() => setMenu(!menu)} aria-label="Session actions" type="button">
              <MoreHorizontal size={15} />
            </button>
            {menu && (
              <>
                <div className="menu-backdrop" onClick={() => setMenu(false)} />
                <div className="menu align-right">
                  <button onClick={() => { void exportSession(active.id); setMenu(false); }} type="button"><Download size={13} /> Export session</button>
                  <button onClick={() => { archiveSession(active.id, true); setMenu(false); }} type="button"><X size={13} /> Archive session</button>
                  <span className="menu-sep" />
                  <button className="danger" onClick={() => { deleteSession(active.id); setMenu(false); }} type="button"><Trash2 size={13} /> Delete session</button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {total > 0 && (
        <div className={`todo-panel ${showTodos ? "open" : ""}`}>
          <button className="todo-head" onClick={() => setShowTodos(!showTodos)} type="button">
            <ListTodo size={13} />
            <span>{done} of {total} complete</span>
            <div className="todo-progress"><span style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
          </button>
          {showTodos && (
            <ul className="todo-list">
              {active.todos.map((todo, index) => (
                <li key={index} className={todo.status}>
                  {todo.status === "completed" ? <Check size={12} /> : todo.status === "in_progress" ? <CircleDot size={12} /> : <span className="todo-dot" />}
                  {todo.content}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="session-scroll" ref={scrollRef} onScroll={onScroll}>
        <div className="timeline">
          {active.messages.length === 0 ? (
            <div className="session-empty">
              <span className="empty-mark">G</span>
              <h2>Session ready</h2>
              <p>
                G-Creation can read this repository, propose edits, run your scripts and review the diff — all on this machine.
              </p>
              <div className="empty-hints">
                <span><kbd>@</kbd> reference a file</span>
                <span><kbd>/</kbd> commands</span>
                <span><kbd>Ctrl K</kbd> palette</span>
              </div>
            </div>
          ) : (
            active.messages.map((message) => <Message key={message.id} message={message} />)
          )}
          <div ref={endRef} className="scroll-anchor" />
        </div>
      </div>

      {!followRef.current && (
        <button className="jump-latest" onClick={() => { followRef.current = true; endRef.current?.scrollIntoView({ behavior: "smooth" }); }} type="button">
          <ArrowDown size={13} /> Jump to latest
        </button>
      )}

      <div className="composer-dock">
        <Composer variant="session" />
      </div>
    </div>
  );
}
