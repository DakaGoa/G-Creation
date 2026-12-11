export type Role = "user" | "assistant" | "tool" | "system";

export type Provider = {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
};

export type CustomProvider = {
  id: string;
  label: string;
  baseUrl: string;
  /** Default model offered when this provider is selected. */
  model: string;
};

export type CustomModel = {
  id: string;
  /** Shown in the picker; falls back to the model id. */
  label: string;
  /** Model id sent to the provider. */
  model: string;
  /** Endpoint this model lives on. */
  baseUrl: string;
};

export type Settings = {
  theme: "dark" | "light" | "paper" | "cream" | "nebula" | "solar" | "system";
  accent: "violet" | "emerald" | "amber" | "sky" | "rose" | "orange";
  fontSize: number;
  density: "comfortable" | "compact";
  autoAccept: boolean;
  showRightPanel: boolean;
  provider: Provider;
  providerHasKey: boolean;
  /** Provider ids with an encrypted key already stored. */
  providerKeyIds?: string[];
  recentModels: string[];
  /** Models the user pinned by hand, offered next to the provider's own list. */
  customModels?: CustomModel[];
  /** Endpoints the user added by hand, shown next to the built-in presets. */
  customProviders?: CustomProvider[];
  lastProject: string | null;
  /** Skill ids the user switched off, e.g. "project:release-notes". */
  disabledSkills?: string[];
  /** Folders outside the project that the agent may also read and edit. */
  trustedFolders?: string[];
  /** Hosts the agent may fetch pages from without asking. */
  allowedSites?: string[];
  /** Ids of the mods that are on, in the order their styles apply. */
  mods?: string[];
  /** Per project path: a command that checks the agent's work after each turn, e.g. "npm test". "" = none. */
  checkCommands?: Record<string, string>;
  /** Closing the window hides it in the tray instead of quitting. */
  closeToTray?: boolean;
  /** Global shortcut that brings the app up with a new chat, in Electron accelerator form; "" turns it off. */
  quickAskKey?: string;
  /** Read-only: another program already owns quickAskKey. */
  quickAskTaken?: boolean;
};

export type Project = {
  id: string;
  name: string;
  path: string;
  color: string;
  createdAt: number;
};

export type Todo = { content: string; status: "pending" | "in_progress" | "completed" };

export type ToolCall = {
  id: string;
  name: string;
  args: Record<string, any>;
  status: "awaiting" | "running" | "ok" | "error";
  result?: string;
  output?: string;
  meta?: { path?: string; before?: string; after?: string; created?: boolean; hits?: number; server?: string; tool?: string; skill?: string; resource?: string; items?: string[] };
};

export type MessageBlock =
  | { kind: "text"; text: string }
  | { kind: "reasoning"; text: string }
  | { kind: "tools"; tools: ToolCall[] };

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  blocks: MessageBlock[];
  createdAt: number;
  attachments?: { name: string; size: number; path: string }[];
  /** Pictures sent with this message, kept as data URLs. */
  images?: { name: string; dataUrl: string }[];
  error?: string;
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  /** What this message cost in USD, or null when the model has no known price. */
  cost?: number | null;
  /** Which upstream provider/model answered when a gateway routed the request. */
  route?: { via?: string; model?: string };
  durationMs?: number;
};

export type Session = {
  id: string;
  title: string;
  projectId: string;
  projectPath: string;
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
  archived?: boolean;
  messages: ChatMessage[];
  transcript: any[];
  todos: Todo[];
  model?: string;
  /** How full the context was at the last turn, for the meter under the message box. */
  context?: { tokens: number; budget: number; dropped: number; trimmed: number };
};

export type FileNode = {
  name: string;
  path: string;
  type: "dir" | "file";
  size: number;
  children?: FileNode[];
};

export type GitChange = { status: string; path: string };
export type GitStatus = { repo: boolean; branch: string | null; changes: GitChange[]; diffStat: string };

export type GitHubState = {
  connected: boolean;
  login: string;
  name: string;
  avatarUrl: string;
  source: string;
};

export type GitHubRepo = {
  id: number;
  fullName: string;
  name: string;
  owner: string;
  private: boolean;
  description: string;
  language: string;
  stars: number;
  updatedAt: string;
  defaultBranch: string;
  cloneUrl: string;
  archived: boolean;
};

export type GitHubProjectState = {
  repo: boolean;
  url?: string;
  fullName?: string;
  branch?: string;
  ahead?: number;
  behind?: number;
  changes?: number;
  error?: string;
};

export type Skill = {
  id: string;
  name: string;
  description: string;
  folder: string;
  dir: string;
  path: string;
  scope: "project" | "user" | "builtin";
  source: string;
  files: { name: string; path: string; size: number }[];
  lines: number;
  enabled: boolean;
};

