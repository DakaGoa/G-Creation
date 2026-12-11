import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOBILE_DIR = path.join(__dirname, "mobile");
const MAX_BODY = 512 * 1024;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Wrong pairing codes in a row before pairing is locked and the code replaced. */
const MAX_PAIR_FAILURES = 5;
const PAIR_LOCK_MS = 60_000;
/** A paired phone is forgotten after this long without being seen. */
const TOKEN_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** How often to look for Tailscale again while phone access is on but Tailscale is not. */
const RETRY_MS = 30_000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
};

const uid = () => crypto.randomUUID();
/** Tokens are 24 random bytes, so a plain hash is enough: the saved file can't be turned back into a working token. */
const hashToken = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");

function makeCode() {
  const bytes = crypto.randomBytes(6);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export function titleFrom(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "New session";
  return clean.length <= 52 ? clean : clean.slice(0, 49).trimEnd() + "…";
}

function lanAddresses() {
  const found = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      found.push(entry.address);
    }
  }
  const rank = (ip) => (ip.startsWith("192.168.") ? 0 : ip.startsWith("10.") ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  return found.sort((a, b) => rank(a) - rank(b));
}

let tailscaleCache = { at: 0, ip: "" };

/**
 * Tailscale gives the phone a stable address even outside the home network.
 * The settings page asks every few seconds, so answers are reused for a minute; `fresh` skips that.
 */
function tailscaleAddress({ fresh = false } = {}) {
  if (!fresh && Date.now() - tailscaleCache.at < 60_000) return Promise.resolve(tailscaleCache.ip);
  return new Promise((resolve) => {
    execFile("tailscale", ["ip", "-4"], { timeout: 2500, windowsHide: true }, (error, stdout) => {
      const first = error ? "" : String(stdout || "").trim().split(/\r?\n/)[0] || "";
      const ip = /^\d+\.\d+\.\d+\.\d+$/.test(first) ? first : "";
      tailscaleCache = { at: Date.now(), ip };
      resolve(ip);
    });
  });
}

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

/** Turns a stored session into the compact shape the phone needs. */
export function phoneSession(session) {
  if (!session) return null;
  return {
    id: session.id,
    title: session.title,
    projectId: session.projectId,
    projectPath: session.projectPath,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    pinned: !!session.pinned,
    model: session.model || "",
    todos: Array.isArray(session.todos) ? session.todos : [],
    messages: (session.messages || []).map((message) => ({
      id: message.id,
      role: message.role,
      blocks: message.blocks || [],
      createdAt: message.createdAt,
      usage: message.usage,
      route: message.route,
      durationMs: message.durationMs,
      error: message.error,
    })),
  };
}

export class RemoteServer {
  constructor(core) {
    this.core = core;
    this.server = null;
    this.code = makeCode();
    /** Paired phones by token hash. Saved, so a restart (an update) doesn't sign them out; the token itself never is. */
    const saved = core.savedDevices?.() || [];
    this.tokens = new Map(saved.filter((record) => record?.hash && record?.id).map((record) => [record.hash, { ...record }]));
    /** Live SSE responses, each remembering which token opened it. */
    this.clients = new Map();
    this.runs = new Map();
    this.syncTimers = new Map();
    this.port = 0;
    this.error = null;
    this.startedAt = 0;
    this.failedPairs = 0;
    this.pairLockedUntil = 0;
    /** Bumped by every start and stop, so a start still looking up Tailscale knows it was cancelled. */
    this.ticket = 0;
  }

  /* ------------------------------- lifecycle ------------------------------ */

  /**
   * The server speaks plain HTTP and a paired phone can run commands, so by default it
   * listens only on the Tailscale address, whose traffic WireGuard encrypts. Every
   * interface (the café's Wi-Fi included) only when the user allowed the local network.
   */
  async start(port, { allowLan = false } = {}) {
    const ticket = ++this.ticket;
    const host = allowLan ? "0.0.0.0" : await tailscaleAddress({ fresh: true });
    if (ticket !== this.ticket) return { ok: false, error: "Cancelled." };
    this.stop();
    this.error = null;
    if (!host) {
      this.error = "Tailscale isn't running on this PC. Start it on the PC and the phone, or allow the local network below.";
      // Tailscale often starts after the app: keep trying until it does, or until stop() (phone access turned off).
      this.retryTimer = setTimeout(() => this.start(port, { allowLan }), RETRY_MS);
      this.retryTimer.unref?.();
      return { ok: false, error: this.error };
    }
    return new Promise((resolve) => {
      const wanted = Number(port) > 0 ? Number(port) : 4317;
      const server = http.createServer((req, res) => {
        this.handle(req, res).catch((error) => {
          if (res.headersSent) return res.end();
          this.send(res, error.status || 500, { error: error.message || "Request failed" });
        });
      });
      server.on("clientError", (_error, socket) => socket.destroy());
      server.once("error", (error) => {
        this.error = error.code === "EADDRINUSE" ? `Port ${wanted} is already in use.` : error.message;
        resolve({ ok: false, error: this.error });
      });
      server.listen(wanted, host, () => {
        this.server = server;
        this.port = server.address().port;
        this.startedAt = Date.now();
        resolve({ ok: true, port: this.port });
      });
    });
  }

