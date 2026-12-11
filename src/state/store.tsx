import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type {
  AgentEvent, ApprovalDecision, ChatMessage, Checkpoint, McpServerConfig, McpServerState, Project, Session, SessionMatch,
  Settings, Skill, Todo, ToolCall, UpdateStatus,
} from "@/types";
import { DEFAULT_SETTINGS, getBridge } from "@/lib/config";
import { sentEntryIndex } from "@/lib/transcript";

export type QueuedPrompt = {
  id: string;
  text: string;
  mode: "prompt" | "shell";
  attachments: { name: string; path: string; size: number }[];
  images?: { name: string; dataUrl: string }[];
};
export type OpenFile = { path: string; content: string; language: string; lines: number; dirty: boolean };
export type Toast = { id: string; title: string; detail?: string; tone: "info" | "success" | "error" };
export type RightTab = "files" | "review";
export type ContextUsage = { tokens: number; budget: number; dropped: number; trimmed: number };
export type ImageAttachment = { name: string; dataUrl: string };

type StartOptions = {
  mode?: "prompt" | "shell";
  attachments?: { name: string; path: string; size: number }[];
  images?: ImageAttachment[];
  context?: string;
};

type Value = {
  ready: boolean;
  info: { version: string; platform: string; dataPath: string; home: string; rescued?: string[] } | null;
  settings: Settings;
  projects: Project[];
  sessions: Record<string, Session>;
  order: string[];
  tabs: string[];
  activeId: string | null;
  active: Session | null;
  running: Record<string, boolean>;
  queue: Record<string, QueuedPrompt[]>;
  openFile: OpenFile | null;
  rightTab: RightTab;
  showRight: boolean;
  palette: boolean;
  settingsOpen: boolean;
  settingsSection: string;
  fileQuery: string;
  fileMatches: string[];
  toasts: Toast[];
  sidebarOpen: boolean;
  createSession: (projectId: string) => Session | null;
  openSession: (id: string) => void;
  closeTab: (id: string) => void;
  goHome: () => void;
  renameSession: (id: string, title: string) => void;
  deleteSession: (id: string) => void;
  togglePin: (id: string) => void;
  archiveSession: (id: string, archived: boolean) => void;
  send: (id: string, text: string, opts?: StartOptions) => Promise<void>;
  stop: (id: string) => Promise<void>;
  respond: (id: string, decision: ApprovalDecision) => Promise<void>;
  editQueued: (sessionId: string, queueId: string, remove: boolean) => void;
  /** Without a path the user picks a folder. */
  addProject: (dirPath?: string) => Promise<void>;
  removeProject: (id: string) => Promise<void>;
  setProject: (id: string) => void;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  updateProvider: (patch: Partial<Settings["provider"]> & { apiKey?: string }) => Promise<void>;
  clearKey: () => Promise<void>;
  removeCustomProvider: (id: string) => Promise<void>;
  addTrustedFolder: () => Promise<void>;
  removeTrustedFolder: (dir: string) => Promise<void>;
  testProvider: (patch: Partial<Settings["provider"]> & { apiKey?: string }) => Promise<{ ok: boolean; message: string; models?: string[] }>;
  openPath: (path: string) => Promise<void>;
  saveFile: () => Promise<void>;
  closeFile: () => void;
  setRightTab: (tab: RightTab) => void;
  toggleRight: () => void;
  setPalette: (open: boolean) => void;
  setSettingsOpen: (open: boolean, section?: string) => void;
  setSettingsSection: (section: string) => void;
  setSidebarOpen: (open: boolean) => void;
  toast: (title: string, detail?: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: string) => void;
  searchFiles: (query: string) => Promise<void>;
  exportSession: (id: string) => Promise<void>;
  todos: Todo[];
  detectFreellm: () => Promise<{ available: boolean; port: number | null; baseUrl: string; version: string | null }>;
  loadModels: (patch: { baseUrl: string; apiKey?: string }) => Promise<{ ok: boolean; message: string; models: string[] }>;
  mcp: McpServerState[];
  saveMcp: (server: Partial<McpServerConfig>) => Promise<void>;
  removeMcp: (id: string) => Promise<void>;
  toggleMcp: (id: string, enabled: boolean) => Promise<void>;
  reconnectMcp: (id: string) => Promise<void>;
  skills: Skill[];
  skillsPath: string;
  refreshSkills: () => Promise<void>;
  createSkill: (payload: { name: string; description?: string; body?: string }) => Promise<void>;
  toggleSkill: (id: string, enabled: boolean) => Promise<void>;
  removeSkill: (id: string) => Promise<void>;
  revealPath: (target: string) => Promise<void>;
  /** How full the model's context window is, per session. */
  context: Record<string, ContextUsage>;
  /** Turns of the active session that can still be undone. */
  checkpoints: Checkpoint[];
  retry: (sessionId: string) => Promise<void>;
  /** Run an earlier message again, edited, as a new chat; the original chat stays as it is. */
  branchFrom: (sessionId: string, messageId: string, text: string) => Promise<void>;
  /** `file`: undo just that file of the turn. */
  revert: (sessionId: string, turnId: string, file?: string) => Promise<void>;
  searchSessions: (query: string) => Promise<SessionMatch[]>;
  updateStatus: UpdateStatus | null;
  checkUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;
};

