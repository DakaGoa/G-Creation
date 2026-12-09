import { useMemo, useState } from "react";
import { ArrowUpRight, Clock3, Folder, FolderPlus, GitBranch, Sparkles, X } from "lucide-react";
import { useStore } from "@/state/store";
import { Composer } from "@/components/Composer";
import { examplePrompts, plural } from "@/lib/config";

export function Home() {
  const { projects, sessions, order, openSession, addProject, removeProject, createSession, send, settings, info } = useStore();
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  const recent = useMemo(
    () => order.map((id) => sessions[id]).filter((s) => s && !s.archived).slice(0, 6),
    [order, sessions],
  );

  const project = projects.find((p) => p.id === settings.lastProject) ?? projects[0] ?? null;

  return (
    <div className="home">
      <div className="home-inner">
        <div className="hero">
          <div className="hero-glow" />
          <span className="hero-kicker"><Sparkles size={13} /> Your local AI engineering workspace</span>
          <h1>What are we building today?</h1>
          <p className="hero-sub">
            G-Creation runs a coding agent against your project — reading files, editing code and running commands with your approval.
          </p>
        </div>

        <Composer variant="home" />

        <div className="prompt-suggestions">
          {examplePrompts.map((prompt) => (
            <button
              key={prompt}
              className="suggestion"
              type="button"
              onClick={() => {
                if (!project) return void addProject();
                const session = createSession(project.id);
                if (session) void send(session.id, prompt);
              }}
            >
              {prompt}
              <ArrowUpRight size={13} />
            </button>
          ))}
        </div>

        <section className="home-section">
          <div className="section-head">
            <h2>Projects</h2>
            <button className="ghost-btn" onClick={() => void addProject()} type="button">
              <FolderPlus size={14} /> Open folder
            </button>
          </div>
          <div className="project-grid">
            {projects.map((item) => (
              <div key={item.id} className="project-card">
                <button
                  className="project-card-main"
                  type="button"
                  onClick={() => {
                    const existing = order.map((id) => sessions[id]).find((s) => s && s.projectId === item.id && !s.archived);
                    if (existing) openSession(existing.id);
                    else createSession(item.id);
                  }}
                >
                  <span className="project-avatar">{item.name.slice(0, 2).toUpperCase()}</span>
                  <span className="project-card-meta">
                    <strong>{item.name}</strong>
                    <span className="mono">{item.path}</span>
                  </span>
                </button>
                <div className="project-card-foot">
                  <span className="muted">
                    {plural(order.map((id) => sessions[id]).filter((s) => s?.projectId === item.id).length || 0, "session")}
                  </span>
                  {pendingDelete === item.id ? (
                    <span className="confirm">
                      Remove?
                      <button onClick={() => { void removeProject(item.id); setPendingDelete(null); }} type="button">Yes</button>
                      <button onClick={() => setPendingDelete(null)} type="button">No</button>
                    </span>
                  ) : (
                    <button className="icon-btn tiny" onClick={() => setPendingDelete(item.id)} aria-label="Remove project" type="button">
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>
            ))}
            <button className="project-card add" onClick={() => void addProject()} type="button">
              <FolderPlus size={18} />
              <span>Add a project folder</span>
              <span className="muted">Your code stays on this machine</span>
            </button>
          </div>
        </section>

        <section className="home-section">
          <div className="section-head">
            <h2>Recent sessions</h2>
            {recent.length > 0 && <span className="muted">{recent.length} active</span>}
          </div>
          {recent.length === 0 ? (
            <div className="empty-card">
              <Clock3 size={17} />
              <div>
                <strong>No sessions yet</strong>
                <p>Pick a project and send a first prompt. Everything is saved locally.</p>
              </div>
            </div>
          ) : (
            <div className="recent-list">
              {recent.map((session) => (
                <button key={session.id} className="recent-row" onClick={() => openSession(session.id)} type="button">
                  <span className="recent-icon"><Folder size={14} /></span>
                  <span className="recent-main">
                    <span className="recent-title">{session.title}</span>
                    <span className="recent-meta">
                      {projects.find((p) => p.id === session.projectId)?.name ?? "Project"} · {plural(session.messages.length, "message")}
                    </span>
                  </span>
                  <span className="recent-time">{new Date(session.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        <footer className="home-foot">
          <span><GitBranch size={12} /> Local-first · your keys, your files</span>
          <span>G-Creation {info?.version ?? "1.0.0"}</span>
        </footer>
      </div>
    </div>
  );
}
