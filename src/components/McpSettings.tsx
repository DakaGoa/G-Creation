import { useState } from "react";
import {
  AlertTriangle, Cable, ChevronDown, ChevronRight, Loader2, Pencil, Plus, RefreshCw, Server,
  ShieldCheck, Trash2, Wrench, X,
} from "lucide-react";
import { useStore } from "@/state/store";
import type { McpServerConfig, McpServerState } from "@/types";

type Draft = Partial<McpServerConfig> & { argsText?: string; envText?: string; headersText?: string };

const PRESETS: Array<{ label: string; draft: Draft }> = [
  {
    label: "Filesystem",
    draft: {
      name: "filesystem",
      transport: "stdio",
      command: "npx",
      argsText: "-y\n@modelcontextprotocol/server-filesystem\n.",
    },
  },
  {
    label: "Playwright",
    draft: { name: "playwright", transport: "stdio", command: "npx", argsText: "-y\n@playwright/mcp@latest" },
  },
  {
    label: "GitHub",
    draft: {
      name: "github",
      transport: "stdio",
      command: "npx",
      argsText: "-y\n@modelcontextprotocol/server-github",
      envText: "GITHUB_PERSONAL_ACCESS_TOKEN=",
    },
  },
  {
    // 21st.dev Magic: UI components from a prompt. The key comes from 21st.dev/magic/console.
    label: "21st.dev Magic",
    draft: { name: "21st-magic", transport: "stdio", command: "npx", argsText: "-y\n@21st-dev/magic@latest", envText: "API_KEY=" },
  },
];

const pairsToText = (pairs: Record<string, string> = {}) =>
  Object.entries(pairs)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

const textToPairs = (text = "") =>
  Object.fromEntries(
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && line.includes("="))
      .map((line) => {
        const index = line.indexOf("=");
        return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
      }),
  );

function statusLabel(server: McpServerState) {
  if (server.status === "connected") return `${server.tools.length} tool${server.tools.length === 1 ? "" : "s"}`;
  if (server.status === "connecting") return "Connecting…";
  if (server.status === "error") return "Failed";
  return "Disabled";
}