const StoreContext = createContext<Value | null>(null);
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));

export function StoreProvider({ children }: { children: ReactNode }) {
  const bridge = getBridge();
  const [ready, setReady] = useState(false);
  const [info, setInfo] = useState<Value["info"]>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [projects, setProjects] = useState<Project[]>([]);
  const [sessions, setSessions] = useState<Record<string, Session>>({});
  const [order, setOrder] = useState<string[]>([]);
  const [tabs, setTabs] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [running, setRunning] = useState<Record<string, boolean>>({});
  const [queue, setQueue] = useState<Record<string, QueuedPrompt[]>>({});
  const [openFile, setOpenFile] = useState<OpenFile | null>(null);
  const [rightTab, setRightTab] = useState<RightTab>("files");
  const [showRight, setShowRight] = useState(true);
  const [palette, setPalette] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState("general");
  const [fileQuery, setFileQuery] = useState("");
  const [fileMatches, setFileMatches] = useState<string[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mcp, setMcp] = useState<McpServerState[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [context, setContext] = useState<Record<string, ContextUsage>>({});
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);

  const sessionsRef = useRef(sessions);
  const settingsRef = useRef(settings);
  const queueRef = useRef(queue);
  const runningRef = useRef(running);
  const activeRef = useRef(activeId);

  useEffect(() => void (sessionsRef.current = sessions), [sessions]);
  useEffect(() => void (settingsRef.current = settings), [settings]);
  useEffect(() => void (queueRef.current = queue), [queue]);
  useEffect(() => void (runningRef.current = running), [running]);
  useEffect(() => void (activeRef.current = activeId), [activeId]);

  const toast = useCallback((title: string, detail?: string, tone: Toast["tone"] = "info", ms = 5200) => {
    const id = uid();
    setToasts((list) => [...list.slice(-3), { id, title, detail, tone }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), ms);
  }, []);

  const persist = useCallback(
    (session: Session) => {
      void bridge.sessions.save(session).catch(() => toast("Could not save this session", undefined, "error"));
    },
    [bridge, toast],
  );

  const updateSession = useCallback((id: string, mutate: (session: Session) => Session) => {
    const current = sessionsRef.current[id];
    if (!current) return;
    const next = mutate({ ...current });
    sessionsRef.current = { ...sessionsRef.current, [id]: next };
    setSessions(sessionsRef.current);
  }, []);

  /* ------------------------------ bootstrap ------------------------------ */

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [conf, projectList, sessionList, meta, mcpList] = await Promise.all([
        bridge.settings.get(),
        bridge.projects.list(),
        bridge.sessions.list(),
        bridge.info(),
        bridge.mcp.list(),
      ]);
      setMcp(mcpList);
      if (cancelled) return;
      const sorted = [...sessionList].sort((a, b) => b.updatedAt - a.updatedAt);
      const map: Record<string, Session> = {};
      for (const s of sorted) map[s.id] = s;
      setSettings(conf);
      setShowRight(conf.showRightPanel);
      setProjects(projectList);
      setSessions(map);
      setOrder(sorted.map((s) => s.id));
      setInfo(meta);
      setReady(true);
      if (meta.rescued?.length) {
        toast(
          "Some saved data could not be read",
          `It was kept, not deleted: ${meta.rescued.join(", ")}. Everything else loaded normally.`,
          "error",
          30_000,
        );
      }
    })().catch((error) => {
      toast("G-Creation could not start", error?.message, "error");
    });
    const unsubscribe = bridge.mcp.onUpdate((servers) => setMcp(servers));
    // Sessions changed from the phone arrive as full snapshots.
    const unsubscribeSync = bridge.sessions.onSync((session) => {
      if (!session?.id) return;
      sessionsRef.current = { ...sessionsRef.current, [session.id]: session };
      setSessions(sessionsRef.current);
      setOrder((prev) => (prev.includes(session.id) ? prev : [session.id, ...prev]));
    });
    return () => {
      cancelled = true;
      unsubscribe();
      unsubscribeSync();
    };
  }, [bridge, toast]);

  /* ------------------------------ theme ------------------------------ */

  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const resolved =
        settings.theme === "system"
          ? window.matchMedia("(prefers-color-scheme: light)").matches
            ? "light"
            : "dark"
          : settings.theme;
      root.dataset.theme = resolved;
      root.dataset.accent = settings.accent;
      root.dataset.density = settings.density;
      root.style.setProperty("--font-size-base", `${settings.fontSize}px`);
    };
    apply();
    const media = window.matchMedia("(prefers-color-scheme: light)");
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [settings.theme, settings.accent, settings.fontSize, settings.density]);

  /* ------------------------------ sessions ------------------------------ */

  const openSession = useCallback((id: string) => {
    setTabs((prev) => (prev.includes(id) ? prev : [...prev.slice(-7), id]));
    setActiveId(id);
    setPalette(false);
    setFileQuery("");
    setFileMatches([]);
  }, []);

  const createSession = useCallback(
    (projectId: string) => {
      const project = projects.find((p) => p.id === projectId);
      if (!project) {
        toast("Choose a project first", "Add a folder to start working.", "error");
        return null;
      }
      const session: Session = {
        id: uid(),
        title: "New session",
        projectId: project.id,
        projectPath: project.path,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [],
        transcript: [],
        todos: [],
        model: settings.provider.model,
      };
      sessionsRef.current = { ...sessionsRef.current, [session.id]: session };
      setSessions(sessionsRef.current);
      setOrder((prev) => [session.id, ...prev]);
      openSession(session.id);
      void bridge.sessions.save(session);
      void bridge.settings.set({ lastProject: project.id });
      return session;
    },
    [projects, settings.provider.model, bridge, openSession, toast],
  );

  const closeTab = useCallback(
    (id: string) => {
      setTabs((prev) => {
        const next = prev.filter((t) => t !== id);
        if (activeRef.current === id) setActiveId(next[next.length - 1] ?? null);
        return next;
      });
    },
    [],
  );

  const goHome = useCallback(() => {
    setActiveId(null);
  }, []);

  const renameSession = useCallback(
    (id: string, title: string) => {
      const clean = title.trim() || "Untitled session";
      updateSession(id, (s) => ({ ...s, title: clean }));
      const current = sessionsRef.current[id];
      if (current) persist({ ...current, title: clean });
    },
    [persist, updateSession],
  );

  const deleteSession = useCallback(
    (id: string) => {
      void bridge.sessions.remove(id);
      setSessions((prev) => {
        const next = { ...prev };
        delete next[id];
        sessionsRef.current = next;
        return next;
      });
      setOrder((prev) => prev.filter((s) => s !== id));
      setTabs((prev) => prev.filter((t) => t !== id));
      if (activeRef.current === id) setActiveId(null);
      toast("Session deleted", undefined, "info");
    },
    [bridge, toast],
  );

  const togglePin = useCallback(
    (id: string) => {
      const pinned = !sessionsRef.current[id]?.pinned;
      updateSession(id, (s) => ({ ...s, pinned }));
      const current = sessionsRef.current[id];
      if (current) persist({ ...current, pinned });
    },
    [persist, updateSession],
  );

  const archiveSession = useCallback(
    (id: string, archived: boolean) => {
      updateSession(id, (s) => ({ ...s, archived }));
      const current = sessionsRef.current[id];
      if (current) persist({ ...current, archived });
      if (archived) {
        setTabs((prev) => prev.filter((t) => t !== id));
        if (activeRef.current === id) setActiveId(null);
      }
    },
    [persist, updateSession],
  );

  /* ------------------------------ agent events ------------------------------ */

  const appendAssistantBlock = (sessionId: string, mutate: (msg: ChatMessage) => ChatMessage) => {
    updateSession(sessionId, (s) => {
      const messages = [...s.messages];
      let index = -1;
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === "assistant") {
          index = i;
          break;
        }
      }
      if (index === -1) return s;
      messages[index] = mutate({ ...messages[index], blocks: [...messages[index].blocks] });
      return { ...s, messages, updatedAt: Date.now() };
    });
  };

  const handleEvent = useCallback(
    (sessionId: string, event: AgentEvent) => {
      if (event.type === "text") {
        appendAssistantBlock(sessionId, (msg) => {
          const blocks = [...msg.blocks];
          const last = blocks[blocks.length - 1];
          if (last && last.kind === "text") blocks[blocks.length - 1] = { kind: "text", text: last.text + event.delta };
          else blocks.push({ kind: "text", text: event.delta });
          return { ...msg, blocks };
        });
        return;
      }
      if (event.type === "reasoning") {
        appendAssistantBlock(sessionId, (msg) => {
          const blocks = [...msg.blocks];
          const last = blocks[blocks.length - 1];
          if (last && last.kind === "reasoning") blocks[blocks.length - 1] = { kind: "reasoning", text: last.text + event.delta };
          else blocks.push({ kind: "reasoning", text: event.delta });
          return { ...msg, blocks };
        });
        return;
      }
      if (event.type === "tool") {
        appendAssistantBlock(sessionId, (msg) => {
          const blocks = [...msg.blocks];
          let toolsBlock = blocks[blocks.length - 1];
          if (!toolsBlock || toolsBlock.kind !== "tools") {
            toolsBlock = { kind: "tools", tools: [] };
            blocks.push(toolsBlock);
          }
          const tools = [...(toolsBlock as { kind: "tools"; tools: ToolCall[] }).tools];
          const idx = tools.findIndex((t) => t.id === event.id);
          const patch: Partial<ToolCall> = {};
          if (event.phase === "start" || event.phase === "awaiting") {
            patch.status = event.phase === "awaiting" ? "awaiting" : "running";
            patch.args = event.args || {};
            if (event.meta) patch.meta = event.meta; // the diff an approval would allow
          }
          if (event.phase === "output") patch.output = (idx >= 0 ? tools[idx].output || "" : "") + (event.chunk || "");
          if (event.phase === "end") {
            patch.status = event.ok ? "ok" : "error";
            patch.result = event.result;
            patch.meta = event.meta;
          }
          if (idx >= 0) tools[idx] = { ...tools[idx], ...patch, name: event.name, args: tools[idx].args || event.args || {} };
          else tools.push({ id: event.id, name: event.name, args: event.args || {}, status: patch.status || "running", ...patch });
          blocks[blocks.length - 1] = { kind: "tools", tools };
          return { ...msg, blocks };
        });
        return;
      }
      if (event.type === "todos") {
        updateSession(sessionId, (s) => ({ ...s, todos: event.todos }));
        return;
      }
      if (event.type === "usage") {
        appendAssistantBlock(sessionId, (msg) => ({ ...msg, usage: event.usage }));
        return;
      }
      if (event.type === "route") {
        appendAssistantBlock(sessionId, (msg) => ({ ...msg, route: event.route }));
        return;
      }
      if (event.type === "transcript") {
        updateSession(sessionId, (s) => ({ ...s, transcript: event.transcript }));
        return;
      }
      if (event.type === "notice") {
        toast(event.message, undefined, "info");
        return;
      }
      if (event.type === "context") {
        const usage = { tokens: event.tokens, budget: event.budget, dropped: event.dropped, trimmed: event.trimmed };
        setContext((prev) => ({ ...prev, [sessionId]: usage }));
        // Saved with the chat, so the meter shows as soon as it is opened again.
        updateSession(sessionId, (s) => ({ ...s, context: usage }));
        return;
      }
      if (event.type === "cost") {
        appendAssistantBlock(sessionId, (msg) => ({ ...msg, cost: event.cost }));
        return;
      }
      if (event.type === "stepLimit") {
        appendAssistantBlock(sessionId, (msg) => ({
          ...msg,
          error: `The agent stopped after ${event.steps} steps and may not have finished. Send "keep going" to continue.`,
        }));
        toast("Step limit reached", "The agent may not have finished this task.", "error");
        return;
      }
      if (event.type === "error") {
        appendAssistantBlock(sessionId, (msg) => ({ ...msg, error: event.message }));
        toast("The agent stopped", event.message, "error");
        return;
      }
      if (event.type === "done") {
        appendAssistantBlock(sessionId, (msg) => ({
          ...msg,
          durationMs: Date.now() - msg.createdAt,
          blocks: msg.blocks.filter((b) => !(b.kind === "text" && !b.text.trim())),
        }));
        return;
      }
      if (event.type === "finished") {
        setRunning((prev) => ({ ...prev, [sessionId]: false }));
        const session = sessionsRef.current[sessionId];
        if (session) persist(session);
        const pending = queueRef.current[sessionId];
        if (pending?.length) {
          const next = pending[0];
          setQueue((prev) => ({ ...prev, [sessionId]: (prev[sessionId] || []).slice(1) }));
          setTimeout(() => void startRef.current?.(sessionId, next.text, { mode: next.mode, attachments: next.attachments, images: next.images }), 220);
        }
      }
    },
    [persist, toast, updateSession],
  );

  useEffect(() => bridge.agent.onEvent(({ sessionId, event }) => handleEvent(sessionId, event)), [bridge, handleEvent]);

  /* --------------------------- checkpoints ---------------------------- */

  const loadCheckpoints = useCallback(
    async (sessionId: string) => {
      try {
        setCheckpoints(await bridge.agent.checkpoints(sessionId));
      } catch {
        setCheckpoints([]);
      }
    },
    [bridge],
  );

  useEffect(() => {
    if (activeId) void loadCheckpoints(activeId);
    else setCheckpoints([]);
  }, [activeId, loadCheckpoints]);

  useEffect(
    () => bridge.agent.onCheckpoints(({ sessionId }) => void loadCheckpoints(sessionId)),
    [bridge, loadCheckpoints],
  );

  /** Undo one turn's file changes. */
  const revert = useCallback(
    async (sessionId: string, turnId: string, file?: string) => {
      const session = sessionsRef.current[sessionId];
      if (!session) return;
      try {
        const result = await bridge.agent.revert({ sessionId, turnId, root: session.projectPath, file });
        if (!result.ok) {
          toast("Could not undo that turn", result.reason, "error");
          return;
        }
        const changed = result.restored.length + result.removed.length;
        const skipped = result.skipped || [];
        toast(
          changed ? `Reverted ${changed} file${changed === 1 ? "" : "s"}` : "Nothing to revert",
          [
            ...result.restored.map((p) => `restored ${p}`),
            ...result.removed.map((p) => `removed ${p}`),
            ...skipped.map((p) => `skipped ${p} (its folder is no longer trusted)`),
          ].join(", ") || undefined,
          skipped.length ? "error" : changed ? "success" : "info",
        );
        await loadCheckpoints(sessionId);
      } catch (error: any) {
        toast("Could not undo that turn", error?.message, "error");
      }
    },
    [bridge, loadCheckpoints, toast],
  );

  const searchSessions = useCallback(
    async (query: string) => {
      if (!query.trim()) return [];
      try {
        return await bridge.sessions.search(query);
      } catch {
        return [];
      }
    },
    [bridge],
  );

  /* ------------------------------ updates ----------------------------- */

  useEffect(() => bridge.updates.onStatus(setUpdateStatus), [bridge]);

  const checkUpdate = useCallback(async () => {
    setUpdateStatus({ state: "checking" });
    try {
      setUpdateStatus(await bridge.updates.check());
    } catch (error: any) {
      setUpdateStatus({ state: "error", message: error?.message || "Could not check for updates" });
    }
  }, [bridge]);

  const installUpdate = useCallback(async () => {
    await bridge.updates.install();
  }, [bridge]);

  /* ------------------------------ sending ------------------------------ */

  const startRef = useRef<((id: string, text: string, opts?: StartOptions) => Promise<void>) | null>(null);

  const send = useCallback(
    async (id: string, text: string, opts?: StartOptions) => {
      const trimmed = text.trim();
      const attachments = opts?.attachments ?? [];
      const images = opts?.images ?? [];
      if (!trimmed && !attachments.length && !images.length) return;
      const session = sessionsRef.current[id];
      if (!session) return;

      if (runningRef.current[id]) {
        setQueue((prev) => ({
          ...prev,
          [id]: [...(prev[id] || []), { id: uid(), text: trimmed, mode: opts?.mode || "prompt", attachments, images }],
        }));
        return;
      }

      if ((opts?.mode || "prompt") === "shell") {
        const userMsg: ChatMessage = { id: uid(), role: "user", blocks: [{ kind: "text", text: `$ ${trimmed}` }], createdAt: Date.now() };
        const assistant: ChatMessage = {
          id: uid(),
          role: "assistant",
          blocks: [{ kind: "tools", tools: [{ id: uid(), name: "run_command", args: { command: trimmed }, status: "running" }] }],
          createdAt: Date.now(),
        };
        updateSession(id, (s) => ({ ...s, messages: [...s.messages, userMsg, assistant], updatedAt: Date.now() }));
        setRunning((prev) => ({ ...prev, [id]: true }));
        const res = await bridge.system.run(session.projectPath, trimmed);
        updateSession(id, (s) => {
          const messages = [...s.messages];
          const last = messages[messages.length - 1];
          if (last && last.role === "assistant" && last.blocks[0]?.kind === "tools") {
            const tool = { ...last.blocks[0].tools[0], status: res.ok ? ("ok" as const) : ("error" as const), result: res.output || "(no output)" };
            messages[messages.length - 1] = { ...last, blocks: [{ kind: "tools", tools: [tool] }], durationMs: Date.now() - last.createdAt };
          }
          return { ...s, messages, updatedAt: Date.now() };
        });
        setRunning((prev) => ({ ...prev, [id]: false }));
        const updated = sessionsRef.current[id];
        if (updated) persist(updated);
        return;
      }

      if (!settingsRef.current.providerHasKey) {
        toast("Add a model provider key", "Settings → Models → API key", "error");
        setSettingsOpen(true);
        setSettingsSection("models");
        return;
      }

      let attachmentContext = "";
      if (attachments.length) {
        const files = await Promise.all(attachments.map((a) => bridge.attachments.read(a.path)));
        attachmentContext = files
          .filter((f) => f.text)
          .map((f) => `<file name="${f.name}">\n${f.text.slice(0, 40_000)}\n</file>`)
          .join("\n\n");
      }

      const userMsg: ChatMessage = {
        id: uid(),
        role: "user",
        blocks: [{ kind: "text", text: trimmed }],
        createdAt: Date.now(),
        attachments: attachments.map((a) => ({ name: a.name, path: a.path, size: a.size })),
        ...(images.length ? { images } : {}),
      };
      const assistant: ChatMessage = { id: uid(), role: "assistant", blocks: [], createdAt: Date.now() };
      const userContent = trimmed + (attachmentContext ? `\n\n${attachmentContext}` : "");

      const nextSession: Session = {
        ...session,
        title: session.messages.length === 0 ? titleFrom(trimmed || attachments[0]?.name || images[0]?.name || "New session") : session.title,
        messages: [...session.messages, userMsg, assistant],
        transcript: [
          ...session.transcript,
          {
            role: "user",
            content: userContent + (opts?.context ? `\n\n${opts.context}` : ""),
            // The agent turns these into the provider's image parts.
            ...(images.length ? { images } : {}),
          },
        ],
        updatedAt: Date.now(),
      };

      updateSession(id, () => nextSession);
      setRunning((prev) => ({ ...prev, [id]: true }));
      void bridge.sessions.save(nextSession);

      try {
        await bridge.agent.start({ sessionId: id, session: nextSession, settings: settingsRef.current, context: "" });
      } catch (error: any) {
        setRunning((prev) => ({ ...prev, [id]: false }));
        appendAssistantBlock(id, (msg) => ({ ...msg, error: error?.message || "Could not start the agent" }));
      }
    },
    [bridge, persist, toast, updateSession],
  );

  useEffect(() => void (startRef.current = send), [send]);

  /** Run the last user message again after a failure. Declared after `send`, which it calls. */
  const retry = useCallback(
    async (sessionId: string) => {
      const session = sessionsRef.current[sessionId];
      if (!session) return;
      // Drop the failed assistant turn and the message that caused it; `send` adds the message back.
      const messages = [...session.messages];
      while (messages.length && messages[messages.length - 1].role === "assistant") messages.pop();
      const last = messages.pop();
      if (!last || last.role !== "user") {
        toast("Nothing to retry", undefined, "info");
        return;
      }
      const text = last.blocks.map((b) => (b.kind === "text" ? b.text : "")).join("").trim();
      // Cut back to before that message's transcript entry: a turn that failed mid-tool-step ends in a
      // tool call (and maybe its result), and a tool call without its answer makes the provider reject the whole request.
      const cut = session.transcript.map((entry) => entry.role).lastIndexOf("user");
      const transcript = cut >= 0 ? session.transcript.slice(0, cut) : session.transcript;
      const cleaned: Session = { ...session, messages, transcript, updatedAt: Date.now() };
      updateSession(sessionId, () => cleaned);
      void bridge.sessions.save(cleaned);
      await send(sessionId, text, { images: last.images, attachments: last.attachments });
    },
    [bridge, send, toast, updateSession],
  );

  const branchFrom = useCallback(
    async (sessionId: string, messageId: string, text: string) => {
      const session = sessionsRef.current[sessionId];
      const at = session ? session.messages.findIndex((item) => item.id === messageId) : -1;
      if (!session || at < 0 || !text.trim()) return;
      const original = session.messages[at];
      const said = (item: ChatMessage) => item.blocks.map((b) => (b.kind === "text" ? b.text : "")).join("").trim();
      const before = session.messages.slice(0, at);
      // The same message in the model's transcript: after as many earlier copies of the same text as the chat shows.
      const repeats = before.filter((item) => item.role === "user" && said(item) === said(original)).length;
      const cut = sentEntryIndex(session.transcript, said(original), repeats);
      // Not found (a chat saved without its transcript): carry the earlier messages over as plain text.
      const transcript =
        cut >= 0
          ? session.transcript.slice(0, cut)
          : before.map((item) => ({ role: item.role, content: said(item) })).filter((entry) => entry.content);
      const branch: Session = {
        ...session,
        id: uid(),
        title: `${session.title} (edited)`,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        pinned: false,
        archived: false,
        messages: before,
        transcript,
        todos: [],
        context: undefined,
      };
      sessionsRef.current = { ...sessionsRef.current, [branch.id]: branch };
      setSessions(sessionsRef.current);
      setOrder((prev) => [branch.id, ...prev]);
      openSession(branch.id);
      await bridge.sessions.save(branch);
      await send(branch.id, text, { images: original.images, attachments: original.attachments });
    },
    [bridge, openSession, send],
  );

  const stop = useCallback(
    async (id: string) => {
      await bridge.agent.stop(id);
      setRunning((prev) => ({ ...prev, [id]: false }));
      toast("Stopped", "The agent will not continue this turn.", "info");
    },
    [bridge, toast],
  );

  const respond = useCallback(
    async (id: string, decision: ApprovalDecision) => {
      if (decision === "always") {
        const next = await bridge.settings.set({ autoAccept: true });
        setSettings(next);
      }
      // Move the card out of "awaiting" right away, but never overwrite a final
      // status: the tool may already have completed by the time this runs.
      const sessionId = activeRef.current;
      if (sessionId && decision !== "deny") {
        updateSession(sessionId, (session) => ({
          ...session,
          messages: session.messages.map((message) => ({
            ...message,
            blocks: message.blocks.map((block) =>
              block.kind === "tools"
                ? {
                    ...block,
                    tools: block.tools.map((tool) =>
                      tool.id === id && tool.status === "awaiting" ? { ...tool, status: "running" as const } : tool,
                    ),
                  }
                : block,
            ),
          })),
        }));
      }
      await bridge.agent.respond(sessionId ?? "", id, decision);
      // The main process saved the site; fetch settings so the list in Settings shows it.
      if (decision === "site") setSettings(await bridge.settings.get());
    },
    [bridge, updateSession],
  );

  const editQueued = useCallback((sessionId: string, queueId: string, remove: boolean) => {
    if (!remove) return;
    setQueue((prev) => ({ ...prev, [sessionId]: (prev[sessionId] || []).filter((q) => q.id !== queueId) }));
  }, []);

  /* ------------------------------ projects & settings ------------------------------ */

  const addProject = useCallback(
    async (dirPath?: string) => {
      const project = dirPath ? await bridge.projects.add(dirPath) : await bridge.projects.pick();
      if (!project) return;
      setProjects(await bridge.projects.list());
      // The new folder is now the last project, which the home composer starts sessions in.
      setSettings(await bridge.settings.get());
      toast(`${project.name} added`, project.path, "success");
    },
    [bridge, toast],
  );

  // The quick-ask shortcut: a new chat in the last project, ready to type in.
  const quickAskRef = useRef<() => void>(() => {});
  quickAskRef.current = () => {
    const project = projects.find((item) => item.id === settingsRef.current.lastProject) ?? projects[0];
    // An empty chat in that project is reused, so pressing the shortcut again doesn't add another one.
    const empty = project && Object.values(sessionsRef.current).find((s) => s.projectId === project.id && !s.messages.length && !s.archived);
    if (empty) openSession(empty.id);
    else if (project) createSession(project.id);
    else setActiveId(null);
    setTimeout(() => window.dispatchEvent(new Event("gcreation:focus-composer")), 60);
  };
  useEffect(() => bridge.window.onQuickAsk(() => quickAskRef.current()), [bridge]);

  // Dropping onto the window: a folder opens as a project, files go to the message box.
  // Always prevented, or Electron would navigate the whole window to the dropped file.
  useEffect(() => {
    const over = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      const transfer = event.dataTransfer;
      if (!transfer?.files.length) return;
      event.preventDefault();
      const entries = Array.from(transfer.items).filter((item) => item.kind === "file");
      const files: File[] = [];
      Array.from(transfer.files).forEach((file, index) => {
        const full = bridge.attachments.pathFor(file);
        if (full && entries[index]?.webkitGetAsEntry()?.isDirectory) void addProject(full);
        else files.push(file);
      });
      if (files.length) window.dispatchEvent(new CustomEvent<File[]>("gcreation:drop-files", { detail: files }));
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [bridge, addProject]);

  const removeProject = useCallback(
    async (id: string) => {
      setProjects(await bridge.projects.remove(id));
      toast("Project removed", "Your sessions are still available.", "info");
    },
    [bridge, toast],
  );

  const setProject = useCallback((id: string) => void bridge.settings.set({ lastProject: id }), [bridge]);

  const updateSettings = useCallback(
    async (patch: Partial<Settings>) => {
      try {
        const next = await bridge.settings.set(patch);
        setSettings(next);
      } catch {
        // Bridge offline: apply settings client-side
        const root = document.documentElement;
        if (patch.theme) {
          root.dataset.theme =
            patch.theme === 'system'
              ? window.matchMedia('(prefers-color-scheme: light)').matches
                ? 'light'
                : 'dark'
              : patch.theme;
        }
        if (patch.accent) root.dataset.accent = patch.accent;
      }
      if (patch.showRightPanel !== undefined) setShowRight(patch.showRightPanel);
    },
    [bridge],
  );

  const updateProvider = useCallback(
    async (patch: Partial<Settings["provider"]> & { apiKey?: string }) => {
      const next = await bridge.settings.setProvider(patch);
      setSettings(next);
    },
    [bridge],
  );

  const clearKey = useCallback(async () => {
    setSettings(await bridge.settings.clearKey());
    toast("API key removed", undefined, "info");
  }, [bridge, toast]);

  const removeCustomProvider = useCallback(
    async (id: string) => {
      setSettings(await bridge.settings.removeCustomProvider(id));
      toast("Provider removed", undefined, "info");
    },
    [bridge, toast],
  );

  const addTrustedFolder = useCallback(async () => {
    const before = settingsRef.current.trustedFolders?.length ?? 0;
    const next = await bridge.settings.addTrustedFolder();
    setSettings(next);
    const added = next.trustedFolders?.[next.trustedFolders.length - 1];
    if ((next.trustedFolders?.length ?? 0) > before && added) toast("Folder trusted", added, "success");
  }, [bridge, toast]);

  const removeTrustedFolder = useCallback(
    async (dir: string) => {
      setSettings(await bridge.settings.removeTrustedFolder(dir));
      toast("Folder no longer trusted", dir, "info");
    },
    [bridge, toast],
  );

  const testProvider = useCallback(
    (patch: Partial<Settings["provider"]> & { apiKey?: string }) => bridge.settings.testProvider(patch),
    [bridge],
  );

  const detectFreellm = useCallback(() => bridge.freellm.detect(), [bridge]);

  const loadModels = useCallback(
    (patch: { baseUrl: string; apiKey?: string }) => bridge.provider.models(patch),
    [bridge],
  );

  const openPath = useCallback(
    async (path: string) => {
      const active = activeRef.current ? sessionsRef.current[activeRef.current] : null;
      const root = active?.projectPath;
      if (!root) return;
      try {
        const file = await bridge.fs.read(root, path);
        setOpenFile({ path: file.path, content: file.content, language: file.language, lines: file.lines, dirty: false });
        setRightTab("files");
        setShowRight(true);
      } catch (error: any) {
        toast("Could not open file", error?.message, "error");
      }
    },
    [bridge, toast],
  );

  const saveFile = useCallback(async () => {
    const active = activeRef.current ? sessionsRef.current[activeRef.current] : null;
    if (!active || !openFile) return;
    try {
      await bridge.fs.write(active.projectPath, openFile.path, openFile.content);
      setOpenFile({ ...openFile, dirty: false });
      toast("File saved", openFile.path, "success");
    } catch (error: any) {
      toast("Save failed", error?.message, "error");
    }
  }, [bridge, openFile, toast]);

  const closeFile = useCallback(() => setOpenFile(null), []);

  const toggleRight = useCallback(() => {
    setShowRight((prev) => {
      void bridge.settings.set({ showRightPanel: !prev });
      return !prev;
    });
  }, [bridge]);

  const setSettingsModal = useCallback((open: boolean, section?: string) => {
    setSettingsOpen(open);
    if (section) setSettingsSection(section);
  }, []);

  const searchFiles = useCallback(
    async (query: string) => {
      setFileQuery(query);
      const active = activeRef.current ? sessionsRef.current[activeRef.current] : null;
      if (!active) return;
      if (!query.trim()) {
        setFileMatches([]);
        return;
      }
      const res = await bridge.fs.search(active.projectPath, query);
      setFileMatches(res.files);
    },
    [bridge],
  );

  const saveMcp = useCallback(
    async (server: Partial<McpServerConfig>) => {
      try {
        const next = await bridge.mcp.save(server);
        setMcp(next);
        toast(server.id ? "MCP server updated" : "MCP server added", server.name, "success");
      } catch (error: any) {
        toast("Could not save the MCP server", error?.message, "error");
      }
    },
    [bridge, toast],
  );

  const removeMcp = useCallback(
    async (id: string) => {
      const next = await bridge.mcp.remove(id);
      setMcp(next);
      toast("MCP server removed", undefined, "info");
    },
    [bridge, toast],
  );

  const toggleMcp = useCallback(
    async (id: string, enabled: boolean) => {
      const next = await bridge.mcp.toggle(id, enabled);
      setMcp(next);
    },
    [bridge],
  );

  const reconnectMcp = useCallback(
    async (id: string) => {
      setMcp((prev) => prev.map((server) => (server.id === id ? { ...server, status: "connecting", error: null } : server)));
      const next = await bridge.mcp.reconnect(id);
      setMcp(next);
    },
    [bridge],
  );

  const exportSession = useCallback(
    async (id: string) => {
      const session = sessionsRef.current[id];
      if (!session) return;
      const file = await bridge.sessions.export(session);
      if (file) toast("Session exported", file, "success");
    },
    [bridge, toast],
  );

  const active = activeId ? sessions[activeId] || null : null;

  const skillsPath =
    active?.projectPath || projects.find((project) => project.id === settings.lastProject)?.path || projects[0]?.path || "";

  const revealPath = useCallback(
    async (target: string) => {
      if (!target) return;
      await bridge.system.reveal(target);
    },
    [bridge],
  );

  const refreshSkills = useCallback(async () => {
    if (!skillsPath) {
      setSkills([]);
      return;
    }
    try {
      setSkills(await bridge.skills.list(skillsPath));
    } catch {
      setSkills([]);
    }
  }, [bridge, skillsPath]);

  const createSkill = useCallback(
    async (payload: { name: string; description?: string; body?: string }) => {
      try {
        setSkills(await bridge.skills.create({ root: skillsPath, ...payload }));
        toast("Skill created", payload.name, "success");
      } catch (error: any) {
        toast("Could not create the skill", error?.message, "error");
      }
    },
    [bridge, skillsPath, toast],
  );

  const toggleSkill = useCallback(
    async (id: string, enabled: boolean) => {
      try {
        setSkills(await bridge.skills.toggle({ root: skillsPath, id, enabled }));
      } catch (error: any) {
        toast("Could not update the skill", error?.message, "error");
      }
    },
    [bridge, skillsPath, toast],
  );

  const removeSkill = useCallback(
    async (id: string) => {
      try {
        setSkills(await bridge.skills.remove({ root: skillsPath, id }));
        toast("Skill removed", undefined, "info");
      } catch (error: any) {
        toast("Could not remove the skill", error?.message, "error");
      }
    },
    [bridge, skillsPath, toast],
  );

  const value = useMemo<Value>(
    () => ({
      ready, info, settings, projects, sessions, order, tabs, activeId, active, running, queue, openFile,
      rightTab, showRight, palette, settingsOpen, settingsSection, fileQuery, fileMatches, toasts, sidebarOpen,
      createSession, openSession, closeTab, goHome, renameSession, deleteSession, togglePin, archiveSession,
      send, stop, respond, retry, editQueued, addProject, removeProject, setProject, updateSettings, updateProvider,
      branchFrom, clearKey, removeCustomProvider, addTrustedFolder, removeTrustedFolder, testProvider, openPath, saveFile, closeFile,
      setRightTab, toggleRight, setPalette, setSettingsOpen: setSettingsModal, setSettingsSection,
      setSidebarOpen, toast, dismissToast: (id) => setToasts((list) => list.filter((t) => t.id !== id)),
      searchFiles, exportSession, todos: active?.todos ?? [],
      detectFreellm, loadModels,
      mcp, saveMcp, removeMcp, toggleMcp, reconnectMcp,
      skills, skillsPath, refreshSkills, createSkill, toggleSkill, removeSkill, revealPath,
      context, checkpoints, revert, searchSessions, updateStatus, checkUpdate, installUpdate,
    }),
    [
      ready, info, settings, projects, sessions, order, tabs, activeId, active, running, queue, openFile,
      rightTab, showRight, palette, settingsOpen, settingsSection,       fileQuery, fileMatches, toasts, sidebarOpen,
      createSession, openSession, closeTab, goHome, renameSession, deleteSession, togglePin, archiveSession,
      send, stop, respond, retry, editQueued, addProject, removeProject, setProject, updateSettings, updateProvider,
      branchFrom, clearKey, removeCustomProvider, addTrustedFolder, removeTrustedFolder, testProvider, openPath, saveFile, closeFile, toggleRight, setSettingsModal, toast, searchFiles, exportSession,
      detectFreellm, loadModels,
      mcp, saveMcp, removeMcp, toggleMcp, reconnectMcp,
      skills, skillsPath, refreshSkills, createSkill, toggleSkill, removeSkill, revealPath,
      context, checkpoints, revert, searchSessions, updateStatus, checkUpdate, installUpdate,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used inside StoreProvider");
  return ctx;
}

function titleFrom(text: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= 52) return clean || "New session";
  return clean.slice(0, 49).trimEnd() + "…";
}