  stop() {
    this.ticket++;
    clearTimeout(this.retryTimer);
    for (const client of this.clients.keys()) {
      try {
        client.end();
      } catch {}
    }
    this.clients.clear();
    for (const timer of this.syncTimers.values()) clearTimeout(timer);
    this.syncTimers.clear();
    this.runs.clear();
    // Paired phones stay paired: turning access off already locks them out. A new code or "Remove" signs them out.
    this.failedPairs = 0;
    this.pairLockedUntil = 0;
    if (this.server) {
      try {
        this.server.close();
      } catch {}
      this.server = null;
    }
  }

  get running() {
    return !!this.server;
  }

  rotateCode() {
    this.code = makeCode();
    this.tokens.clear();
    this.saveDevices();
    return this.code;
  }

  saveDevices() {
    this.core.saveDevices?.([...this.tokens.values()]);
  }

  async state() {
    const allowLan = !!this.core.settings().remote?.allowLan;
    // Without the local network allowed the server isn't listening there, so don't offer those addresses.
    const lan = allowLan ? lanAddresses() : [];
    const tail = await tailscaleAddress();
    const urls = [];
    if (this.port) {
      for (const ip of lan) urls.push(`http://${ip}:${this.port}`);
      if (tail) urls.push(`http://${tail}:${this.port}`);
    }
    return {
      enabled: !!this.core.settings().remote?.enabled,
      allowLan,
      running: this.running,
      port: this.port || Number(this.core.settings().remote?.port) || 4317,
      code: this.code,
      urls,
      lan: lan.map((ip) => `http://${ip}:${this.port || 4317}`),
      tailscale: tail ? `http://${tail}:${this.port || 4317}` : "",
      clients: this.clients.size,
      error: this.error,
      version: this.core.version(),
    };
  }

  /* --------------------------------- events ------------------------------- */

