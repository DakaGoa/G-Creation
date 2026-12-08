// Headless runner for the original RemoteServer (ADR-009).
//
// Starts electron/remote.js with a stub core: no Electron, no LLM, no real
// settings file. The pairing code and one bearer token are pinned so the
// authenticated routes can be recorded and replayed deterministically.
//
//   PORT=4317 GC_PAIR_CODE=RECORD01 GC_TOKEN=record-token-0001 node rust/record/remote-original.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RemoteServer } from "../../electron/remote.js";

const PORT = Number(process.env.PORT) || 4317;
const PAIR_CODE = process.env.GC_PAIR_CODE || "RECORD01";
const TOKEN = process.env.GC_TOKEN || "record-token-0001";

// Fixed fixture so recorded project paths are stable, not tmp-dir noise.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixture");
fs.mkdirSync(root, { recursive: true });
fs.writeFileSync(path.join(root, "README.md"), "# sample project\n");
fs.mkdirSync(path.join(root, "src"), { recursive: true });
fs.writeFileSync(path.join(root, "src", "app.ts"), "export const answer = 42;\n");

const project = { id: "proj-record", name: "sample", path: root, color: "violet", createdAt: 1_700_000_000_000 };

const seed = [
  {
    id: "sess-record",
    title: "Recorded session",
    projectId: project.id,
    projectPath: root,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_005_000,
    messages: [
      { id: "msg-1", role: "user", blocks: [{ kind: "text", text: "hello" }], createdAt: 1_700_000_001_000 },
      {
        id: "msg-2",
        role: "assistant",
        blocks: [{ kind: "text", text: "hi" }],
        createdAt: 1_700_000_002_000,
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        durationMs: 100,
      },
    ],
    transcript: [
      { role: "user", content: "hello" },
      { role: "assistant", content: "hi" },
    ],
    todos: [{ content: "port", status: "pending" }],
    model: "gpt-4o-mini",
  },
  ...["sess-busy", "sess-message", "sess-delete"].map((id, i) => ({
    id,
    title: id === "sess-busy" ? "Busy session" : id === "sess-delete" ? "Delete me" : "New session",
    projectId: project.id,
    projectPath: root,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_004_000 - i * 1_000,
    messages: [],
    transcript: [],
    todos: [],
    model: "gpt-4o-mini",
  })),
];

let sessions = seed.map((session) => ({ ...session }));

const core = {
  version: () => "1.0.0",
  settings: () => ({
    remote: { enabled: true, port: PORT },
    autoAccept: false,
    provider: {
      id: "openai",
      label: "OpenAI",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      apiKeyEnc: "enc:recorded",
    },
  }),
  projects: () => [project],
  sessions: () => sessions,
  session: (id) => sessions.find((session) => session.id === id),
  saveSession: (session) => {
    const index = sessions.findIndex((item) => item.id === session.id);
    if (index >= 0) sessions[index] = session;
    else sessions.unshift(session);
    return session;
  },
  deleteSession: (id) => {
    sessions = sessions.filter((session) => session.id !== id);
  },
  isRunning: (id) => id === "sess-busy",
  providerReady: () => true,
  setAutoAccept: () => {},
  respond: () => {},
  stopAgent: () => {},
  startAgent: () => {},
  onSession: () => {},
};

const server = new RemoteServer(core);
const started = await server.start(PORT);
if (!started.ok) {
  console.error(started.error || "could not start");
  process.exit(1);
}
server.code = PAIR_CODE;
server.tokens.set(TOKEN, { createdAt: 1, seenAt: 1, name: "record" });
console.log(`remote original listening on ${server.port} (code ${PAIR_CODE})`);