/** A look for the whole app: CSS over the interface, and/or a sandboxed scene behind it. */
export type Mod = {
  id: string;
  folder: string;
  scope: "builtin" | "user";
  dir: string;
  /** Base URL the mod's files load from, ending in "/". */
  url: string;
  name: string;
  description: string;
  version: string;
  author: string;
  /** Stylesheet file inside the mod, or null. */
  css: string | null;
  /** Scene page inside the mod, or null. */
  background: string | null;
  error?: string;
};

export type RemoteState = {
  enabled: boolean;
  /** Also listen on the plain, unencrypted local network (off: Tailscale only). */
  allowLan: boolean;
  running: boolean;
  port: number;
  code: string;
  urls: string[];
  lan: string[];
  tailscale: string;
  clients: number;
  error: string | null;
  version: string;
};

export type McpTransport = "stdio" | "http";

export type McpTool = { name: string; description: string; inputSchema?: Record<string, unknown> };

export type McpServerConfig = {
  id: string;
  name: string;
  transport: McpTransport;
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd?: string;
  url: string;
  headers: Record<string, string>;
  enabled: boolean;
  autoApprove: boolean;
};

export type McpServerState = McpServerConfig & {
  status: "connecting" | "connected" | "error" | "disabled";
  error: string | null;
  tools: McpTool[];
};

/** "site" allows a web fetch and every later one from the same host. */
export type ApprovalDecision = "allow" | "always" | "site" | "deny";

export type AgentEvent =
  | { type: "text"; delta: string }
  | { type: "reasoning"; delta: string }
  | { type: "tool"; phase: "start" | "awaiting" | "output" | "end"; id: string; name: string; args?: any; ok?: boolean; result?: string; chunk?: string; meta?: any }
  | { type: "todos"; todos: Todo[] }
  | { type: "usage"; usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number } }
  | { type: "cost"; cost: number | null; model: string }
  | { type: "context"; tokens: number; budget: number; dropped: number; trimmed: number }
  | { type: "route"; route: { via?: string; model?: string } }
  | { type: "notice"; message: string }
  | { type: "error"; message: string }
  | { type: "stepLimit"; steps: number }
  | { type: "transcript"; transcript: any[] }
  | { type: "step"; step: number }
  | { type: "done" }
  | { type: "finished" };

/** One turn that can still be undone. */
export type Checkpoint = {
  turnId: string;
  at: number;
  files: { path: string; created: boolean }[];
};

export type SessionMatch = {
  id: string;
  title: string;
  snippet: string;
  hits: number;
  titleHit: boolean;
  updatedAt: number;
};

export type PairedDevice = {
  id: string;
  name: string;
  createdAt: number;
  seenAt: number;
};

export type UpdateStatus =
  | { state: "checking" }
  | { state: "current"; version: string }
  | { state: "available"; version: string }
  | { state: "ready"; version: string }
  | { state: "error"; message: string }
  | { state: "unsupported"; version: string };

