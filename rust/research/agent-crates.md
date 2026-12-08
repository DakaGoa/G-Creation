# Agent / streaming / MCP crates

Sources: https://docs.rs/reqwest/latest/reqwest/struct.Response.html ·
https://docs.rs/eventsource-stream/latest/eventsource_stream/trait.Eventsource.html ·
https://html.spec.whatwg.org/multipage/server-sent-events.html ·
https://docs.rs/tokio/latest/tokio/task/struct.AbortHandle.html ·
https://docs.rs/tokio-util/latest/tokio_util/sync/struct.CancellationToken.html ·
https://docs.rs/async-openai/latest/async_openai/config/struct.OpenAIConfig.html ·
https://docs.rs/rmcp/latest/rmcp/ · https://github.com/modelcontextprotocol/rust-sdk ·
https://docs.rs/axum/latest/axum/response/sse/struct.KeepAlive.html ·
https://docs.rs/axum/latest/axum/extract/struct.DefaultBodyLimit.html ·
https://docs.rs/rig-core/latest/rig_core/providers/gemini/interactions_api/index.html

## Streaming chat completions

- `reqwest` (`stream`, `json`, `rustls-tls`) + `futures-util`; `response.bytes_stream()`.
- `eventsource-stream` parses SSE from a byte stream (fields, multiline `data:`, CRLF). Use it
  for the OpenAI-compatible stream and treat `[DONE]` as the sentinel.
- **Do not** use `reqwest-eventsource`: it retries the request, and replaying a POST that already
  started a model turn is wrong.
- The JS original does not use a full SSE grammar: it buffers and splits on `\r?\n\r?\n`, then
  takes every `data:` line in the event. If a standards parser yields different frames, port the
  splitter literally (ADR-004 requires behavioral parity, not standards conformance).
- Tool-call deltas: accumulate per `index`; id and name may arrive once, `arguments` is a string
  fragment. Parse only the completed string. `async-openai` gives typed chunks and
  `OpenAIConfig::with_api_base` + `with_header`, but the assembly is still ours.

## Cancellation

`tokio_util::sync::CancellationToken` + `select!`, or `JoinHandle::abort()`. Dropping a
`JoinHandle` does **not** abort. Equivalent of the current per-session `AbortController`.

## Google Interactions

`/interactions?alt=sse`, event types `step.start`, `step.delta`, `interaction.completed`, plus
`previous_interaction_id` continuation. `rig-core` documents a Gemini Interactions provider
including SSE reassembly; adopting it means adopting rig's types. Recommendation: hand-write
this path (one function, ~120 lines) to keep the port faithful, and revisit rig only if the
schema grows.

## MCP client

`rmcp` is the official Rust SDK: features `client`, `transport-child-process` (spawn stdio) and
`transport-streamable-http-client-reqwest`. API: `list_all_tools`, `call_tool`, serve loop per
server. MCP stdio is newline-delimited JSON-RPC **with MCP lifecycle** (`initialize`,
`notifications/initialized`), not arbitrary JSON-RPC.

## axum (front door + embedded server)

- `axum::response::sse::{Sse, Event, KeepAlive}`; `KeepAlive::new().text(...).interval(...)`.
  axum sets `Content-Type: text/event-stream` and `Cache-Control: no-cache`; override headers to
  match the original (`no-store`, `Connection: keep-alive`, `X-Accel-Buffering: no`).
- `Json<T>` body limit defaults to **2 MiB**; the original caps at 512 KiB (`MAX_BODY`) and
  answers `413 {"error":"Message too large"}` — set `DefaultBodyLimit::max(512*1024)` and check
  the rejection shape.
- `Json` rejection details differ from the original's `readBody` (which returns `{}` for invalid
  JSON, and `{}` for an empty body): read `Bytes` and parse manually.

## Traps

- HTTP chunks are not SSE frames; keep a partial buffer.
- Multiline `data:` joins with `\n` in standards parsers.
- axum's default rejections carry different bodies/status text than the original.
