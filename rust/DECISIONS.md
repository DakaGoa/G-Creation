# Decisions — G-Creation, rebuilt in Rust

Source of truth for the whole-app port. Numbered once, never renumbered; a changed
decision gets a new ADR that supersedes the old one.

## ADR-001: Tauri owns the desktop shell, the React UI stays

Status: accepted (2026-12-04)

Context: the app is an Electron desktop GUI: 3,201 lines of main process, 4,198 lines of
React renderer. `rust-anything analyze --whole-app` marks every `src/` unit **keep** (UI
code) and classifies the recordable entry point as the HTTP server in `electron/remote.js`.
A hand-written GUI in a Rust toolkit would replace a working, styled UI for no behavioral
gain.

Decision: the Rust process is the application (Tauri 2). The existing React renderer is
kept and built by Vite unchanged; `window.gcreation` keeps its exact shape, backed in the
new shell by a thin shim over Tauri `invoke`/`listen`. No React component is rewritten as
part of this port.

Consequences: UI parity is maintained by not touching the UI. The port's risk sits in the
main process. A later, separate decision can replace the renderer.

## ADR-002: Desktop only; mobile page served, Android build dropped

Status: accepted (2026-12-04)

Context: `electron/mobile/` is 535 lines of static HTML/JS/CSS served by the remote server;
Capacitor and the Android project are a separate packaging path that no desktop behavior
depends on.

Decision: the Rust remote server serves `electron/mobile/` byte-for-byte (copied into the
Rust tree as static assets). The Capacitor config, `android/`, and `npm run apk` are out of
scope.

Consequences: the phone keeps working at cutover. No Android artifact will be produced by
the Rust build.

## ADR-003: Same data file, same schema, DPAPI-compatible keys

Status: accepted (2026-12-04)

Context: Electron stores everything in `%APPDATA%\G-Creation\g-creation.json`
(`app.getPath("userData")`). Secrets are `enc:<base64>` from `safeStorage` (Windows DPAPI)
or `plain:<base64>` when encryption is unavailable. The user has real projects, sessions and
saved provider keys in that file.

Decision: the Rust app reads and writes that exact path and schema. `enc:` values are
decrypted with Windows DPAPI (`CryptUnprotectData`) and `plain:` with base64; new secrets
are written in the same two forms, so switching between the Electron and Rust apps at any
time keeps every key working.

Consequences: a Windows-specific security dependency (DPAPI) enters the port; it is the
same mechanism Electron uses, so no key re-entry and no format migration. Verify the DPAPI
scope in `research/safestorage-dpapi.md` before writing that unit.

## ADR-004: Behavioral equivalence, proven where it can be recorded

Status: accepted (2026-12-04)

Context: a GUI's pixels cannot be recorded by `app record`; the remote HTTP server can.

Decision: equivalence means (1) `rust-anything app replay` passes 100% over the recorded
remote-server cases, (2) settings/projects/sessions round-trip through the existing file
identically, (3) agent/tool/provider semantics match their recorded cases, and (4) the UI is
visually equal, checked by hand. Byte equality is required for recorded bodies; documented
noise (ids, timestamps) is normalized in the case, never in the port.

Consequences: `app record`/`app replay` is the app-level gate. Accepted noise kinds must be
listed in `MAP.md`; a new noise kind needs a decision here.

## ADR-005: Windows x64, unsigned, NSIS + portable

Status: accepted (2026-12-04)

Context: today's output is `release/G-Creation-Setup-1.0.0.exe` and a portable exe, x64,
unsigned; macOS traffic-light handling exists in code but is untested.

Decision: the Rust build ships the same two Windows x64 artifacts from Tauri's bundler,
unsigned, same product name and app id (`com.gcreation.desktop`). Linux and macOS are out of
scope until asked.

Consequences: Tauri's NSIS target replaces electron-builder; artifact names must be kept
recognizable. Signing is not introduced.

## ADR-006: Side-by-side cutover

Status: accepted (2026-12-04)

Context: both apps can read one settings file, so they can coexist; the user wants the
Electron build available until the port is proven.

Decision: the Rust app is built beside the original. The Electron source and installers stay
in place and are not modified or deleted. Cutover happens only after replay is 100% with
fallback rate 0 and the user says switch.

Consequences: the original remains the reference implementation and the recording target for
the whole port.