export type Bridge = {
  /** `rescued`: data files that would not load at startup and were moved aside. */
  info: () => Promise<{ version: string; platform: string; dataPath: string; home: string; rescued?: string[] }>;
  window: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<boolean>;
    close: () => Promise<void>;
    state: () => Promise<{ maximized: boolean }>;
    onState: (handler: (state: { maximized: boolean }) => void) => () => void;
    /** The quick-ask shortcut was pressed in another app; the window is already in front. */
    onQuickAsk: (handler: () => void) => () => void;
  };
  settings: {
    get: () => Promise<Settings>;
    set: (patch: Partial<Settings>) => Promise<Settings>;
    setProvider: (provider: Partial<Provider> & { apiKey?: string }) => Promise<Settings>;
    clearKey: () => Promise<Settings>;
    removeCustomProvider: (id: string) => Promise<Settings>;
    testProvider: (provider: Partial<Provider> & { apiKey?: string }) => Promise<{ ok: boolean; message: string; models?: string[] }>;
    addTrustedFolder: () => Promise<Settings>;
    removeTrustedFolder: (dir: string) => Promise<Settings>;
  };
  projects: {
    list: () => Promise<Project[]>;
    pick: () => Promise<Project | null>;
    add: (path: string) => Promise<Project | null>;
    remove: (id: string) => Promise<Project[]>;
  };
  sessions: {
    list: () => Promise<Session[]>;
    save: (session: Session) => Promise<Session>;
    remove: (id: string) => Promise<boolean>;
    export: (session: Session) => Promise<string | null>;
    search: (query: string) => Promise<SessionMatch[]>;
    onSync: (handler: (session: Session) => void) => () => void;
  };
  fs: {
    tree: (root: string) => Promise<FileNode[]>;
    list: (root: string, rel: string) => Promise<FileNode[]>;
    read: (root: string, rel: string) => Promise<{ path: string; content: string; lines: number; language: string }>;
    write: (root: string, rel: string, content: string) => Promise<{ ok: boolean; path: string; bytes: number }>;
    search: (root: string, pattern: string) => Promise<{ files: string[]; total: number }>;
  };
  git: {
    status: (root: string) => Promise<GitStatus>;
    diff: (root: string, file?: string) => Promise<string>;
  };
  provider: {
    models: (payload: { baseUrl: string; apiKey?: string }) => Promise<{ ok: boolean; message: string; models: string[] }>;
  };
  menu: {
    /** Native context menu for a file or folder: copy path, reveal, copy contents. */
    file: (payload: { root: string; rel?: string; isDir?: boolean }) => Promise<boolean>;
  };
  github: {
    state: () => Promise<GitHubState>;
    connect: (payload?: { token?: string }) => Promise<{ ok: boolean; state: GitHubState; message: string }>;
    disconnect: () => Promise<GitHubState>;
    repos: (query?: string) => Promise<{ ok: boolean; message: string; repos: GitHubRepo[] }>;
    clone: (payload: { fullName: string; destDir?: string }) => Promise<{ ok: boolean; message?: string; canceled?: boolean; project?: Project | null; path?: string }>;
    project: (root: string) => Promise<GitHubProjectState>;
    sync: (payload: { root: string; action: "pull" | "push" | "fetch" }) => Promise<{ ok: boolean; output: string }>;
  };
  skills: {
    list: (root: string) => Promise<Skill[]>;
    create: (payload: { root: string; name: string; description?: string; body?: string }) => Promise<Skill[]>;
    toggle: (payload: { root: string; id: string; enabled: boolean }) => Promise<Skill[]>;
    remove: (payload: { root: string; id: string }) => Promise<Skill[]>;
  };
  mods: {
    list: () => Promise<Mod[]>;
    /** The user's mods folder; the agent may always write there. */
    folder: () => Promise<string>;
    /** Install from a zip the user picks, or from an https link to a zip or GitHub repository. */
    install: (source?: { url?: string }) => Promise<{ ok: boolean; folder?: string; error?: string; canceled?: boolean }>;
    /** Called with the changed paths (relative to the mods folder) after edits settle. */
    onChange: (handler: (files: string[]) => void) => () => void;
  };
  remote: {
    state: () => Promise<RemoteState>;
    set: (patch: { enabled?: boolean; port?: number; allowLan?: boolean }) => Promise<RemoteState>;
    rotate: () => Promise<RemoteState>;
    devices: () => Promise<PairedDevice[]>;
    revoke: (id: string) => Promise<boolean>;
  };
  updates: {
    check: () => Promise<UpdateStatus>;
    install: () => Promise<boolean>;
    onStatus: (handler: (status: UpdateStatus) => void) => () => void;
  };
  freellm: {
    detect: () => Promise<{ available: boolean; port: number | null; baseUrl: string; version: string | null }>;
  };
  mcp: {
    list: () => Promise<McpServerState[]>;
    save: (server: Partial<McpServerConfig>) => Promise<McpServerState[]>;
    remove: (id: string) => Promise<McpServerState[]>;
    toggle: (id: string, enabled: boolean) => Promise<McpServerState[]>;
    reconnect: (id: string) => Promise<McpServerState[]>;
    onUpdate: (handler: (servers: McpServerState[]) => void) => () => void;
  };
  attachments: {
    pick: () => Promise<{ name: string; path: string; size: number }[]>;
    read: (path: string) => Promise<{ name: string; text: string; note?: string }>;
    image: (path: string) => Promise<{ name: string; dataUrl: string; note?: string }>;
    imageData: (dataUrl: string) => Promise<{ name: string; dataUrl: string; note?: string }>;
    /** The full path of a dropped file; "" when it has none (e.g. dragged out of a browser). */
    pathFor: (file: File) => string;
  };
  agent: {
    start: (payload: { sessionId: string; session: Session; settings: Settings; context?: string }) => Promise<{ ok: boolean }>;
    stop: (sessionId: string) => Promise<boolean>;
    respond: (sessionId: string, id: string, decision: ApprovalDecision) => Promise<boolean>;
    checkpoints: (sessionId: string) => Promise<Checkpoint[]>;
    /** `file`: undo only that file, as the checkpoint lists it. */
    revert: (payload: { sessionId: string; turnId: string; root: string; file?: string }) => Promise<{ ok: boolean; restored: string[]; removed: string[]; skipped?: string[]; reason?: string }>;
    onEvent: (handler: (payload: { sessionId: string; event: AgentEvent }) => void) => () => void;
    onCheckpoints: (handler: (payload: { sessionId: string }) => void) => () => void;
  };
  system: {
    openExternal: (url: string) => Promise<void>;
    reveal: (path: string) => Promise<void>;
    run: (root: string, command: string) => Promise<{ ok: boolean; output: string; code: number | null }>;
    /** Open a project file at a line (or a folder) in VS Code. */
    openInEditor: (payload: { root: string; rel?: string; line?: number }) => Promise<boolean>;
    /** Open Windows Terminal (or PowerShell) in a folder. */
    openTerminal: (dir: string) => Promise<boolean>;
  };
};

declare global {
  interface Window {
    gcreation?: Bridge;
  }
}
