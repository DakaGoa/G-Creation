import { useEffect, useState } from "react";
import {
  AlertTriangle, Cable, Check, ChevronDown, ChevronRight, FileEdit, FilePlus2, FolderTree, Globe, ListChecks, Loader2,
  Pencil, Play, RotateCcw, Search, ShieldQuestion, SquareTerminal, Undo2,
} from "lucide-react";
import type { ChatMessage, ToolCall } from "@/types";
import { Markdown } from "@/lib/markdown";
import { useStore } from "@/state/store";
import { diffLines } from "@/lib/diff";

const TOOL_META: Record<string, { label: string; icon: typeof Play }> = {
  read_file: { label: "Read file", icon: FileEdit },
  write_file: { label: "Write file", icon: FilePlus2 },
  edit_file: { label: "Edit file", icon: FileEdit },
  list_files: { label: "List files", icon: FolderTree },
  search_files: { label: "Find files", icon: Search },
  search_text: { label: "Search text", icon: Search },
  web_fetch: { label: "Fetch URL", icon: Globe },
  run_command: { label: "Run command", icon: SquareTerminal },
  update_todos: { label: "Update checklist", icon: Check },
  project_check: { label: "Check", icon: ListChecks },
};

function toolTarget(tool: ToolCall) {
  if (tool.name.startsWith("mcp__")) return tool.meta?.server ? `${tool.meta.server} · ${tool.meta.tool}` : tool.name.split("__").slice(1).join(" · ");
  const args = tool.args || {};
  return args.path || args.command || args.pattern || args.url || "";
}

function StatusPill({ tool }: { tool: ToolCall }) {
  if (tool.status === "awaiting") {
    return <span className="pill warn"><ShieldQuestion size={11} /> Waiting for approval</span>;
  }
  if (tool.status === "running") {
    return <span className="pill info"><Loader2 size={11} className="spin" /> Running</span>;
  }
  if (tool.status === "error") {
    return <span className="pill error"><AlertTriangle size={11} /> Failed</span>;
  }
  return <span className="pill ok"><Check size={11} /> Done</span>;
}

export function ToolCard({ tool }: { tool: ToolCall }) {
  const { respond } = useStore();
  const [open, setOpen] = useState(tool.status === "awaiting");
  // The card exists before it asks: open it then, so the diff being approved is in view.
  useEffect(() => {
    if (tool.status === "awaiting") setOpen(true);
  }, [tool.status]);
  const isMcp = tool.name.startsWith("mcp__");
  const meta = isMcp ? { label: "MCP tool", icon: Cable } : TOOL_META[tool.name] ?? { label: tool.name, icon: Play };
  const Icon = meta.icon;
  const diff = tool.meta?.before !== undefined && tool.meta?.after !== undefined ? diffLines(tool.meta.before, tool.meta.after) : null;

  return (
    <div className={`tool-card ${tool.status}`}>
      <button className="tool-head" onClick={() => setOpen(!open)} type="button">
        <span className="tool-icon"><Icon size={13} /></span>
        <span className="tool-title">{meta.label}</span>
        <span className="tool-target mono">{toolTarget(tool)}</span>
        <span className="tool-spacer" />
        <StatusPill tool={tool} />
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>

      {tool.status === "awaiting" && (
        <div className="approval">
          <p>The agent wants to {meta.label.toLowerCase()} <code className="mono">{toolTarget(tool)}</code>.</p>
          <div className="approval-actions">
            <button className="btn primary sm" onClick={() => void respond(tool.id, "allow")} type="button">Approve</button>
            {tool.name === "web_fetch" && (
              <button className="btn ghost sm" onClick={() => void respond(tool.id, "site")} type="button" title="Fetch from this site from now on without asking">
                Allow this site
              </button>
            )}
            <button className="btn ghost sm" onClick={() => void respond(tool.id, "always")} type="button">Always allow</button>
            <button className="btn danger-ghost sm" onClick={() => void respond(tool.id, "deny")} type="button">Deny</button>
          </div>
        </div>
      )}

      {open && (
        <div className="tool-body">
          {diff && diff.length > 0 ? (
            <div className="diff">
              {diff.map((line, index) => (
                <div key={index} className={`diff-line ${line.type}`}>
                  <span className="diff-no">{line.type === "add" ? line.newNo : line.oldNo ?? ""}</span>
                  <span className="diff-sign">{line.type === "add" ? "+" : line.type === "remove" ? "-" : " "}</span>
                  <span className="diff-text">{line.text || " "}</span>
                </div>
              ))}
            </div>
          ) : (
            <pre className="tool-output mono">{tool.output || tool.result || "No output yet."}</pre>
          )}
          {diff && tool.result && <p className="tool-result-note">{tool.result}</p>}
        </div>
      )}
    </div>
  );
}

