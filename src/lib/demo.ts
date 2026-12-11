import type { Bridge, McpServerState, Project, Session, Settings, Skill, AgentEvent } from "@/types";
import { version } from "../../package.json";

/**
 * Browser-only demo bridge. It is used when the UI is opened outside Electron
 * (for example the design preview) so the interface can be explored without
 * touching the file system. The desktop app always uses the real IPC bridge.
 */

const ROOT = "/demo/aurora-web";

const files: Record<string, string> = {
  "package.json": JSON.stringify(
    { name: "aurora-web", version: "0.4.0", scripts: { dev: "vite", build: "vite build" }, dependencies: { react: "^18.3.1" } },
    null,
    2,
  ),
  "README.md": "# Aurora\n\nA small analytics dashboard built with React and Vite.\n",
  "src/main.tsx": 'import React from "react";\nimport { createRoot } from "react-dom/client";\nimport App from "./App";\n\ncreateRoot(document.getElementById("root")!).render(<App />);\n',
  "src/App.tsx": `import { useMemo } from "react";
import { Sparkline } from "./components/Sparkline";
import { useMetrics } from "./hooks/useMetrics";

export default function App() {
  const { data, loading, error } = useMetrics();

  const total = useMemo(() => data.reduce((sum, point) => sum + point.value, 0), [data]);

  if (loading) return <p className="muted">Loading metrics…</p>;
  if (error) return <p className="error">Could not load metrics: {error.message}</p>;

  return (
    <main className="dashboard">
      <header>
        <h1>Aurora</h1>
        <p className="muted">{total.toLocaleString()} events this week</p>
      </header>
      <Sparkline points={data.map((point) => point.value)} />
    </main>
  );
}
`,
  "src/components/Sparkline.tsx": `type Props = { points: number[] };

export function Sparkline({ points }: Props) {
  const max = Math.max(...points, 1);
  return (
    <svg viewBox="0 0 200 48" role="img" aria-label="Trend">
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        points={points.map((value, index) => \`\${(index / (points.length - 1)) * 200},\${48 - (value / max) * 44}\`).join(" ")}
      />
    </svg>
  );
}
`,
  "src/hooks/useMetrics.ts": `import { useEffect, useState } from "react";

export type Point = { day: string; value: number };

export function useMetrics() {
  const [data, setData] = useState<Point[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    fetch("/api/metrics")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(res.statusText))))
      .then(setData)
      .catch(setError)
      .finally(() => setLoading(false));
  }, []);

  return { data, loading, error };
}
`,
  "src/styles.css": ":root { color-scheme: dark; }\nbody { margin: 0; font-family: system-ui; background: #0b0d10; color: #e8eaf0; }\n",
  "vite.config.ts": 'import { defineConfig } from "vite";\nimport react from "@vitejs/plugin-react";\n\nexport default defineConfig({ plugins: [react()] });\n',
};

const demoProject: Project = { id: "demo-project", name: "aurora-web", path: ROOT, color: "violet", createdAt: Date.now() - 86400000 };

const handlers = new Set<(p: { sessionId: string; event: AgentEvent }) => void>();
const mcpListeners = new Set<(servers: McpServerState[]) => void>();

const demoMcp: McpServerState[] = [
  {
    id: "mcp-filesystem",
    name: "filesystem",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-filesystem", "."],
    env: {},
    url: "",
    headers: {},
    enabled: true,
    autoApprove: false,
    status: "connected",
    error: null,
    tools: [
      { name: "read_file", description: "Read a file from the allowed directories" },
      { name: "write_file", description: "Write content to a file" },
      { name: "list_directory", description: "List files and folders in a directory" },
    ],
  },
  {
    id: "mcp-github",
    name: "github",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-github"],
    env: { GITHUB_PERSONAL_ACCESS_TOKEN: "" },
    url: "",
    headers: {},
    enabled: true,
    autoApprove: false,
    status: "error",
    error: "Missing required environment variable GITHUB_PERSONAL_ACCESS_TOKEN",
    tools: [],
  },
];

