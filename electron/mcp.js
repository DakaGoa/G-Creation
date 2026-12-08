import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * Minimal MCP client for G-Creation.
 *
 * Supports stdio servers (command + args + env) and streamable HTTP servers
 * (POST JSON-RPC with optional SSE responses). Connections are managed per
 * server, tools are cached after initialization and refreshed on demand.
 */

const PROTOCOL_VERSION = "2024-11-05";
const CLIENT_INFO = { name: "g-creation", version: "1.0.0" };
const INIT_TIMEOUT = 30_000;
const CALL_TIMEOUT = 90_000;

const slug = (value) =>
  String(value || "server")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32) || "server";

function quoteWin(value) {
  return `"${String(value).replace(/"/g, '\\"')}"`;
}

/** Resolve a bare command name against PATH + PATHEXT so `npx` finds `npx.cmd`. */
function resolveCommand(command) {
  if (process.platform !== "win32") return command;
  if (/[\\/]/.test(command) || /\.[a-z0-9]{2,4}$/i.test(command)) return command;
  const exts = (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean);
  const dirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    // Prefer real executables/scripts; the extension-less `npx` shell script cannot be spawned on Windows.
    for (const name of [...exts.map((ext) => command + ext.toLowerCase()), command]) {
      const full = path.join(dir, name);
      try {
        if (fs.statSync(full).isFile()) return full;
      } catch {}
    }
  }
  return command;
}

function spawnSpec(server) {
  const raw = String(server.command || "").trim();
  const args = Array.isArray(server.args) ? server.args.map(String) : [];
  if (!raw) throw new Error("No command configured");
  const command = resolveCommand(raw);
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(command)) {
    // cmd.exe needs the whole command wrapped in an extra pair of quotes so paths
    // with spaces survive; verbatim arguments stop Node escaping our quotes.
    const line = `"${[command, ...args].map(quoteWin).join(" ")}"`;
    return { file: process.env.COMSPEC || "cmd.exe", args: ["/d", "/s", "/c", line], verbatim: true };
  }
  return { file: command, args };
}

function timeout(promise, ms, message) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]);
}

function extractText(result) {
  if (!result) return "";
  if (typeof result === "string") return result;
  if (Array.isArray(result.content)) {
    const parts = result.content.map((item) => {
      if (!item || typeof item !== "object") return String(item);
      if (item.type === "text") return item.text || "";
      if (item.type === "resource") return item.resource?.text || item.resource?.uri || "[resource]";
      if (item.type === "image") return `[image ${item.mimeType || ""}]`.trim();
      return JSON.stringify(item);
    });
    return parts.filter(Boolean).join("\n");
  }
  if (typeof result.text === "string") return result.text;
  return JSON.stringify(result, null, 1);
}

class StdioTransport {
  constructor(server) {
    this.server = server;
    this.pending = new Map();
    this.nextId = 1;
    this.buffer = "";
    this.notifications = [];
    this.closed = false;
  }

  async start(onNotification) {
    const spec = spawnSpec(this.server);
    this.onNotification = onNotification;
    this.child = spawn(spec.file, spec.args, {
      env: { ...process.env, ...(this.server.env || {}) },
      cwd: this.server.cwd || undefined,
      windowsHide: true,
      windowsVerbatimArguments: !!spec.verbatim,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child.on("error", (error) => this.failAll(error));
    this.child.on("exit", (code, signal) => {
      if (this.closed) return;
      const detail = this.lastStderr ? `: ${this.lastStderr.split(/\r?\n/).filter(Boolean).slice(-2).join(" ")}` : "";
      this.failAll(new Error(`Server exited (${code ?? signal ?? "unknown"})${detail}`));
      this.onExit?.();
    });
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk) => this.onData(chunk));
    this.child.stderr.setEncoding("utf8");
    this.child.stderr.on("data", (chunk) => {
      const text = String(chunk).trim();
      if (text) this.lastStderr = text.slice(-2000);
    });
  }

