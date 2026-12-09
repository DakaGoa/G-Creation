import { useEffect, useState } from "react";
import { AlertTriangle, Check, GitBranch, Info, Loader2, Plus, X } from "lucide-react";
import { useStore } from "@/state/store";
import { TitleBar } from "@/components/TitleBar";
import { Sidebar } from "@/components/Sidebar";
import { Home } from "@/components/Home";
import { SessionView } from "@/components/Session";
import { RightPanel } from "@/components/RightPanel";
import { CommandPalette } from "@/components/CommandPalette";
import { SettingsDialog } from "@/components/SettingsDialog";
import { ModLayer } from "@/components/ModLayer";
import type { GitStatus } from "@/types";
import { plural } from "@/lib/config";

function TabBar() {
  const { tabs, sessions, activeId, openSession, closeTab, goHome, createSession, projects, settings } = useStore();
  if (!tabs.length) return null;
  const project = projects.find((p) => p.id === settings.lastProject) ?? projects[0] ?? null;

  return (
    <div className="tabbar">
      {tabs.map((id) => {
        const session = sessions[id];
        if (!session) return null;
        return (
          <div
            key={id}
            className={`tab ${id === activeId ? "active" : ""}`}
            onClick={() => openSession(id)}
            onContextMenu={(event) => {
              event.preventDefault();
              if (session.projectPath) void window.gcreation?.menu.file({ root: session.projectPath, isDir: true });
            }}
            role="button"
            tabIndex={0}
          >
            <span className="tab-dot" />
            <span className="tab-title">{session.title}</span>
            <button
              className="tab-close"
              onClick={(e) => { e.stopPropagation(); closeTab(id); }}
              aria-label="Close tab"
              type="button"
            >
              <X size={11} />
            </button>
          </div>
        );
      })}
      <button className="tab-add" onClick={() => (project ? createSession(project.id) : goHome())} title="New session" type="button">
        <Plus size={13} />
      </button>
    </div>
  );
}

function StatusBar() {
  const { active, settings, running, info, todos } = useStore();
  const [git, setGit] = useState<GitStatus | null>(null);
  const bridge = window.gcreation!;
  const isRunning = active ? !!running[active.id] : false;

  useEffect(() => {
    if (!active) {
      setGit(null);
      return;
    }
    let cancelled = false;
    void bridge.git.status(active.projectPath).then((status) => {
      if (!cancelled) setGit(status);
    });
    return () => {
      cancelled = true;
    };
  }, [active?.id, active?.projectPath, isRunning, bridge]);

  const done = todos.filter((t) => t.status === "completed").length;

  return (
    <footer className="statusbar">
      <div className="status-left">
        <span className={`provider-state ${settings.providerHasKey ? "ok" : "warn"}`}>
          <span />
          {settings.providerHasKey ? settings.provider.label : "No provider key"}
        </span>
        {git?.repo && <span><GitBranch size={11} /> {git.branch}{git.changes.length ? ` · ${git.changes.length} changed` : ""}</span>}
        {active && todos.length > 0 && <span>{done}/{todos.length} tasks</span>}
      </div>
      <div className="status-right">
        {isRunning && <span className="working"><Loader2 size={11} className="spin" /> Agent working</span>}
        <span className="mono">{settings.provider.model}</span>
        <span className="muted">{active ? plural(active.messages.length, "message") : "Home"}</span>
        <span className="muted">v{info?.version ?? "1.0.0"}</span>
      </div>
    </footer>
  );
}

function Toasts() {
  const { toasts, dismissToast } = useStore();
  return (
    <div className="toasts">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.tone}`}>
          <span className="toast-icon">
            {toast.tone === "success" ? <Check size={13} /> : toast.tone === "error" ? <AlertTriangle size={13} /> : <Info size={13} />}
          </span>
          <div className="toast-copy">
            <strong>{toast.title}</strong>
            {toast.detail && <span>{toast.detail}</span>}
          </div>
          <button className="icon-btn tiny" onClick={() => dismissToast(toast.id)} aria-label="Dismiss" type="button">
            <X size={11} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function App() {
  const {
    ready, active, setPalette, createSession, projects, settings, setSidebarOpen, sidebarOpen,
    toggleRight, setSettingsOpen, running, stop, send,
  } = useStore();

  useEffect(() => {
    const project = () => projects.find((p) => p.id === settings.lastProject) ?? projects[0] ?? null;

    const handler = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPalette(true);
      } else if (mod && event.key.toLowerCase() === "n") {
        event.preventDefault();
        const target = project();
        if (target) createSession(target.id);
      } else if (mod && event.key.toLowerCase() === "b") {
        event.preventDefault();
        setSidebarOpen(!sidebarOpen);
      } else if (mod && event.key.toLowerCase() === "j") {
        event.preventDefault();
        toggleRight();
      } else if (mod && event.key === ",") {
        event.preventDefault();
        setSettingsOpen(true);
      } else if (mod && event.key.toLowerCase() === "l") {
        event.preventDefault();
        window.dispatchEvent(new Event("gcreation:focus-composer"));
      } else if (event.key === "Escape" && !event.defaultPrevented) {
        if (active && running[active.id]) void stop(active.id);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [active, createSession, projects, running, setPalette, setSettingsOpen, setSidebarOpen, settings.lastProject, sidebarOpen, stop, toggleRight]);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      const detail = (event as CustomEvent<{ sessionId: string; text: string }>).detail;
      if (detail) void send(detail.sessionId, detail.text);
    };
    window.addEventListener("gcreation:prompt", onPrompt);
    return () => window.removeEventListener("gcreation:prompt", onPrompt);
  }, [send]);

  if (!ready) {
    return (
      <div className="boot">
        <div className="boot-mark">G</div>
        <span>Starting G-Creation…</span>
      </div>
    );
  }

  return (
    <>
    <ModLayer />
    <div className="app">
      <TitleBar />
      <div className="app-body">
        <Sidebar />
        <main className="workspace">
          <TabBar />
          <div className="workspace-content">
            {active ? <SessionView /> : <Home />}
          </div>
        </main>
        <RightPanel />
      </div>
      <StatusBar />
      <CommandPalette />
      <SettingsDialog />
      <Toasts />
    </div>
    </>
  );
}