function publishMcp() {
  for (const listener of mcpListeners) listener(demoMcp.map((server) => ({ ...server })));
}
const store: { sessions: Session[]; settings: Settings; projects: Project[] } = {
  projects: [demoProject],
  sessions: [],
  settings: {
    theme: "dark",
    accent: "violet",
    fontSize: 14,
    density: "comfortable",
    autoAccept: false,
    showRightPanel: true,
    provider: { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
    providerHasKey: true,
    recentModels: ["gpt-4o-mini"],
    lastProject: "demo-project",
  },
};

export function seedDemoSession(title = "Fix metrics loading state") {
  if (store.sessions.length) return;
  const now = Date.now();
  store.sessions.push({
    id: "demo-session",
    title,
    projectId: demoProject.id,
    projectPath: ROOT,
    createdAt: now - 5400000,
    updatedAt: now - 900000,
    messages: [
      {
        id: "m1",
        role: "user",
        createdAt: now - 5400000,
        blocks: [{ kind: "text", text: "The dashboard flashes an empty state before metrics load. Can you fix it and keep the retry button?" }],
      },
      {
        id: "m2",
        role: "assistant",
        createdAt: now - 5390000,
        durationMs: 41800,
        usage: { prompt_tokens: 3120, completion_tokens: 640, total_tokens: 3760 },
        blocks: [
          { kind: "reasoning", text: "Check how loading and error states are modelled in the hook, then adjust the view so it only renders the empty state after a completed fetch." },
          {
            kind: "text",
            text: "The empty state rendered because `loading` started as `false` while the effect had not run yet. I initialise it to `true` and keep the error path intact.\n\n**src/hooks/useMetrics.ts**\n```ts\nconst [loading, setLoading] = useState(true);\n```\n\nThe component now shows a skeleton until the first response arrives.",
          },
          {
            kind: "tools",
            tools: [
              { id: "t1", name: "read_file", status: "ok", args: { path: "src/hooks/useMetrics.ts" }, result: "Read 21 lines" },
              { id: "t2", name: "edit_file", status: "ok", args: { path: "src/hooks/useMetrics.ts" }, result: "Edited src/hooks/useMetrics.ts (1 replacement)", meta: { path: "src/hooks/useMetrics.ts" } },
              { id: "t3", name: "run_command", status: "ok", args: { command: "npm run build" }, result: "vite v5.4.11 building for production…\n✓ built in 1.24s\n[exit 0]" },
              {
                id: "t4",
                name: "suggest_followups",
                status: "ok",
                args: {},
                result: "Shown to the user as checkboxes.",
                meta: {
                  items: [
                    "Add a test that fails if the empty state flashes again",
                    "Show the same skeleton on the Reports page",
                    "Cache the last metrics response for instant reloads",
                  ],
                },
              },
            ],
          },
          { kind: "text", text: "Build passes. Loading now resolves after the first request, and failed requests still surface the retry control." },
        ],
      },
    ],
    transcript: [],
    todos: [
      { content: "Reproduce the flash of empty state", status: "completed" },
      { content: "Initialise loading before the first fetch", status: "completed" },
      { content: "Verify the production build", status: "completed" },
    ],
  });
}

function send(sessionId: string, event: AgentEvent) {
  for (const handler of handlers) handler({ sessionId, event });
}

const script: Array<[number, AgentEvent]> = [
  // The real agent reports context use at the start of each run.
  [100, { type: "context", tokens: 18_400, budget: 128_000, dropped: 0, trimmed: 0 }],
  [150, { type: "reasoning", delta: "I should look at the composer request path before changing anything." }],
  [400, { type: "tool", phase: "start", id: "d1", name: "search_text", args: { pattern: "TODO" } }],
  [900, { type: "tool", phase: "end", id: "d1", name: "search_text", ok: true, result: "src/App.tsx:14: // TODO: show a skeleton while metrics load" }],
  [1200, { type: "text", delta: "This preview runs outside Electron, so the agent is simulated. " }],
  [1600, { type: "text", delta: "In the desktop app the same interface streams a real model with file, search and shell tools.\n\nTry the **command palette** with Ctrl/⌘ K, the file tree on the right, or the settings dialog." }],
  [2100, { type: "todos", todos: [{ content: "Explore the demo workspace", status: "completed" }, { content: "Connect a provider in the desktop app", status: "pending" }] }],
  [2200, { type: "tool", phase: "start", id: "d2", name: "suggest_followups", args: {} }],
  [2300, {
    type: "tool", phase: "end", id: "d2", name: "suggest_followups", ok: true, result: "Shown to the user as checkboxes.",
    meta: { items: ["Open the settings dialog", "Try the cream theme", "Add a trusted folder"] },
  }],
  [2500, { type: "done" }],
  [2600, { type: "finished" }],
];

const demoSkills: Skill[] = [
  {
    id: "project:release-notes",
    name: "release-notes",
    description: "Write release notes from merged changes in the project's voice.",
    folder: "release-notes",
    dir: "/demo/aurora-web/.g-creation/skills/release-notes",
    path: "/demo/aurora-web/.g-creation/skills/release-notes/SKILL.md",
    scope: "project",
    source: ".g-creation/skills",
    files: [{ name: "TEMPLATE.md", path: "TEMPLATE.md", size: 240 }],
    lines: 18,
    enabled: true,
  },
  {
    id: "user:review-checklist",
    name: "review-checklist",
    description: "Check a diff against security, accessibility and test coverage before approving.",
    folder: "review-checklist",
    dir: "/demo/skills/review-checklist",
    path: "/demo/skills/review-checklist/SKILL.md",
    scope: "user",
    source: "app data",
    files: [],
    lines: 26,
    enabled: false,
  },
  ...(
    [
      ["find-bugs", "Find bugs, security issues and quality problems in the changes on the current branch.", 74],
      ["pdf", "Read, create, merge, split and fill PDF files.", 296],
      ["systematic-debugging", "Find the root cause of a bug or test failure before proposing a fix.", 296],
      ["ui-ux-pro-max", "UI and UX design guidance: styles, palettes, font pairings and component patterns.", 659],
    ] as const
  ).map(([name, description, lines]): Skill => ({
    id: `builtin:${name}`,
    name,
    description,
    folder: name,
    dir: `/demo/resources/skills/${name}`,
    path: `/demo/resources/skills/${name}/SKILL.md`,
    scope: "builtin",
    source: "built-in",
    files: [],
    lines,
    enabled: true,
  })),
];

const demoSkillList = () => demoSkills.map((skill) => ({ ...skill, files: [...skill.files] }));

export const demoBridge: Bridge = {
  info: async () => ({ version, platform: "win32", dataPath: "—", home: "/demo" }),
  window: {
    minimize: async () => {},
    toggleMaximize: async () => false,
    close: async () => {},
    state: async () => ({ maximized: false }),
    onState: () => () => {},
    onQuickAsk: () => () => {},
  },
  settings: {
    get: async () => store.settings,
    set: async (patch: Partial<Settings>) => {
      store.settings = { ...store.settings, ...patch } as Settings;
      return store.settings;
    },
    setProvider: async (patch) => {
      store.settings = { ...store.settings, provider: { ...store.settings.provider, ...patch }, providerHasKey: true } as Settings;
      return store.settings;
    },
    clearKey: async () => {
      store.settings = { ...store.settings, providerHasKey: false };
      return store.settings;
    },
    removeCustomProvider: async (id: string) => {
      store.settings = {
        ...store.settings,
        customProviders: (store.settings.customProviders || []).filter((entry) => entry.id !== id),
      } as Settings;
      return store.settings;
    },
    testProvider: async () => ({ ok: true, message: "Demo mode · no network request" }),
    // No folder picker in a browser: the demo trusts a sample folder.
    addTrustedFolder: async () => {
      const list = store.settings.trustedFolders || [];
      const sample = "C:\\Users\\demo\\shared-libs";
      store.settings = { ...store.settings, trustedFolders: list.includes(sample) ? list : [...list, sample] };
      return store.settings;
    },
    removeTrustedFolder: async (dir: string) => {
      store.settings = { ...store.settings, trustedFolders: (store.settings.trustedFolders || []).filter((entry) => entry !== dir) };
      return store.settings;
    },
  },
  projects: {
    list: async () => store.projects,
    pick: async () => null,
    add: async () => null,
    remove: async (id) => {
      store.projects = store.projects.filter((p) => p.id !== id);
      return store.projects;
    },
  },
  sessions: {
    list: async () => {
      seedDemoSession();
      return store.sessions;
    },
    search: async () => [],
    save: async (session) => {
      const index = store.sessions.findIndex((s) => s.id === session.id);
      if (index >= 0) store.sessions[index] = session;
      else store.sessions.unshift(session);
      return session;
    },
    remove: async (id) => {
      store.sessions = store.sessions.filter((s) => s.id !== id);
      return true;
    },
    export: async () => null,
    onSync: (handler) => {
      void handler;
      return () => {};
    },
  },
  fs: {
    tree: async () => [
      {
        name: "src",
        path: "src",
        type: "dir",
        size: 0,
        children: [
          { name: "components", path: "src/components", type: "dir", size: 0, children: [{ name: "Sparkline.tsx", path: "src/components/Sparkline.tsx", type: "file", size: 420 }] },
          { name: "hooks", path: "src/hooks", type: "dir", size: 0, children: [{ name: "useMetrics.ts", path: "src/hooks/useMetrics.ts", type: "file", size: 612 }] },
          { name: "App.tsx", path: "src/App.tsx", type: "file", size: 940 },
          { name: "main.tsx", path: "src/main.tsx", type: "file", size: 210 },
          { name: "styles.css", path: "src/styles.css", type: "file", size: 130 },
        ],
      },
      { name: "package.json", path: "package.json", type: "file", size: 190 },
      { name: "README.md", path: "README.md", type: "file", size: 62 },
      { name: "vite.config.ts", path: "vite.config.ts", type: "file", size: 96 },
    ],
    list: async (_root, rel) => {
      if (rel === "src") return [
        { name: "components", path: "src/components", type: "dir", size: 0 },
        { name: "hooks", path: "src/hooks", type: "dir", size: 0 },
      ];
      return [];
    },
    read: async (_root, rel) => ({
      path: rel,
      content: files[rel] ?? `// ${rel}\n// Demo file — open the desktop app to read real files.\n`,
      language: rel.endsWith(".tsx") || rel.endsWith(".ts") ? "typescript" : rel.endsWith(".css") ? "css" : rel.endsWith(".json") ? "json" : "markdown",
      lines: (files[rel] ?? "").split("\n").length,
    }),
    write: async (_root, rel, content) => {
      files[rel] = content;
      return { ok: true, path: rel, bytes: content.length };
    },
    search: async (_root, pattern) => ({ files: Object.keys(files).filter((f) => f.includes(pattern)), total: 3 }),
  },
  provider: {
    models: async () => ({
      ok: true,
      message: "9 models available",
      models: ["auto", "gemini-2.5-flash", "llama-3.3-70b-versatile", "deepseek-chat", "mistral-small-latest"],
    }),
  },
  freellm: {
    detect: async () => ({ available: true, port: 31415, baseUrl: "http://127.0.0.1:31415/v1", version: "0.16.32" }),
  },
  skills: {
    list: async () => demoSkillList(),
    create: async () => demoSkillList(),
    toggle: async ({ id, enabled }) => {
      const skill = demoSkills.find((item) => item.id === id);
      if (skill) skill.enabled = enabled;
      return demoSkillList();
    },
    remove: async () => demoSkillList(),
  },
  github: {
    state: async () => ({ connected: true, login: "g-creation-demo", name: "G-Creation Demo", avatarUrl: "", source: "cli" }),
    connect: async () => ({ ok: true, state: { connected: true, login: "g-creation-demo", name: "G-Creation Demo", avatarUrl: "", source: "cli" }, message: "Connected as g-creation-demo" }),
    disconnect: async () => ({ connected: false, login: "", name: "", avatarUrl: "", source: "" }),
    repos: async () => ({
      ok: true,
      message: "2 repositories",
      repos: [
        { id: 1, fullName: "g-creation/desktop", name: "desktop", owner: "g-creation", private: true, description: "The workspace you are looking at", language: "TypeScript", stars: 128, updatedAt: new Date().toISOString(), defaultBranch: "main", cloneUrl: "", archived: false },
        { id: 2, fullName: "g-creation/mobile", name: "mobile", owner: "g-creation", private: false, description: "Phone client for G-Creation", language: "TypeScript", stars: 24, updatedAt: new Date(Date.now() - 86_400_000).toISOString(), defaultBranch: "main", cloneUrl: "", archived: false },
      ],
    }),
    clone: async () => ({ ok: true, message: "Cloned", project: null, path: "/demo/desktop" }),
    project: async () => ({ repo: true, url: "https://github.com/g-creation/desktop", fullName: "g-creation/desktop", branch: "feat/loading-state", ahead: 1, behind: 0, changes: 3 }),
    sync: async () => ({ ok: true, output: "Already up to date." }),
  },
  updates: {
    check: async () => ({ state: "unsupported" as const, version: "1.0.0" }),
    install: async () => false,
    onStatus: () => () => {},
  },
  mods: {
    install: async () => ({ ok: false, error: "Installing mods is not available in the demo." }),
    // The dev server serves the repo, so the demo loads the built-in example straight from mods/.
    list: async () => [
      {
        id: "builtin:nebula",
        folder: "nebula",
        scope: "builtin",
        dir: "/demo/resources/mods/nebula",
        url: "/mods/nebula/",
        name: "Nebula",
        description: "Glass panels over a 3D galaxy that turns toward your pointer and speeds up while the agent works.",
        version: "1.0.0",
        author: "G-Creation",
        css: "theme.css",
        background: "background.html",
      },
    ],
    folder: async () => "/demo/mods",
    onChange: () => () => {},
  },
  remote: {
    state: async () => ({ enabled: true, running: true, port: 4317, code: "G7K2QX", urls: ["http://192.168.1.24:4317"], lan: ["http://192.168.1.24:4317"], tailscale: "", allowLan: true, clients: 1, error: null, version: "1.0.0" }),
    set: async (patch) => ({ enabled: patch.enabled ?? true, running: patch.enabled ?? true, port: patch.port ?? 4317, code: "G7K2QX", urls: ["http://192.168.1.24:4317"], lan: ["http://192.168.1.24:4317"], tailscale: "", allowLan: true, clients: 1, error: null, version: "1.0.0" }),
    rotate: async () => ({ enabled: true, running: true, port: 4317, code: "Q4M8ZP", urls: ["http://192.168.1.24:4317"], lan: ["http://192.168.1.24:4317"], tailscale: "", allowLan: true, clients: 0, error: null, version: "1.0.0" }),
    devices: async () => [],
    revoke: async () => false,
  },
  mcp: {
    list: async () => demoMcp,
    save: async (server) => {
      const id = server.id || `mcp-${Math.random().toString(36).slice(2, 8)}`;
      const existing = demoMcp.find((item) => item.id === id);
      const next: McpServerState = {
        ...(existing || {
          command: "",
          args: [],
          env: {},
          url: "",
          headers: {},
          enabled: true,
          autoApprove: false,
          status: "connected",
          error: null,
          tools: [{ name: "ping", description: "Demo tool from a newly added MCP server" }],
        }),
        ...server,
        id,
        name: server.name || "MCP server",
        transport: server.transport || "stdio",
        status: "connected",
        error: null,
      } as McpServerState;
      if (existing) Object.assign(existing, next);
      else demoMcp.push(next);
      publishMcp();
      return demoMcp;
    },
    remove: async (id) => {
      const index = demoMcp.findIndex((server) => server.id === id);
      if (index >= 0) demoMcp.splice(index, 1);
      publishMcp();
      return demoMcp;
    },
    toggle: async (id, enabled) => {
      const server = demoMcp.find((item) => item.id === id);
      if (server) {
        server.enabled = enabled;
        server.status = enabled ? "connected" : "disabled";
      }
      publishMcp();
      return demoMcp;
    },
    reconnect: async (id) => {
      const server = demoMcp.find((item) => item.id === id);
      if (server) {
        server.status = "connecting";
        publishMcp();
        await new Promise((resolve) => setTimeout(resolve, 500));
        server.status = server.name === "github" ? "error" : "connected";
      }
      publishMcp();
      return demoMcp;
    },
    onUpdate: (handler) => {
      mcpListeners.add(handler);
      return () => mcpListeners.delete(handler);
    },
  },
  git: {
    status: async () => ({
      repo: true,
      branch: "feat/loading-state",
      changes: [
        { status: "M", path: "src/hooks/useMetrics.ts" },
        { status: "M", path: "src/App.tsx" },
        { status: "A", path: "src/components/Skeleton.tsx" },
      ],
      diffStat: "3 files changed, 42 insertions(+), 9 deletions(-)",
    }),
    diff: async () => `diff --git a/src/hooks/useMetrics.ts b/src/hooks/useMetrics.ts
--- a/src/hooks/useMetrics.ts
+++ b/src/hooks/useMetrics.ts
@@ -4,7 +4,7 @@ export type Point = { day: string; value: number };
 
 export function useMetrics() {
   const [data, setData] = useState<Point[]>([]);
-  const [loading, setLoading] = useState(false);
+  const [loading, setLoading] = useState(true);
   const [error, setError] = useState<Error | null>(null);
 
   useEffect(() => {
`,
  },
  attachments: {
    pick: async () => [],
    read: async () => ({ name: "file", text: "" }),
    image: async () => ({ name: "image", dataUrl: "", note: "Images are not available in the demo." }),
    imageData: async (dataUrl) => ({ name: "image", dataUrl }),
    pathFor: () => "",
  },
  agent: {
    start: async ({ sessionId }) => {
      script.forEach(([delay, event]) => setTimeout(() => send(sessionId, event), delay));
      return { ok: true };
    },
    stop: async (sessionId) => {
      send(sessionId, { type: "finished" });
      return true;
    },
    respond: async () => true,
    checkpoints: async () => [],
    revert: async () => ({ ok: false, restored: [], removed: [], reason: "Undo is not available in the demo." }),
    onEvent: (handler) => {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    onCheckpoints: () => () => {},
  },
  menu: {
    file: async () => false,
  },
  system: {
    openExternal: async () => {},
    reveal: async () => {},
    run: async () => ({ ok: true, output: "(demo) command executed", code: 0 }),
    openInEditor: async () => false,
    openTerminal: async () => false,
  },
};