  onData(chunk) {
    this.buffer += chunk;
    let index;
    while ((index = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      this.dispatch(message);
    }
  }

  dispatch(message) {
    if (message.id !== undefined && (message.result !== undefined || message.error !== undefined)) {
      const entry = this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message || JSON.stringify(message.error)));
      else entry.resolve(message.result);
      return;
    }
    if (message.id !== undefined && message.method) {
      // Server-initiated request we do not implement.
      this.write({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Not supported" } });
      return;
    }
    if (message.method) {
      if (message.method === "notifications/tools/list_changed") this.onToolsChanged?.();
      this.onNotification?.(message);
    }
  }

  write(payload) {
    if (!this.child?.stdin?.writable) throw new Error("Connection is not writable");
    this.child.stdin.write(JSON.stringify(payload) + "\n");
  }

  request(method, params, ms = CALL_TIMEOUT) {
    const id = this.nextId++;
    const promise = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    try {
      this.write({ jsonrpc: "2.0", id, method, params });
    } catch (error) {
      this.pending.delete(id);
      return Promise.reject(error);
    }
    // A timed-out call would otherwise stay in `pending` until the server closes.
    return timeout(promise, ms, `${method} timed out`).finally(() => this.pending.delete(id));
  }

  notify(method, params) {
    this.write({ jsonrpc: "2.0", method, params });
  }

  failAll(error) {
    for (const [, entry] of this.pending) entry.reject(error);
    this.pending.clear();
  }

  async close() {
    this.closed = true;
    this.failAll(new Error("Connection closed"));
    try {
      this.child?.stdin?.end();
    } catch {}
    try {
      this.child?.kill();
    } catch {}
  }
}

class HttpTransport {
  constructor(server) {
    this.server = server;
    this.nextId = 1;
    this.sessionId = null;
  }

  headers() {
    return {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(this.server.headers || {}),
      ...(this.sessionId ? { "mcp-session-id": this.sessionId } : {}),
    };
  }

  async parseResponse(response, id) {
    const type = response.headers.get("content-type") || "";
    const session = response.headers.get("mcp-session-id");
    if (session) this.sessionId = session;

    if (type.includes("text/event-stream")) {
      const text = await response.text();
      for (const event of text.split(/\r?\n\r?\n/)) {
        for (const line of event.split(/\r?\n/)) {
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const message = JSON.parse(payload);
            if (id === undefined || message.id === id) {
              if (message.error) throw new Error(message.error.message || "MCP error");
              return message.result;
            }
          } catch (error) {
            if (error instanceof SyntaxError) continue;
            throw error;
          }
        }
      }
      return undefined;
    }

    if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
    const text = await response.text();
    if (!text.trim()) return undefined;
    const message = JSON.parse(text);
    if (Array.isArray(message)) {
      const hit = message.find((m) => m.id === id) || message[0];
      if (hit?.error) throw new Error(hit.error.message || "MCP error");
      return hit?.result;
    }
    if (message.error) throw new Error(message.error.message || "MCP error");
    return message.result;
  }

  async request(method, params, ms = CALL_TIMEOUT) {
    const id = this.nextId++;
    const url = String(this.server.url || "");
    if (!/^https?:\/\//i.test(url)) throw new Error("Invalid server URL");
    const run = async () => {
      const response = await fetch(url, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      });
      return this.parseResponse(response, id);
    };
    return timeout(run(), ms, `${method} timed out`);
  }

  async notify(method, params) {
    const url = String(this.server.url || "");
    await fetch(url, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ jsonrpc: "2.0", method, params }),
    }).catch(() => {});
  }

  async close() {
    const url = String(this.server.url || "");
    const session = this.sessionId;
    if (!url || !session) return;
    await fetch(url, { method: "DELETE", headers: this.headers() }).catch(() => {});
  }
}

export class McpManager {
  constructor({ getServers, onUpdate }) {
    this.getServers = getServers;
    this.onUpdate = onUpdate;
    this.connections = new Map();
  }

  snapshot() {
    const configs = this.getServers();
    return configs.map((config) => {
      const conn = this.connections.get(config.id);
      return {
        ...config,
        status: config.enabled === false ? "disabled" : conn?.status || "connecting",
        error: conn?.error || null,
        tools: conn?.tools || [],
      };
    });
  }

  publish() {
    this.onUpdate?.(this.snapshot());
  }

  async startAll() {
    for (const server of this.getServers()) {
      if (server.enabled !== false) void this.connect(server.id);
    }
  }