function ServerCard({
  server,
  onEdit,
}: {
  server: McpServerState;
  onEdit: (server: McpServerState) => void;
}) {
  const { toggleMcp, reconnectMcp, removeMcp } = useStore();
  const [open, setOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <div className={`mcp-card ${server.status}`}>
      <div className="mcp-card-row">
        <span className={`mcp-status ${server.status}`}>
          {server.status === "connecting" ? <Loader2 size={11} className="spin" /> : <span />}
        </span>

        <div className="mcp-main">
          <div className="mcp-name-row">
            <strong>{server.name}</strong>
            <span className="chip transport">{server.transport === "http" ? "HTTP" : "STDIO"}</span>
            {server.autoApprove && <span className="chip auto"><ShieldCheck size={10} /> auto-approve</span>}
          </div>
          <span className="mcp-target mono">
            {server.transport === "http" ? server.url || "No URL" : [server.command, ...(server.args || [])].join(" ") || "No command"}
          </span>
        </div>

        <span className={`mcp-toolcount ${server.status}`}>{statusLabel(server)}</span>

        <div className="mcp-actions">
          <button
            className="icon-btn tiny"
            onClick={() => void reconnectMcp(server.id)}
            aria-label="Reconnect"
            title="Reconnect"
            type="button"
          >
            <RefreshCw size={13} />
          </button>
          <button className="icon-btn tiny" onClick={() => onEdit(server)} aria-label="Edit server" title="Edit" type="button">
            <Pencil size={13} />
          </button>
          <button
            className={`switch tiny ${server.enabled ? "on" : ""}`}
            onClick={() => void toggleMcp(server.id, !server.enabled)}
            role="switch"
            aria-checked={server.enabled}
            aria-label={`Enable ${server.name}`}
            type="button"
          >
            <span />
          </button>
          {confirmDelete ? (
            <span className="mcp-confirm">
              <button onClick={() => void removeMcp(server.id)} type="button">Remove</button>
              <button onClick={() => setConfirmDelete(false)} type="button">Keep</button>
            </span>
          ) : (
            <button className="icon-btn tiny danger" onClick={() => setConfirmDelete(true)} aria-label="Remove server" type="button">
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>

      {server.error && (
        <div className="mcp-error">
          <AlertTriangle size={12} />
          <span>{server.error}</span>
        </div>
      )}

      {server.tools.length > 0 && (
        <>
          <button className="mcp-tools-toggle" onClick={() => setOpen(!open)} type="button">
            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            <Wrench size={12} />
            {open ? "Hide tools" : "Show tools"}
          </button>
          {open && (
            <ul className="mcp-tool-list">
              {server.tools.map((tool) => (
                <li key={tool.name}>
                  <code>{tool.name}</code>
                  {tool.description && <span>{tool.description}</span>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export function McpSettings() {
  const { mcp, saveMcp } = useStore();
  const [draft, setDraft] = useState<Draft | null>(null);

  const connected = mcp.filter((server) => server.status === "connected").length;
  const totalTools = mcp.reduce((sum, server) => sum + server.tools.length, 0);

  const openEditor = (server?: McpServerState) => {
    setDraft(
      server
        ? { ...server, argsText: (server.args || []).join("\n"), envText: pairsToText(server.env), headersText: pairsToText(server.headers) }
        : { name: "", transport: "stdio", command: "", argsText: "", envText: "", url: "", headersText: "", enabled: true, autoApprove: false },
    );
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    await saveMcp({
      id: draft.id,
      name: draft.name || "MCP server",
      transport: draft.transport === "http" ? "http" : "stdio",
      command: draft.command || "",
      args: (draft.argsText || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
      env: textToPairs(draft.envText),
      url: draft.url || "",
      headers: textToPairs(draft.headersText),
      enabled: draft.enabled !== false,
      autoApprove: !!draft.autoApprove,
    });
    setDraft(null);
  };

  if (draft) {
    return (
      <section className="settings-page">
        <h2>{draft.id ? "Edit MCP server" : "Add MCP server"}</h2>
        <p className="page-sub">
          G-Creation launches stdio servers locally or connects to a streamable HTTP MCP endpoint. Tools appear to the agent
          automatically.
        </p>

        <form className="settings-form mcp-form" onSubmit={(event) => void submit(event)}>
          <div className="mcp-form-grid">
            <label className="field">
              <span className="field-label">Name</span>
              <input
                value={draft.name || ""}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                placeholder="filesystem"
                required
              />
            </label>

            <div className="field">
              <span className="field-label">Transport</span>
              <div className="segmented">
                {(["stdio", "http"] as const).map((transport) => (
                  <button
                    key={transport}
                    type="button"
                    className={draft.transport === transport ? "active" : ""}
                    onClick={() => setDraft({ ...draft, transport })}
                  >
                    {transport}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {draft.transport === "http" ? (
            <>
              <label className="field">
                <span className="field-label">Endpoint URL</span>
                <input
                  value={draft.url || ""}
                  onChange={(event) => setDraft({ ...draft, url: event.target.value })}
                  placeholder="https://example.com/mcp"
                  spellCheck={false}
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Headers <em>one KEY=value per line</em></span>
                <textarea
                  value={draft.headersText || ""}
                  onChange={(event) => setDraft({ ...draft, headersText: event.target.value })}
                  placeholder="Authorization=Bearer …"
                  rows={2}
                  spellCheck={false}
                />
              </label>
            </>
          ) : (
            <>
              <label className="field">
                <span className="field-label">Command</span>
                <input
                  value={draft.command || ""}
                  onChange={(event) => setDraft({ ...draft, command: event.target.value })}
                  placeholder="npx"
                  spellCheck={false}
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Arguments <em>one per line</em></span>
                <textarea
                  value={draft.argsText || ""}
                  onChange={(event) => setDraft({ ...draft, argsText: event.target.value })}
                  placeholder={"-y\n@modelcontextprotocol/server-filesystem\n."}
                  rows={3}
                  spellCheck={false}
                />
              </label>
              <label className="field">
                <span className="field-label">Environment <em>one KEY=value per line</em></span>
                <textarea
                  value={draft.envText || ""}
                  onChange={(event) => setDraft({ ...draft, envText: event.target.value })}
                  placeholder="GITHUB_PERSONAL_ACCESS_TOKEN="
                  rows={2}
                  spellCheck={false}
                />
              </label>
            </>
          )}

          <div className="setting-group">
            <label className="setting-row">
              <span className="setting-copy">
                <span className="setting-label">Enabled</span>
                <span className="setting-detail">Connect this server when G-Creation starts.</span>
              </span>
              <button
                className={`switch ${draft.enabled !== false ? "on" : ""}`}
                type="button"
                role="switch"
                aria-checked={draft.enabled !== false}
                onClick={() => setDraft({ ...draft, enabled: draft.enabled === false })}
              >
                <span />
              </button>
            </label>
            <label className="setting-row">
              <span className="setting-copy">
                <span className="setting-label">Auto-approve tool calls</span>
                <span className="setting-detail">Skip the approval prompt for this server's tools.</span>
              </span>
              <button
                className={`switch ${draft.autoApprove ? "on" : ""}`}
                type="button"
                role="switch"
                aria-checked={!!draft.autoApprove}
                onClick={() => setDraft({ ...draft, autoApprove: !draft.autoApprove })}
              >
                <span />
              </button>
            </label>
          </div>

          <div className="form-actions">
            <button className="btn primary" type="submit">{draft.id ? "Save and reconnect" : "Add server"}</button>
            <button className="btn ghost" type="button" onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </form>
      </section>
    );
  }

  return (
    <section className="settings-page">
      <h2>MCP servers</h2>
      <p className="page-sub">
        Model Context Protocol servers extend the agent with external tools — files, databases, browsers, issue trackers.
        {mcp.length > 0 && <> <strong>{connected}</strong> connected · <strong>{totalTools}</strong> tools exposed.</>}
      </p>

      {mcp.length === 0 ? (
        <div className="mcp-empty">
          <Cable size={18} />
          <div>
            <strong>No MCP servers yet</strong>
            <p>Add a server to give the agent new tools. Start from an example:</p>
            <div className="mcp-presets">
              {PRESETS.map((preset) => (
                <button key={preset.label} onClick={() => setDraft({ ...preset.draft, enabled: true })} type="button">
                  <Plus size={11} /> {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="mcp-list">
            {mcp.map((server) => (
              <ServerCard key={server.id} server={server} onEdit={(item) => openEditor(item)} />
            ))}
          </div>
          <div className="mcp-actions-bar">
            <button className="btn ghost sm" onClick={() => openEditor()} type="button">
              <Plus size={12} /> Add server
            </button>
            <div className="mcp-presets compact">
              {PRESETS.map((preset) => (
                <button key={preset.label} onClick={() => setDraft({ ...preset.draft, enabled: true })} type="button">
                  <Server size={11} /> {preset.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      <p className="mcp-hint">
        <X size={11} /> Tools from MCP servers ask for approval before running, unless auto-approve is enabled for that server.
      </p>
    </section>
  );
}