/** Next steps the agent offered at the end of its turn; the checked ones go back as one message. */
function Followups({ sessionId, items }: { sessionId: string; items: string[] }) {
  const { send } = useStore();
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (item: string) =>
    setPicked((prev) => (prev.includes(item) ? prev.filter((value) => value !== item) : [...prev, item]));
  const done = () => {
    const chosen = items.filter((item) => picked.includes(item));
    if (!chosen.length) return;
    const text = chosen.length === 1 ? chosen[0] : `Work on these next:\n${chosen.map((item, i) => `${i + 1}. ${item}`).join("\n")}`;
    setPicked([]);
    void send(sessionId, text);
  };

  return (
    <div className="followups" role="group" aria-label="Suggested next steps">
      <span className="followups-title">Next steps</span>
      {items.map((item) => (
        <label key={item} className="followup">
          <input type="checkbox" checked={picked.includes(item)} onChange={() => toggle(item)} />
          <span>{item}</span>
        </label>
      ))}
      <button className="btn primary sm" disabled={!picked.length} onClick={done} type="button">
        <Check size={12} /> Done{picked.length > 1 ? ` (${picked.length})` : ""}
      </button>
    </div>
  );
}

function MessageFooter({ message }: { message: ChatMessage }) {
  const { settings } = useStore();
  const seconds = message.durationMs ? Math.max(1, Math.round(message.durationMs / 1000)) : null;
  return (
    <div className="msg-foot">
      <span>{settings.provider.model}</span>
      {message.route && (
        <span
          className="msg-route"
          title={`FreeLLMAPI routed this reply${message.route.via ? ` via ${message.route.via}` : ""}${message.route.model ? ` · ${message.route.model}` : ""}`}
        >
          via {message.route.via || message.route.model}
          {message.route.via && message.route.model ? ` · ${message.route.model}` : ""}
        </span>
      )}
      {seconds && <span>{seconds}s</span>}
      {message.usage && <span>{message.usage.total_tokens.toLocaleString()} tokens</span>}
    </div>
  );
}

