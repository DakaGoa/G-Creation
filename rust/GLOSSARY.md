# Glossary

The original's terms, what they mean, and the name the Rust port uses. One thing, one name.

| Term | Meaning in the original | Rust name |
| --- | --- | --- |
| State | The whole persisted document: `settings`, `projects`, `sessions`, `meta` (`store.js`) | `Store` / `State` (`store::State`) |
| Settings | One flat settings object, deep-merged on every patch; unknown keys survive | `Settings` (map-backed for unknown keys) |
| Provider | The active model endpoint: `id`, `label`, `baseUrl`, `model`, plus `apiKeyEnc` | `Provider` / `ProviderConfig` |
| Provider key | An encrypted key remembered per provider id in `settings.providerKeys` | `provider_keys: BTreeMap<ProviderId, SealedSecret>` |
| Custom provider | A user-added endpoint in `settings.customProviders`, id `custom:<uuid>` | `CustomProvider` |
| Sealed secret | `enc:<base64>` (DPAPI) or `plain:<base64>` | `SealedSecret` (`seal`/`open`) |
| Project | A folder the user opened, with id, name, path, colour | `Project` |
| Session | One conversation: messages, transcript, todos, model | `Session` |
| Transcript | Raw provider messages (system/user/assistant/tool), the model's memory | `TranscriptEntry` |
| Message | A rendered turn with `blocks` (text, reasoning, tools) | `Message` / `Block` |
| Block | `text`, `reasoning` or `tools` — the unit the UI renders | `Block` enum |
| Tool call | One invocation with id, name, args, status, result, meta | `ToolCall` |
| Todo | A checklist item (`pending`/`in_progress`/`completed`) | `Todo` |
| Skill | A folder with `SKILL.md` frontmatter plus resources | `Skill` |
| MCP server | An external tool server (`stdio` or `http`) with status and tools | `McpServer` / `McpServerState` |
| Namespaced tool | `mcp__<server-slug>_<tool>`, how MCP tools reach the model | `function_name()` |
| Remote access | Phone pairing over HTTP: code → token, SSE events, JSON routes | `RemoteServer` |
| Pairing code | Rotating 8-char code shown on the desktop, exchanged for a token | `PairingCode` |
| Token | Bearer token a paired phone keeps | `PairingToken` |
| Safe path | A project-relative path that cannot escape the project root | `safe_path()` |
| Auto-accept | Settings flag that skips approval for write/edit/run | `auto_accept` |
| Approval | A pending allow/always/deny decision for a tool call | `Approval` |
| Background command | A spawned process that outlives its tool call | `BackgroundProcess` |
| Route | Upstream provider/model reported by FreeLLMAPI headers | `RouteInfo` |
| Interaction | Google's server-side conversation id used instead of replaying tools | `interaction_id` |
| Clip | Truncate a tool result at 60,000 characters | `clip()` |