## ADR-007: Hybrid proof — bridge for pure logic, replay for I/O

Status: accepted (2026-12-04)

Context: Tauri's process is already Rust, so no bridge is needed in the shipped app. But
`record`/`diff`/`gate` need to call the JS original to compare behavior. The agent loop and
HTTP layers are orchestration over sockets, where per-function recording proves little.

Decision: units with pure, deterministic logic (path safety, file read/edit/list/tree/glob,
HTML-to-text, store merge/persist, skills parsing/scanning, GitHub request/response shaping,
provider URL/header/model parsing, tool-call parsing, MCP JSON-RPC) are ported with
`bridge` + `record` + `diff` + `gate` against the JS. Socket-bound layers (remote HTTP
routes, SSE streaming, agent turn loop, MCP transport, DPAPI) are proved by
`app record --http` + `app replay` plus Rust integration tests with a local fake provider.

Consequences: every unit still has a machine-checked proof; only the proof kind differs.
A unit that straddles both is split.

## ADR-008: The front door is the remote server; the Tauri shell hosts it

Status: accepted (2026-12-04)

Context: `app front-door` scaffolds an axum service, which matches the recordable entry
point (`electron/remote.js`) but not the desktop shell.

Decision: `rust/app` is the axum remote server, scaffolded by `app front-door` and wired unit
by unit with `app wire`. The Tauri desktop crate (`rust/desktop`, added in the shell wave)
depends on the ported libraries and starts the same axum router in-process on the configured
port, instead of spawning a second binary. `app replay`/`app wire` remain the gate for the
server surface; the shell has its own Rust tests.

Consequences: the server is ported first and gates every later wave. The Tauri crate is not
scaffolded by `app front-door` and must not be overwritten by it.

## ADR-009: Recording runs headless, with a fixed pairing code

Status: accepted (2026-12-04)

Context: `RemoteServer` needs Electron-free construction and deterministic auth to be
recordable. Its pairing code and tokens are random per start, which would make every
authenticated case unrecordable.

Decision: `rust/record/remote-original.mjs` starts `RemoteServer` with a stub core (fixed
project, fixed sessions, no LLM, no Electron) on `PORT`, then pins the pairing code
(`GC_PAIR_CODE`) and a bearer token (`GC_TOKEN`). The same env values are used when replaying
the Rust build.

Consequences: auth is still exercised (wrong code, missing token, valid token), while
random ids and timestamps become recorded noise. Provider "not ready" 409 and create-session
without a project are covered by Rust unit tests instead, because one server instance must
keep one constant provider state.

## ADR-010: The HTTP surface is hand-written, not `app wire`d

Status: accepted (2026-12-04)

Context: `bridge . electron/` keeps `RemoteServer` and `McpManager` in JavaScript, because
`bridge` cannot port a class with sockets and process handles. So no unit crate exists for
the remote routes, and `app wire` has nothing to wire. Also, wall-clock values cannot be
"recorded noise" for a wave-0 server that has no store yet.

Decision: `rust/app/src/http.rs` implements the whole remote surface by hand, in one axum
fallback handler, reproducing `remote.js`'s route order, percent-decoding and static
fallback. The state it reads sits behind `MemoryCore` (`src/memory.rs`), seeded to the
recording (ADR-009). `app replay --build` is still the gate, and the fallback/proxy path
stays in `src/original.rs` but is no longer routable.

Consequences: replay proves the surface byte-for-byte. Wave 3 must replace `MemoryCore`
with the real store and agent behind the same methods; until then the seeded sessions are
test state, not production data.

## ADR-011: `MemoryCore` is the seam for state

Status: accepted (2026-12-04)

Context: the original server reads settings, projects, sessions and run state through the
`core` object `main.js` passes in. That object is the only coupling between HTTP and the
rest of the app.

Decision: the Rust port has one `MemoryCore` with that same method set
(`settings`, `projects`, `sessions`, `session`, `save_session`, `delete_session`,
`is_running`, `provider_ready`, `set_auto_accept`, `respond`, `stop_agent`,
`start_agent`, `on_session`). Later waves swap the implementation, not the HTTP layer.

Consequences: the seam is explicit and testable. Seeded data must go when the real `Store`
arrives; replay cases keep the seeded shape as their fixture.