export function Message({ message }: { message: ChatMessage }) {
  const { running, active, checkpoints, retry, revert, branchFrom } = useStore();
  const [showThinking, setShowThinking] = useState(false);
  // The draft while an earlier message is being edited, else null.
  const [editing, setEditing] = useState<string | null>(null);
  const isRunning = active ? !!running[active.id] : false;
  const messages = active?.messages ?? [];
  const index = messages.findIndex((item) => item.id === message.id);
  const isLast = index === messages.length - 1;
  // A turn's checkpoint is stamped when its run starts: after this message was created, before the next one.
  const nextAt = messages[index + 1]?.createdAt ?? Infinity;
  const turn = message.role === "assistant" ? checkpoints.find((item) => item.at >= message.createdAt && item.at < nextAt) : undefined;

  const undo = () => {
    if (!active || !turn) return;
    const count = `${turn.files.length} file${turn.files.length === 1 ? "" : "s"}`;
    const ok = window.confirm(
      `Undo this turn's changes to ${count}?\n\nFiles it changed go back to how they were before the turn; files it created are deleted. ` +
        "Edits made to those files since then are lost.",
    );
    if (ok) void revert(active.id, turn.turnId);
  };

  const undoFile = (file: { path: string; created: boolean }) => {
    if (!active || !turn) return;
    const ok = window.confirm(
      `Undo this turn's changes to ${file.path}?\n\n` +
        (file.created ? "The turn created this file, so it is deleted. " : "It goes back to how it was before the turn. ") +
        "Edits made to it since then are lost. The turn's other files stay as they are.",
    );
    if (ok) void revert(active.id, turn.turnId, file.path);
  };

  if (message.role === "user") {
    const said = message.blocks.map((block) => (block.kind === "text" ? block.text : "")).join("").trim();
    const runEdited = () => {
      const text = (editing ?? "").trim();
      setEditing(null);
      if (active && text) void branchFrom(active.id, message.id, text);
    };
    if (editing !== null) {
      return (
        <div className="message user">
          <div className="user-edit">
            <textarea
              value={editing}
              onChange={(event) => setEditing(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setEditing(null);
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) runEdited();
              }}
              rows={Math.min(10, Math.max(2, editing.split("\n").length))}
              aria-label="Edit this message"
              autoFocus
            />
            <span className="user-edit-hint">
              Runs as a new chat from this point. This chat stays as it is, and files changed after this message are not undone.
            </span>
            <div className="user-edit-actions">
              <button className="btn ghost sm" onClick={() => setEditing(null)} type="button">Cancel</button>
              <button className="btn primary sm" disabled={!editing.trim()} onClick={runEdited} type="button">Run as new chat</button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="message user">
        {!said.startsWith("$ ") && (
          <button className="icon-btn tiny user-edit-btn" onClick={() => setEditing(said)} aria-label="Edit and run again" title="Edit and run again as a new chat" type="button">
            <Pencil size={12} />
          </button>
        )}
        <div className="user-bubble">
          {message.blocks.map((block, index) =>
            block.kind === "text" ? <p key={index}>{block.text}</p> : null,
          )}
          {message.images?.map((image, index) => (
            <img key={index} className="user-image" src={image.dataUrl} alt={image.name} />
          ))}
          {message.attachments && message.attachments.length > 0 && (
            <div className="user-attachments">
              {message.attachments.map((file) => (
                <span key={file.path} className="attachment-chip"><FilePlus2 size={11} /> {file.name}</span>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  const hasContent = message.blocks.some((block) => (block.kind === "text" && block.text.trim()) || block.kind === "tools");
  const followups = message.blocks.flatMap((block) =>
    block.kind === "tools" ? block.tools.flatMap((tool) => (tool.name === "suggest_followups" ? tool.meta?.items ?? [] : [])) : [],
  );

  return (
    <div className="message assistant">
      <div className="assistant-rail">
        <span className="assistant-avatar">G</span>
      </div>
      <div className="assistant-body">
        {message.blocks.map((block, index) => {
          if (block.kind === "reasoning") {
            return (
              <div key={index} className="reasoning">
                <button className="reasoning-toggle" onClick={() => setShowThinking(!showThinking)} type="button">
                  {showThinking ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Reasoning
                </button>
                {showThinking && <div className="reasoning-text">{block.text}</div>}
              </div>
            );
          }
          if (block.kind === "text") {
            return block.text.trim() ? <Markdown key={index} text={block.text} /> : null;
          }
          // Follow-ups render as checkboxes below the reply, not as a tool card.
          const shown = block.tools.filter((tool) => tool.name !== "suggest_followups");
          return shown.length ? (
            <div key={index} className="tool-group">
              {shown.map((tool) => <ToolCard key={tool.id} tool={tool} />)}
            </div>
          ) : null;
        })}

        {!hasContent && isRunning && (
          <div className="thinking">
            <span className="thinking-dots"><i /><i /><i /></span>
            Working…
          </div>
        )}

        {message.error && (
          <div className="error-block">
            <AlertTriangle size={14} />
            <div>
              <strong>Request failed</strong>
              <p>{message.error}</p>
            </div>
            {isLast && !isRunning && active && (
              <button className="btn ghost sm" onClick={() => void retry(active.id)} type="button">
                <RotateCcw size={12} /> Retry
              </button>
            )}
          </div>
        )}

        {(message.usage || message.durationMs !== undefined) && <MessageFooter message={message} />}

        {turn && !(isLast && isRunning) && (
          <div className="msg-undo">
            <div className="undo-files">
              Changed
              {turn.files.map((file) => (
                <span key={file.path} className="undo-file">
                  <span className="mono">{file.path}</span>
                  {turn.files.length > 1 && (
                    <button
                      className="icon-btn tiny"
                      onClick={() => undoFile(file)}
                      aria-label={`Undo changes to ${file.path}`}
                      title={`Undo changes to ${file.path} only`}
                      type="button"
                    >
                      <Undo2 size={11} />
                    </button>
                  )}
                </span>
              ))}
            </div>
            <button className="btn ghost sm" onClick={undo} type="button">
              <Undo2 size={12} /> Undo changes
            </button>
          </div>
        )}

        {isLast && !isRunning && active && followups.length > 0 && <Followups sessionId={active.id} items={followups} />}
      </div>
    </div>
  );
}