  broadcast(payload) {
    const line = `data: ${JSON.stringify(payload)}\n\n`;
    for (const client of [...this.clients.keys()]) {
      try {
        client.write(line);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  /** Push a full session snapshot to the phone and to the desktop window. */
  notifySession(session, { persist = true } = {}) {
    if (!session) return;
    if (persist) this.core.saveSession(session);
    this.broadcast({ kind: "session", session: phoneSession(session) });
    this.core.onSession(session);
  }

  /** Drop a run's live copy and its pending save, so a deleted session can't be written back. */
  forget(sessionId) {
    this.runs.delete(sessionId);
    clearTimeout(this.syncTimers.get(sessionId));
    this.syncTimers.delete(sessionId);
  }

  queueSync(sessionId) {
    if (this.syncTimers.has(sessionId)) return;
    const timer = setTimeout(() => {
      this.syncTimers.delete(sessionId);
      const run = this.runs.get(sessionId);
      if (run) this.notifySession(run.session);
    }, 400);
    this.syncTimers.set(sessionId, timer);
  }

  /** Accumulates events for runs started from the phone so they persist even
   *  though no desktop renderer is holding the message state. */
  handleEvent(sessionId, event) {
    const run = this.runs.get(sessionId);
    if (!run) return;
    // What the model said and which tools it ran: without it the next turn has no memory of this one.
    if (event.type === "transcript") {
      run.session = { ...run.session, transcript: event.transcript };
      return;
    }
    const session = run.session;
    const messages = [...session.messages];
    const index = messages.length - 1;
    const message = messages[index];
    if (!message || message.role !== "assistant") return;
    const blocks = [...(message.blocks || [])];

    if (event.type === "text") {
      const last = blocks[blocks.length - 1];
      if (last && last.kind === "text") blocks[blocks.length - 1] = { kind: "text", text: last.text + event.delta };
      else blocks.push({ kind: "text", text: event.delta });
    } else if (event.type === "reasoning") {
      const last = blocks[blocks.length - 1];
      if (last && last.kind === "reasoning") blocks[blocks.length - 1] = { kind: "reasoning", text: last.text + event.delta };
      else blocks.push({ kind: "reasoning", text: event.delta });
    } else if (event.type === "tool") {
      let toolBlock = blocks[blocks.length - 1];
      if (!toolBlock || toolBlock.kind !== "tools") {
        toolBlock = { kind: "tools", tools: [] };
        blocks.push(toolBlock);
      }
      const list = [...toolBlock.tools];
      const at = list.findIndex((tool) => tool.id === event.id);
      const patch = {};
      if (event.phase === "start" || event.phase === "awaiting") {
        patch.status = event.phase === "awaiting" ? "awaiting" : "running";
        patch.args = event.args || {};
      }
      if (event.phase === "output") patch.output = (at >= 0 ? list[at].output || "" : "") + (event.chunk || "");
      if (event.phase === "end") {
        patch.status = event.ok ? "ok" : "error";
        patch.result = event.result;
        patch.meta = event.meta;
      }
      if (at >= 0) list[at] = { ...list[at], ...patch, name: event.name, args: list[at].args || event.args || {} };
      else list.push({ id: event.id, name: event.name, args: event.args || {}, status: patch.status || "running", ...patch });
      blocks[blocks.length - 1] = { kind: "tools", tools: list };
    } else if (event.type === "usage") {
      run.usage = event.usage;
    } else if (event.type === "route") {
      run.route = event.route;
    } else if (event.type === "todos") {
      run.todos = event.todos;
    }

    messages[index] = {
      ...message,
      blocks,
      usage: run.usage || message.usage,
      route: run.route || message.route,
      error: event.type === "error" ? event.message : message.error,
      durationMs: event.type === "done" ? Date.now() - (message.createdAt || Date.now()) : message.durationMs,
    };

    run.session = {
      ...session,
      messages,
      todos: run.todos || session.todos,
      updatedAt: Date.now(),
    };

    if (event.type === "done") {
      run.session.messages[index].blocks = blocks.filter((block) => !(block.kind === "text" && !block.text.trim()));
    }

    if (event.type === "finished") {
      this.runs.delete(sessionId);
      const timer = this.syncTimers.get(sessionId);
      if (timer) {
        clearTimeout(timer);
        this.syncTimers.delete(sessionId);
      }
      this.notifySession(run.session);
      this.broadcast({ kind: "running", sessionId, running: false });
      return;
    }

    this.queueSync(sessionId);
  }

  /* ------------------------------- messaging ------------------------------ */

  async sendMessage(sessionId, text) {
    const session = this.core.session(sessionId);
    if (!session) throw httpError(404, "That session no longer exists.");
    const trimmed = String(text || "").trim();
    if (!trimmed) throw httpError(400, "Write a message first.");
    if (this.core.isRunning(sessionId)) throw httpError(409, "The agent is still working on this session.");
    if (!this.core.providerReady()) throw httpError(409, "Add a model provider key in Settings → Models on the desktop.");

    const userMessage = { id: uid(), role: "user", blocks: [{ kind: "text", text: trimmed }], createdAt: Date.now() };
    const assistant = { id: uid(), role: "assistant", blocks: [], createdAt: Date.now() };
    const next = {
      ...session,
      title: (session.messages || []).length === 0 ? titleFrom(trimmed) : session.title,
      messages: [...(session.messages || []), userMessage, assistant],
      transcript: [...(session.transcript || []), { role: "user", content: trimmed }],
      updatedAt: Date.now(),
    };

    this.runs.set(sessionId, { session: next });
    this.core.saveSession(next);
    this.notifySession(next);
    this.broadcast({ kind: "running", sessionId, running: true });
    this.core.startAgent({ sessionId, session: next });
    return phoneSession(next);
  }

  createSession(projectId) {
    const settings = this.core.settings();
    const projects = this.core.projects();
    const project = projects.find((entry) => entry.id === projectId) || projects[0];
    if (!project) throw httpError(400, "Add a project on the desktop first.");
    const session = {
      id: uid(),
      title: "New session",
      projectId: project.id,
      projectPath: project.path,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
      transcript: [],
      todos: [],
      model: settings.provider?.model || "",
    };
    this.core.saveSession(session);
    this.broadcast({ kind: "sessions" });
    this.core.onSession(session);
    return phoneSession(session);
  }

  /* --------------------------------- http -------------------------------- */

  /** The token record behind a request, or null. Expired tokens are dropped here. */
  tokenRecord(req, url) {
    const header = String(req.headers.authorization || "");
    const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
    const token = bearer || url.searchParams.get("t") || "";
    if (!token) return null;
    const hash = hashToken(token);
    const record = this.tokens.get(hash);
    if (!record) return null;
    const now = Date.now();
    if (now - record.seenAt > TOKEN_MAX_AGE_MS) {
      this.tokens.delete(hash);
      this.saveDevices();
      return null;
    }
    // Saved at most hourly: "last seen" needs no more, and every request would rewrite the data file.
    const save = now - record.seenAt > 60 * 60_000;
    record.seenAt = now;
    if (save) this.saveDevices();
    return record;
  }

  authorised(req, url) {
    return !!this.tokenRecord(req, url);
  }

  /** Paired phones, for the desktop list and the phone's own settings. */
  devices() {
    const now = Date.now();
    return [...this.tokens.values()]
      .filter((record) => now - record.seenAt <= TOKEN_MAX_AGE_MS)
      .map((record) => ({
        id: record.id,
        name: record.name || "Phone",
        createdAt: record.createdAt,
        seenAt: record.seenAt,
      }))
      .sort((a, b) => b.seenAt - a.seenAt);
  }

  /** Forget one paired phone and close whatever stream it still holds open. */
  revoke(id) {
    const entry = [...this.tokens.entries()].find(([, record]) => record.id === id);
    if (!entry) return false;
    this.tokens.delete(entry[0]);
    this.saveDevices();
    for (const [client, tokenId] of [...this.clients.entries()]) {
      if (tokenId !== id) continue;
      try {
        client.end();
      } catch {}
      this.clients.delete(client);
    }
    return true;
  }

  send(res, status, body, extraHeaders = {}) {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(payload),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    });
    res.end(payload);
  }

  static(res, requestPath) {
    const clean = requestPath === "/" ? "index.html" : requestPath.replace(/^\/+/, "");
    if (clean.includes("..")) return this.send(res, 400, { error: "Bad path" });
    let file = path.join(MOBILE_DIR, clean);
    if (!fs.existsSync(file) && clean === "icon.png") file = path.join(MOBILE_DIR, "..", "..", "build", "icon.png");
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      if (path.extname(clean)) return this.send(res, 404, { error: "Not found" });
      file = path.join(MOBILE_DIR, "index.html");
      if (!fs.existsSync(file)) return this.send(res, 404, { error: "Mobile app is missing" });
    }
    const ext = path.extname(file).toLowerCase();
    const body = fs.readFileSync(file);
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": body.length,
      "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=60",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(body);
  }

