# Port map — G-Creation → Rust (Tauri)

Read this first; it indexes the port and never copies the other files.

- Goal: a standalone Rust desktop app that does everything G-Creation does today, with the
  Electron build kept as reference until the user switches (ADR-006).
- Decisions: `DECISIONS.md` (ADR-001…011). Vocabulary: `GLOSSARY.md`. Research:
  `research/`. App cases: `app-cases/`. Front door: `app/`. Desktop shell: `desktop/` (wave 4).
- Recording harness: `record/remote-original.mjs`, inputs `record/http-inputs.jsonl`.
- Replay the **port**, never the original: `rust-anything app replay . --build rust/app/target/debug/remote-original.exe`.
  Without `--build` the command replays `record/remote-original.mjs` and reports 211/211 no matter what
  the port does, so a report made that way proves nothing. `cargo test` in `rust/app` covers the pure helpers.

## Shape

Tauri 2 shell + unchanged React renderer (ADR-001). Recordable entry point: the remote HTTP
server (`electron/remote.js`). Fallback during the port: the original is replayed, never
shipped inside the Rust app.

## Units

States: `open` · `claimed by <session> <date>` · `done` (with gate + replay result).
`keep` means it stays in JavaScript and is not part of the Rust app.

### Wave 0 — remote server (port order first)

| Unit | Source | Lines | Proof | State |
| --- | --- | --- | --- | --- |
| `remote-http` | `electron/remote.js` routes, pairing, static | 552 | app replay | done: 211/211, fallback 0% |
| `remote-state` | `phoneSession`, `titleFrom`, LAN/Tailscale discovery | — | app replay + Rust tests | partly done: projection + title in `core.rs`; discovery moves to wave 3 (it feeds Settings, not HTTP) |
| `remote-sse` | event stream, broadcast, keep-alive, session sync | — | Rust integration test | handler in `http.rs` (ready + 25 s ping); no integration test yet — SSE is not recordable |

`rust/app/src/http.rs` is hand-written (ADR-010); `MemoryCore` is the state seam (ADR-011).
Wave 0 result: `rust-anything app replay . --build rust/app/target/debug/remote-original` →
211/211 cases, fallback rate 0.0%.

### Wave 1 — pure logic (bridge + record/diff/gate)

| Unit | Source | Notes | State |
| --- | --- | --- | --- |
| `tools-path` | `tools.js` `safePath`, `clip`, `isText` | Windows path rules; escape checks | open |
| `tools-files` | `readFile`, `writeFile`, `editFile`, `listDir`, `tree` | UTF-16→UTF-8 offsets, line numbering, sort order | open |
| `tools-search` | `glob`, `grep` | JS `RegExp` from user input (regex traps) | open |
| `tools-html` | `decodeEntities`, `htmlToText` | regex-heavy; `fetchUrl` split out as I/O | open |
| `tools-shell` | `runCommand`, `gitInfo`, `gitDiff` | process spawn, kill tree, temp script | open |
| `store` | `store.js` | deep merge, debounce, atomic write, exact JSON shape | open |
| `skills` | `skills.js` | frontmatter parse, scan order, slug, resource guard | open |
| `provider` | `main.js` provider helpers | URL trim, Google vs OpenAI shapes, model sort, headers | open |
| `github` | `github.js` | request shaping, error text, git plumbing | open |
| `agent-parse` | `agent.js` defs + parsers | tool defs, `parseToolCalls`, `geminiTools`, `geminiInput`, `readRoute` | open |
| `mcp` | `mcp.js` | JSON-RPC framing, tool naming, lifecycle states | open |

### Wave 2 — agent loop

| Unit | Source | Proof | State |
| --- | --- | --- | --- |
| `agent-stream` | `streamCompletion`, `streamInteraction` | fake SSE provider + replay | open |
| `agent-loop` | `runAgent`, `executeTool`, approvals | fake provider + tool fixtures | open |
| `tools-io` | `fetchUrl`, `runCommand` streaming | local HTTP fixture + shell fixtures | open |

### Wave 3 — desktop shell (Tauri)

| Unit | Source | Notes | State |
| --- | --- | --- | --- |
| `shell-window` | `main.js` window creation | frameless, hidden titlebar, window state events | open |
| `shell-ipc` | all `ipcMain.handle` commands | same names/args as the bridge | open |
| `shell-secret` | `encrypt`/`decrypt` | DPAPI + `plain:` fallback (ADR-003) | open |
| `shell-menus` | context menus, file menu | native popup menus | open |
| `shell-mcp` | `McpManager` lifecycle | start/stop/restart, updates to the window | open |
| `shell-remote` | `RemoteServer` lifecycle | start/stop/rotate, state | open |

### Kept in JavaScript (not ported)

| Unit | Why |
| --- | --- |
| `src/components/` (3,059) | UI (ADR-001) |
| `src/state/` (761) | renderer state |
| `src/lib/` (788) | renderer helpers |
| `src/App.tsx`, `src/main.tsx` | entry + layout |
| `src/types.ts` | types only; mirrored in Rust (`GLOSSARY.md`) |
| `electron/mobile/` | served as static assets unchanged (ADR-002) |

## Waves and checkpoints

1. Wave 0: record the original, scaffold the front door, replay 100% with 100% fallback;
   then port `remote-http` and the two helpers, replay after each.
2. Wave 1: pure-logic units, one at a time, gate each.
3. Wave 2: agent loop behind a fake provider.
4. Wave 3: Tauri shell, bridge shim, DPAPI, packaging.
Stop for the user's go-ahead after each wave (Q10).

## Recording noise (ADR-004)

Known and accepted: session/message ids (`crypto.randomUUID`), `createdAt`/`updatedAt`/
`durationMs`, pairing tokens, port numbers. `createSession` responses are excluded from HTTP
cases for the same reason; they are unit-tested instead. SSE (`/api/events`) is a stream and
is not recordable — it is covered by a Rust integration test.

## Open questions

- Whether Tauri can host the axum router in-process without a second listener for desktop
  IPC (wave 3; no effect on the server port).
- Whether `app lift` keeps `rust/app` usable as a library for the desktop crate (wave 3).
- ~~Exact DPAPI scope Electron uses on Windows~~ resolved: Electron 33's synchronous
  `safeStorage` uses plain user-scope DPAPI with no extra entropy (`research/safestorage-dpapi.md`),
  so `CryptUnprotectData` with null entropy reads the existing keys.

## Out of scope

Android/Capacitor, Linux/macOS artifacts, UI redesign, new features.