  async connect(id) {
    const config = this.getServers().find((server) => server.id === id);
    if (!config) return;
    await this.disconnect(id);

    const conn = { status: "connecting", error: null, tools: [], transport: null, serverName: config.name };
    this.connections.set(id, conn);
    this.publish();

    const transport = config.transport === "http" ? new HttpTransport(config) : new StdioTransport(config);
    conn.transport = transport;

    try {
      if (transport instanceof StdioTransport) {
        await transport.start();
        transport.onExit = () => {
          const live = this.connections.get(id);
          if (!live || live.transport !== transport) return;
          live.status = "error";
          live.error = live.error || "Server process exited";
          live.tools = [];
          this.publish();
        };
        transport.onToolsChanged = () => {
          void this.refreshTools(id, true).catch(() => {});
        };
      }

      await transport.request(
        "initialize",
        { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: { listChanged: true } }, clientInfo: CLIENT_INFO },
        INIT_TIMEOUT,
      );
      await transport.notify("notifications/initialized", {});

      const list = await transport.request("tools/list", {}, INIT_TIMEOUT);
      conn.tools = normalizeTools(list?.tools);
      conn.serverInfo = undefined;
      conn.status = "connected";
      conn.error = null;
      this.publish();
    } catch (error) {
      conn.status = "error";
      conn.error = error?.message || String(error);
      conn.tools = [];
      this.publish();
      try {
        await transport.close();
      } catch {}
    }
  }

  async refreshTools(id, publish = true) {
    const conn = this.connections.get(id);
    const config = this.getServers().find((server) => server.id === id);
    if (!conn || !config || conn.status !== "connected" || !conn.transport) return;
    const list = await conn.transport.request("tools/list", {}, INIT_TIMEOUT);
    conn.tools = normalizeTools(list?.tools);
    if (publish) this.publish();
  }

  async disconnect(id) {
    const conn = this.connections.get(id);
    if (!conn) return;
    this.connections.delete(id);
    try {
      await conn.transport?.close();
    } catch {}
  }

  async remove(id) {
    await this.disconnect(id);
    this.publish();
  }

  async restart(id) {
    const config = this.getServers().find((server) => server.id === id);
    if (!config) return;
    if (config.enabled === false) {
      await this.disconnect(id);
      this.publish();
      return;
    }
    await this.connect(id);
  }

  /** Tools in LLM function-calling shape, namespaced per server. */
  toolDefinitions() {
    const defs = [];
    for (const config of this.getServers()) {
      if (config.enabled === false) continue;
      const conn = this.connections.get(config.id);
      if (!conn || conn.status !== "connected") continue;
      const prefix = `mcp__${slug(config.name)}`;
      for (const tool of conn.tools) {
        defs.push({
          functionName: `${prefix}__${slug(tool.name)}`,
          serverId: config.id,
          serverName: config.name,
          toolName: tool.name,
          description: tool.description || `${tool.name} (MCP server: ${config.name})`,
          inputSchema: tool.inputSchema,
          autoApprove: !!config.autoApprove,
        });
      }
    }
    return defs;
  }

  async callTool(serverId, toolName, args) {
    let conn = this.connections.get(serverId);
    if (!conn || conn.status !== "connected" || !conn.transport) {
      // One reconnect attempt keeps a crashed or restarted server from ending the turn.
      const config = this.getServers().find((server) => server.id === serverId);
      if (config && config.enabled !== false) {
        await this.connect(serverId);
        conn = this.connections.get(serverId);
      }
    }
    if (!conn || conn.status !== "connected" || !conn.transport) {
      const reason = conn?.error ? `: ${conn.error}` : "";
      throw new Error(`MCP server is not connected${reason}. Reconnect it in Settings → MCP servers.`);
    }
    const result = await conn.transport.request("tools/call", { name: toolName, arguments: args || {} });
    return { text: extractText(result), isError: !!result?.isError };
  }

  async closeAll() {
    for (const id of [...this.connections.keys()]) await this.disconnect(id);
  }

  /** Synchronous teardown for app quit; children must not outlive the window. */
  killAll() {
    for (const conn of this.connections.values()) {
      const child = conn.transport?.child;
      try {
        child?.stdin?.destroy();
      } catch {}
      try {
        child?.kill();
      } catch {}
      if (process.platform === "win32" && child?.pid) {
        try {
          // Detached so the tree kill still completes if the app exits immediately.
          spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
            windowsHide: true,
            stdio: "ignore",
            detached: true,
          }).unref();
        } catch {}
      }
    }
    this.connections.clear();
  }
}

function normalizeTools(tools) {
  if (!Array.isArray(tools)) return [];
  return tools
    .filter((tool) => tool && typeof tool.name === "string")
    .map((tool) => ({
      name: tool.name,
      description: tool.description || "",
      inputSchema: sanitizeSchema(tool.inputSchema),
    }));
}

/** Providers are strict about JSON Schema; drop unsupported keywords. */
function sanitizeSchema(schema) {
  if (!schema || typeof schema !== "object") return { type: "object", properties: {} };
  const clone = JSON.parse(JSON.stringify(schema));
  delete clone.$schema;
  if (!clone.type) clone.type = "object";
  return clone;
}