  async readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on("data", (chunk) => {
        size += chunk.length;
        if (size > MAX_BODY) {
          reject(httpError(413, "Message too large"));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => {
        if (!chunks.length) return resolve({});
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          resolve({});
        }
      });
      req.on("error", reject);
    });
  }

  sse(req, res, url) {
    const record = this.tokenRecord(req, url);
    if (!record) return this.send(res, 401, { error: "Not paired" });
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(`retry: 2000\n\n`);
    res.write(`data: ${JSON.stringify({ kind: "ready", version: this.core.version() })}\n\n`);
    this.clients.set(res, record.id);
    const keepAlive = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {}
    }, 25_000);
    const drop = () => {
      clearInterval(keepAlive);
      this.clients.delete(res);
    };
    req.on("close", drop);
    req.on("error", drop);
  }

  async handle(req, res) {
    const url = new URL(req.url || "/", "http://localhost");
    const route = url.pathname;

    if (req.method === "GET" && route === "/api/health") {
      return this.send(res, 200, { ok: true, app: "G-Creation", version: this.core.version() });
    }

    if (req.method === "POST" && route === "/api/pair") {
      if (Date.now() < this.pairLockedUntil) {
        return this.send(res, 429, { error: "Too many wrong codes. Wait a minute, then read the new code from your PC." });
      }
      const body = await this.readBody(req);
      const supplied = String(body.code || "").replace(/\s+/g, "").toUpperCase();
      if (!supplied || supplied !== this.code) {
        this.failedPairs += 1;
        if (this.failedPairs >= MAX_PAIR_FAILURES) {
          // Replace the code but keep the phones already paired: a guesser must
          // not be able to log the user's own phone out.
          this.failedPairs = 0;
          this.pairLockedUntil = Date.now() + PAIR_LOCK_MS;
          this.code = makeCode();
          return this.send(res, 429, { error: "Too many wrong codes. The code on your PC has been changed." });
        }
        return this.send(res, 401, { error: "That pairing code is not right." });
      }
      this.failedPairs = 0;
      const token = crypto.randomBytes(24).toString("hex");
      const name = String(req.headers["user-agent"] || "Phone").slice(0, 120);
      const hash = hashToken(token);
      this.tokens.set(hash, {
        id: crypto.randomBytes(8).toString("hex"),
        createdAt: Date.now(),
        seenAt: Date.now(),
        name,
        hash,
      });
      this.saveDevices();
      return this.send(res, 200, {
        token,
        app: "G-Creation",
        version: this.core.version(),
        // Say what a paired phone can do, so the UI can warn before pairing.
        scope: "shell",
      });
    }

    if (req.method === "GET" && route === "/api/events") return this.sse(req, res, url);

    if (route.startsWith("/api/")) {
      if (!this.authorised(req, url)) return this.send(res, 401, { error: "Not paired" });
    }

    if (req.method === "GET" && route === "/api/bootstrap") {
      const settings = this.core.settings();
      const projects = this.core.projects();
      const sessions = this.core.sessions()
        .slice()
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .map((session) => ({
          id: session.id,
          title: session.title,
          projectId: session.projectId,
          projectPath: session.projectPath,
          updatedAt: session.updatedAt,
          pinned: !!session.pinned,
          running: this.core.isRunning(session.id),
          messageCount: (session.messages || []).length,
        }));
      return this.send(res, 200, {
        projects: projects.map((project) => ({ id: project.id, name: project.name, path: project.path })),
        sessions,
        provider: { label: settings.provider?.label || "", model: settings.provider?.model || "", ready: this.core.providerReady() },
        autoAccept: !!settings.autoAccept,
        version: this.core.version(),
      });
    }

    if (req.method === "GET" && route.startsWith("/api/session/")) {
      const id = decodeURIComponent(route.slice("/api/session/".length));
      const session = this.core.session(id);
      if (!session) return this.send(res, 404, { error: "That session no longer exists." });
      const run = this.runs.get(id);
      return this.send(res, 200, { session: phoneSession(run ? run.session : session), running: this.core.isRunning(id) });
    }

    if (req.method === "POST" && route === "/api/session") {
      const body = await this.readBody(req);
      return this.send(res, 200, { session: this.createSession(body.projectId) });
    }

    if (req.method === "DELETE" && route.startsWith("/api/session/")) {
      const id = decodeURIComponent(route.slice("/api/session/".length));
      this.core.deleteSession(id);
      this.broadcast({ kind: "sessions" });
      return this.send(res, 200, { ok: true });
    }

    if (req.method === "POST" && route === "/api/message") {
      const body = await this.readBody(req);
      const session = await this.sendMessage(String(body.sessionId || ""), body.text);
      return this.send(res, 200, { ok: true, session });
    }

    if (req.method === "POST" && route === "/api/respond") {
      const body = await this.readBody(req);
      const decision = ["allow", "always", "deny"].includes(body.decision) ? body.decision : "deny";
      this.core.respond(String(body.sessionId || ""), String(body.id || ""), decision);
      if (decision === "always") this.core.setAutoAccept(true);
      return this.send(res, 200, { ok: true });
    }

    if (req.method === "POST" && route === "/api/stop") {
      const body = await this.readBody(req);
      const id = String(body.sessionId || "");
      this.core.stopAgent(id);
      const run = this.runs.get(id);
      if (run) {
        this.runs.delete(id);
        this.notifySession(run.session);
      }
      this.broadcast({ kind: "running", sessionId: id, running: false });
      return this.send(res, 200, { ok: true });
    }

    if (req.method === "GET" && route === "/api/projects") {
      return this.send(res, 200, { projects: this.core.projects().map((p) => ({ id: p.id, name: p.name, path: p.path })) });
    }

    if (req.method === "GET" && route === "/api/devices") {
      return this.send(res, 200, { devices: this.devices() });
    }

    if (req.method === "POST" && route === "/api/revoke") {
      const body = await this.readBody(req);
      return this.send(res, 200, { ok: this.revoke(String(body.id || "")) });
    }

    if (route.startsWith("/api/")) return this.send(res, 404, { error: "Unknown endpoint" });
    if (req.method !== "GET") return this.send(res, 405, { error: "Method not allowed" });
    return this.static(res, route);
  }
}
