import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, protocol, safeStorage, shell } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import * as store from "./store.js";
import * as tools from "./tools.js";
import { runAgent } from "./agent.js";
import { McpManager } from "./mcp.js";
import { RemoteServer } from "./remote.js";
import * as skills from "./skills.js";
import * as github from "./github.js";
import { startUpdates } from "./updates.js";
import * as mods from "./mods.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const devUrl = process.env.GC_DEV_URL;

let win = null;
let remote = null;
const running = new Map();
const pendingApprovals = new Map();

/** Checkpoints live outside the project so a turn never dirties the user's repo. */
function checkpointsRoot() {
  return path.join(app.getPath("userData"), "checkpoints");
}

function checkpointDir(sessionId, turnId) {
  return path.join(checkpointsRoot(), String(sessionId).replace(/[^\w.-]/g, "_"), String(turnId).replace(/[^\w.-]/g, "_"));
}

const mcp = new McpManager({
  getServers: () => store.getState().settings.mcpServers || [],
  onUpdate: (snapshot) => win?.webContents.send("mcp:update", snapshot),
});

function encrypt(value) {
  if (!value) return "";
  try {
    if (safeStorage.isEncryptionAvailable()) return "enc:" + safeStorage.encryptString(value).toString("base64");
  } catch {}
  return "plain:" + Buffer.from(value, "utf8").toString("base64");
}

function decrypt(value) {
  if (!value) return "";
  try {
    if (value.startsWith("enc:")) return safeStorage.decryptString(Buffer.from(value.slice(4), "base64"));
    if (value.startsWith("plain:")) return Buffer.from(value.slice(6), "base64").toString("utf8");
  } catch {}
  return "";
}

function publicSettings() {
  const s = store.getState().settings;
  const provider = { ...s.provider, apiKeyEnc: undefined, apiKey: undefined };
  const { providerKeys, ...rest } = s;
  return {
    ...rest,
    provider,
    providerHasKey: !!s.provider.apiKeyEnc,
    // Ids whose keys are already stored, so the UI can show what is remembered.
    providerKeyIds: Object.keys(providerKeys || {}).filter((id) => !!providerKeys[id]),
  };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 940,
    minHeight: 620,
    show: false,
    frame: false,
    // The window paints this before the interface loads; match the saved theme so a light theme doesn't flash dark.
    backgroundColor: { cream: "#f6eedf", light: "#f6f5f1" }[store.getState().settings.theme] || "#0b0d10",
    icon: path.join(__dirname, "..", "build", "icon.png"),
    titleBarStyle: "hidden",
    trafficLightPosition: { x: 14, y: 12 },
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  if (devUrl) win.loadURL(devUrl);
  else {
    const file = path.join(__dirname, "..", "dist", "index.html");
    if (!fs.existsSync(file)) {
      win.loadURL(
        "data:text/html," +
          encodeURIComponent(
            "<body style='background:#0b0d10;color:#e8eaf0;font:14px ui-sans-serif;padding:48px;font-family:system-ui'><h2>G-Creation is not built yet</h2><p>Run <code>npm run build</code> and start again.</p></body>",
          ),
      );
    } else win.loadFile(file);
  }

  win.once("ready-to-show", () => win.show());
  const sendState = () => win?.webContents.send("window:state", { maximized: win.isMaximized(), fullscreen: win.isFullScreen() });
  win.on("maximize", sendState);
  win.on("unmaximize", sendState);
  win.on("enter-full-screen", sendState);
  win.on("leave-full-screen", sendState);
  win.on("closed", () => {
    win = null;
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  // Frameless window with no application menu: Chromium's default edit menu is
  // gone, so build one for right-click (paste a key, copy a code block, ...).
  win.webContents.on("context-menu", (_event, params) => {
    // A file-specific menu is already being shown for this click.
    if (Date.now() - lastFileMenuAt < 500) return;
    const template = params.isEditable
      ? [
          { role: "undo" },
          { role: "redo" },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { type: "separator" },
          { role: "selectAll" },
        ]
      : [{ role: "copy" }, { type: "separator" }, { role: "selectAll" }];
    Menu.buildFromTemplate(template).popup({ window: win });
  });
}

app.setName("G-Creation");
if (process.platform === "win32") app.setAppUserModelId("com.gcreation.desktop");

// Mod files load from gc-mod://; "standard" makes relative URLs inside a mod resolve, CORS lets its sandboxed scene import modules.
protocol.registerSchemesAsPrivileged([
  { scheme: mods.SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const modsDir = () => path.join(app.getPath("userData"), "mods");
/** Mods shipped with the app: resources/mods when installed, mods/ from source. */
const builtinModsDir = () => (app.isPackaged ? path.join(process.resourcesPath, "mods") : path.join(__dirname, "..", "mods"));
/** The agent may always work in the mods folder, so it can build mods; writes there still ask for approval. */
const agentFolders = (trusted) => [...(trusted || []), modsDir()];

function serveMods() {
  fs.mkdirSync(modsDir(), { recursive: true });
  protocol.handle(mods.SCHEME, async (request) => {
    const file = mods.resolveUrl(request.url, { builtin: builtinModsDir(), user: modsDir() });
    if (!file) return new Response("Not found", { status: 404 });
    try {
      const body = await fs.promises.readFile(file);
      return new Response(body, {
        headers: { "content-type": mods.mimeType(file), "cache-control": "no-store", "access-control-allow-origin": "*" },
      });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
  mods.watch(modsDir(), (files) => win?.webContents.send("mods:changed", files));
}

app.whenReady().then(() => {
  store.load();
  tools.setTrustedFolders(agentFolders(store.getState().settings.trustedFolders));
  serveMods();
  remote = createRemote();
  createWindow();
  void mcp.startAll();
  setupUpdates();
  const remoteSettings = store.getState().settings.remote;
  if (remoteSettings?.enabled) void remote.start(remoteSettings.port, { allowLan: !!remoteSettings.allowLan });
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  store.flush();
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  store.flush();
  mcp.killAll();
  tools.killBackground();
  remote?.stop();
});

/* ------------------------------- updates ------------------------------- */

/** electron-updater is optional: a missing module must not stop the app. */
let updater = null;
try {
  ({ autoUpdater: updater } = await import("electron-updater"));
} catch {
  updater = null;
}

function sendUpdate(status) {
  win?.webContents.send("updates:status", status);
}

/** Set once updates run: an installed build only. A dev run has no feed, and the portable app can't replace itself. */
let updates = null;

function setupUpdates() {
  if (!updater || !app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) return;
  updates = startUpdates({
    updater,
    currentVersion: app.getVersion(),
    send: sendUpdate,
    isBusy: () => running.size > 0,
    ask: askToInstall,
  });
}

/** The one question the user answers: install the downloaded version now, or when they close the app. */
async function askToInstall({ version, busy }) {
  const options = {
    type: "info",
    title: "Update ready",
    message: `G-Creation ${version} is ready to install.`,
    detail: busy
      ? "An agent is still working. Restarting now stops it; choose the second option to install when you close G-Creation."
      : "Installing takes a few seconds, then G-Creation opens again.",
    buttons: ["Restart now", "When I close G-Creation"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
  const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
  return response === 0 ? "now" : "on-quit";
}

ipcMain.handle("updates:check", () => (updates ? updates.check() : { state: "unsupported", version: app.getVersion() }));

ipcMain.handle("updates:install", () => {
  if (!updates) return false;
  updates.install();
  return true;
});

/* ------------------------------- window -------------------------------- */

ipcMain.handle("app:info", () => ({
  version: app.getVersion(),
  platform: process.platform,
  dataPath: store.dataPath(),
  home: app.getPath("home"),
  rescued: store.rescued(),
}));

ipcMain.handle("window:minimize", () => win?.minimize());
ipcMain.handle("window:toggleMaximize", () => {
  if (!win) return false;
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
  return win.isMaximized();
});
ipcMain.handle("window:close", () => win?.close());
ipcMain.handle("window:state", () => ({ maximized: !!win?.isMaximized(), fullscreen: !!win?.isFullScreen() }));

/* ------------------------------ settings ------------------------------- */

ipcMain.handle("settings:get", () => publicSettings());

ipcMain.handle("settings:set", (_event, patch) => {
  // Trusted folders change only through the folder picker below, never through a plain patch.
  const { trustedFolders: _ignored, ...rest } = patch || {};
  store.setSettings(rest);
  return publicSettings();
});

function setTrusted(list) {
  store.setSettings({ trustedFolders: list });
  tools.setTrustedFolders(agentFolders(list));
  return publicSettings();
}

/* --------------------------------- mods -------------------------------- */

ipcMain.handle("mods:list", () => mods.scan({ builtinDir: builtinModsDir(), userDir: modsDir() }));
ipcMain.handle("mods:folder", () => modsDir());

/** The user picks a folder on this PC; the agent may then work there too. */
ipcMain.handle("settings:addTrustedFolder", async () => {
  const result = await dialog.showOpenDialog(win, { title: "Trust a folder", properties: ["openDirectory", "createDirectory"] });
  const picked = result.canceled ? "" : result.filePaths[0];
  const list = store.getState().settings.trustedFolders || [];
  if (!picked) return publicSettings();
  const dir = path.resolve(picked);
  const same = (a) => (process.platform === "win32" ? a.toLowerCase() === dir.toLowerCase() : a === dir);
  return list.some(same) ? publicSettings() : setTrusted([...list, dir]);
});

ipcMain.handle("settings:removeTrustedFolder", (_event, dir) =>
  setTrusted((store.getState().settings.trustedFolders || []).filter((entry) => entry !== dir)),
);

ipcMain.handle("settings:setProvider", (_event, provider) => {
  const settings = store.getState().settings;
  const current = settings.provider || {};
  // Keys are remembered per provider id, so switching a preset back and forth does not lose one.
  const keys = { ...(settings.providerKeys || {}) };
  if (current.apiKeyEnc && current.id && !keys[current.id]) keys[current.id] = current.apiKeyEnc;
  const next = { ...current, ...provider };
  delete next.apiKey;
  const id = next.id || current.id || "custom";
  if (provider.apiKey) keys[id] = encrypt(provider.apiKey);
  next.id = id;
  next.apiKeyEnc = keys[id] || "";
  store.setSettings({ provider: next, providerKeys: keys });
  return publicSettings();
});

const FALLBACK_PROVIDER = { id: "freellmapi", label: "FreeLLMAPI", baseUrl: "http://127.0.0.1:31415/v1", model: "auto" };

ipcMain.handle("settings:removeCustomProvider", (_event, id) => {
  const settings = store.getState().settings;
  const target = String(id || "");
  const keys = { ...(settings.providerKeys || {}) };
  // Drop the provider's remembered key too, so no secret outlives the entry.
  delete keys[target];
  const patch = {
    customProviders: (settings.customProviders || []).filter((item) => item.id !== target),
    providerKeys: keys,
  };
  if (settings.provider?.id === target) {
    patch.provider = { ...FALLBACK_PROVIDER, apiKeyEnc: keys[FALLBACK_PROVIDER.id] || "" };
  }
  store.setSettings(patch);
  return publicSettings();
});

ipcMain.handle("settings:clearKey", () => {
  const settings = store.getState().settings;
  const current = settings.provider || {};
  const keys = { ...(settings.providerKeys || {}) };
  if (current.id) delete keys[current.id];
  store.setSettings({ provider: { ...current, apiKeyEnc: "" }, providerKeys: keys });
  return publicSettings();
});

// Google's Generative Language API authenticates with x-goog-api-key and lists
// models as models/{id}; every other provider here speaks the OpenAI shape.
function isGoogleApi(baseUrl) {
  return /generativelanguage\.googleapis\.com/i.test(baseUrl || "");
}

function providerHeaders(baseUrl, key) {
  if (!key) return {};
  return isGoogleApi(baseUrl) ? { "x-goog-api-key": key } : { Authorization: `Bearer ${key}` };
}

function listProviderModels(data, baseUrl) {
  if (isGoogleApi(baseUrl)) {
    return (Array.isArray(data?.models) ? data.models : [])
      .map((model) => String(model?.name || "").replace(/^models\//, ""))
      .filter(Boolean);
  }
  return (Array.isArray(data?.data) ? data.data : []).map((model) => model?.id).filter((id) => typeof id === "string" && id);
}

ipcMain.handle("settings:testProvider", async (_event, provider) => {
  const baseUrl = (provider.baseUrl || "").replace(/\/+$/, "");
  const key = provider.apiKey || decrypt(store.getState().settings.provider?.apiKeyEnc || "");
  if (!baseUrl) return { ok: false, message: "Add a base URL first." };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(baseUrl + "/models", {
      headers: providerHeaders(baseUrl, key),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, message: `HTTP ${res.status} from ${baseUrl}/models` };
    const data = await res.json().catch(() => ({}));
    const models = listProviderModels(data, baseUrl);
    return { ok: true, message: `Connected${models.length ? ` · ${models.length} models` : ""}`, models };
  } catch (error) {
    return { ok: false, message: error?.message || "Could not reach this endpoint." };
  }
});

/* ----------------------------- freellmapi ------------------------------ */

/** The desktop gateway writes its listening port here; fall back to the default. */
function freellmPort() {
  try {
    const file = path.join(app.getPath("appData"), "FreeLLMAPI", "config.json");
    const config = JSON.parse(fs.readFileSync(file, "utf8"));
    const port = Number(config.port);
    if (port > 0) return port;
  } catch {}
  return 31415;
}

ipcMain.handle("freellm:detect", async () => {
  const configured = freellmPort();
  const candidates = [...new Set([configured, 31415, 3001, 3000])];
  for (const port of candidates) {
    const origin = `http://127.0.0.1:${port}`;
    try {
      const res = await fetch(`${origin}/health`, { signal: AbortSignal.timeout(2500) });
      if (!res.ok) continue;
      const body = await res.text();
      let version = null;
      try {
        version = JSON.parse(body)?.version ?? null;
      } catch {}
      return { available: true, port, baseUrl: `${origin}/v1`, version };
    } catch {}
  }
  return { available: false, port: configured, baseUrl: `http://127.0.0.1:${configured}/v1`, version: null };
});

ipcMain.handle("provider:models", async (_event, payload) => {
  const baseUrl = String(payload?.baseUrl || "").trim().replace(/\/+$/, "");
  const key = payload?.apiKey || decrypt(store.getState().settings.provider?.apiKeyEnc || "");
  if (!baseUrl) return { ok: false, message: "Add a base URL first.", models: [] };
  try {
    const res = await fetch(`${baseUrl}/models`, {
      headers: providerHeaders(baseUrl, key),
      signal: AbortSignal.timeout(20000),
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, message: "The gateway rejected the key. Add the unified key from FreeLLMAPI → Keys.", models: [] };
    }
    if (!res.ok) return { ok: false, message: `HTTP ${res.status} from ${baseUrl}/models`, models: [] };
    const data = await res.json().catch(() => ({}));
    const models = listProviderModels(data, baseUrl);
    models.sort((a, b) => (a === "auto" ? -1 : b === "auto" ? 1 : a.localeCompare(b)));
    return { ok: true, message: `${models.length} models available`, models };
  } catch (error) {
    const message = error?.name === "TimeoutError" ? "The gateway did not respond in time." : error?.message || "Could not reach the gateway.";
    return { ok: false, message, models: [] };
  }
});

/* ------------------------------ projects ------------------------------- */

ipcMain.handle("projects:list", () => store.getState().projects);

ipcMain.handle("projects:pick", async () => {
  const result = await dialog.showOpenDialog(win, { properties: ["openDirectory", "createDirectory"] });
  if (result.canceled || !result.filePaths.length) return null;
  return addProject(result.filePaths[0]);
});

ipcMain.handle("projects:add", (_event, dirPath) => addProject(dirPath));

function addProject(dirPath) {
  if (!dirPath) return null;
  const resolved = path.resolve(dirPath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) return null;
  const projects = store.getState().projects;
  const existing = projects.find((p) => p.path.toLowerCase() === resolved.toLowerCase());
  if (existing) {
    store.setSettings({ lastProject: existing.id });
    return existing;
  }
  const project = {
    id: crypto.randomUUID(),
    name: path.basename(resolved) || resolved,
    path: resolved,
    color: "violet",
    createdAt: Date.now(),
  };
  store.setProjects([project, ...projects]);
  store.setSettings({ lastProject: project.id });
  return project;
}

ipcMain.handle("projects:remove", (_event, id) => {
  store.setProjects(store.getState().projects.filter((p) => p.id !== id));
  return store.getState().projects;
});

/* ------------------------------ sessions ------------------------------- */

ipcMain.handle("sessions:list", () => store.getState().sessions);

ipcMain.handle("sessions:save", (_event, session) => {
  if (!session?.id) throw new Error("Session id is required");
  const saved = { ...session, updatedAt: Date.now() };
  store.upsertSession(saved);
  return saved;
});

ipcMain.handle("sessions:delete", (_event, id) => {
  deleteSession(id);
  return true;
});

/** Find a session by its title or by anything said in it. */
ipcMain.handle("sessions:search", (_event, query) => {
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) return [];
  return store
    .getState()
    .sessions.map((session) => {
      const title = String(session.title || "");
      let snippet = "";
      let hits = 0;
      for (const message of session.messages || []) {
        for (const block of message.blocks || []) {
          const text = block?.kind === "text" ? String(block.text || "") : "";
          if (!text) continue;
          const at = text.toLowerCase().indexOf(needle);
          if (at < 0) continue;
          hits += 1;
          if (!snippet) snippet = text.slice(Math.max(0, at - 40), at + needle.length + 40);
        }
      }
      const titleHit = title.toLowerCase().includes(needle);
      if (!titleHit && !hits) return null;
      return { id: session.id, title, snippet, hits, titleHit, updatedAt: session.updatedAt || 0 };
    })
    .filter(Boolean)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 50);
});

ipcMain.handle("sessions:export", async (_event, session) => {
  const result = await dialog.showSaveDialog(win, {
    title: "Export session",
    defaultPath: `${(session.title || "session").replace(/[^\w\- ]+/g, "").slice(0, 60) || "session"}.json`,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (result.canceled || !result.filePath) return null;
  fs.writeFileSync(result.filePath, JSON.stringify(session, null, 2), "utf8");
  return result.filePath;
});

/* --------------------------------- fs ---------------------------------- */

ipcMain.handle("fs:tree", (_event, root) => tools.tree(root, ".", 2));
ipcMain.handle("fs:list", (_event, root, rel) => tools.listDir(root, rel));
ipcMain.handle("fs:read", (_event, root, rel) => {
  // readFile keeps its size and binary checks; one line is enough, the raw text comes back whole.
  const res = tools.readFile(root, rel, 1, 1);
  return { path: rel, content: res.text, lines: res.lines, language: languageFor(rel) };
});
ipcMain.handle("fs:write", (_event, root, rel, content) => {
  const res = tools.writeFile(root, rel, content);
  return { ok: true, path: res.path, bytes: res.bytes };
});
ipcMain.handle("fs:search", (_event, root, pattern) => tools.glob(root, pattern, 200));

ipcMain.handle("attachments:pick", async () => {
  const result = await dialog.showOpenDialog(win, {
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "All files", extensions: ["*"] }],
  });
  if (result.canceled) return [];
  return result.filePaths.map((p) => {
    const stat = fs.statSync(p);
    return { name: path.basename(p), path: p, size: stat.size };
  });
});

ipcMain.handle("attachments:read", (_event, filePath) => {
  const stat = fs.statSync(filePath);
  if (stat.size > 400_000) return { name: path.basename(filePath), text: "", note: "File too large to attach" };
  const buf = fs.readFileSync(filePath);
  if (buf.subarray(0, 2048).includes(0)) return { name: path.basename(filePath), text: "", note: "Binary file" };
  return { name: path.basename(filePath), text: buf.toString("utf8") };
});

const IMAGE_TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** A picture becomes a data URL the provider can read. */
ipcMain.handle("attachments:image", (_event, filePath) => {
  const mime = IMAGE_TYPES[path.extname(String(filePath)).toLowerCase()];
  if (!mime) return { name: path.basename(filePath), dataUrl: "", note: "Not an image" };
  const stat = fs.statSync(filePath);
  if (stat.size > MAX_IMAGE_BYTES) {
    return { name: path.basename(filePath), dataUrl: "", note: "Image is larger than 4 MB" };
  }
  const dataUrl = `data:${mime};base64,${fs.readFileSync(filePath).toString("base64")}`;
  return { name: path.basename(filePath), dataUrl };
});

/** A pasted or dropped picture arrives as a data URL; check it before storing. */
ipcMain.handle("attachments:imageData", (_event, dataUrl) => {
  const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!match) return { name: "image", dataUrl: "", note: "Not a supported image" };
  if (match[2].length * 0.75 > MAX_IMAGE_BYTES) return { name: "image", dataUrl: "", note: "Image is larger than 4 MB" };
  return { name: "pasted-image", dataUrl: String(dataUrl) };
});

function languageFor(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  const map = {
    ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
    json: "json", css: "css", scss: "scss", html: "html", md: "markdown", py: "python", rs: "rust", go: "go",
    java: "java", c: "c", h: "c", cpp: "cpp", hpp: "cpp", cs: "csharp", rb: "ruby", php: "php", sh: "bash",
    bash: "bash", yml: "yaml", yaml: "yaml", toml: "ini", sql: "sql", kt: "kotlin", swift: "swift",
  };
  return map[ext] || "plaintext";
}

/* --------------------------------- git --------------------------------- */

ipcMain.handle("git:status", (_event, root) => tools.gitInfo(root));
ipcMain.handle("git:diff", (_event, root, file) => tools.gitDiff(root, file));

ipcMain.handle("shell:openExternal", (_event, url) => {
  if (/^https?:/.test(url)) return shell.openExternal(url);
  return false;
});

ipcMain.handle("shell:reveal", (_event, target) => shell.showItemInFolder(target));

// Right-clicking a file in the tree or an open tab asks for its own menu, with
// actions the generic copy/paste menu cannot offer.
const MAX_CLIPBOARD_BYTES = 5 * 1024 * 1024;
let lastFileMenuAt = 0;

ipcMain.handle("menu:file", (_event, payload = {}) => {
  const root = String(payload.root || "");
  if (!root) return false;
  const target = payload.rel ? path.resolve(root, String(payload.rel)) : path.resolve(root);
  let isDir = !!payload.isDir;
  let copyable = false;
  try {
    const stat = fs.statSync(target);
    isDir = stat.isDirectory();
    copyable = stat.isFile() && stat.size <= MAX_CLIPBOARD_BYTES;
  } catch {
    return false;
  }

  lastFileMenuAt = Date.now();
  Menu.buildFromTemplate([
    { label: "Copy path", click: () => clipboard.writeText(target) },
    { label: "Reveal in Explorer", click: () => shell.showItemInFolder(target) },
    { type: "separator" },
    {
      label: copyable ? "Copy contents" : "Copy contents (not for folders or files over 5 MB)",
      enabled: copyable,
      click: () => {
        try {
          clipboard.writeText(fs.readFileSync(target, "utf8"));
        } catch {}
      },
    },
  ]).popup({ window: win });
  return true;
});

ipcMain.handle("shell:run", async (_event, root, command) => {
  try {
    const res = await tools.runCommand(root, command, 120_000);
    return { ok: res.ok, output: res.output, code: res.code };
  } catch (error) {
    return { ok: false, output: error?.message || String(error), code: null };
  }
});

/* --------------------------------- mcp --------------------------------- */

ipcMain.handle("mcp:list", () => mcp.snapshot());

ipcMain.handle("mcp:save", async (_event, server) => {
  const list = store.getState().settings.mcpServers || [];
  const id = server.id || crypto.randomUUID();
  const entry = {
    id,
    name: (server.name || "MCP server").trim(),
    transport: server.transport === "http" ? "http" : "stdio",
    command: server.command || "",
    args: Array.isArray(server.args) ? server.args.map(String) : String(server.args || "").split(/\s+/).filter(Boolean),
    env: server.env && typeof server.env === "object" ? server.env : {},
    cwd: server.cwd || "",
    url: server.url || "",
    headers: server.headers && typeof server.headers === "object" ? server.headers : {},
    enabled: server.enabled !== false,
    autoApprove: !!server.autoApprove,
  };
  const exists = list.some((item) => item.id === id);
  store.setSettings({ mcpServers: exists ? list.map((item) => (item.id === id ? entry : item)) : [...list, entry] });
  await mcp.restart(id);
  return mcp.snapshot();
});

ipcMain.handle("mcp:remove", async (_event, id) => {
  const list = store.getState().settings.mcpServers || [];
  store.setSettings({ mcpServers: list.filter((item) => item.id !== id) });
  await mcp.remove(id);
  return mcp.snapshot();
});

ipcMain.handle("mcp:toggle", async (_event, id, enabled) => {
  const list = store.getState().settings.mcpServers || [];
  store.setSettings({ mcpServers: list.map((item) => (item.id === id ? { ...item, enabled: !!enabled } : item)) });
  if (enabled) await mcp.connect(id);
  else {
    await mcp.disconnect(id);
    mcp.publish();
  }
  return mcp.snapshot();
});

ipcMain.handle("mcp:reconnect", async (_event, id) => {
  await mcp.restart(id);
  return mcp.snapshot();
});

/* -------------------------------- skills ------------------------------- */

const skillsDir = () => path.join(app.getPath("userData"), "skills");
/** Skills shipped with the app: resources/skills when installed, bundled-skills/ (npm run skills) from source. */
const builtinSkillsDir = () =>
  app.isPackaged ? path.join(process.resourcesPath, "skills") : path.join(__dirname, "..", "bundled-skills");

function skillScan(root) {
  if (!root) return [];
  return skills.scan({
    root,
    userDir: skillsDir(),
    builtinDir: builtinSkillsDir(),
    disabled: store.getState().settings.disabledSkills || [],
  });
}

/** What the agent sees: a skill whose name is already taken is listed by its unique id. */
function skillIndex(root) {
  const seen = new Set();
  return skillScan(root)
    .filter((skill) => skill.enabled)
    .map(({ id, name, description, scope }) => {
      const key = name.toLowerCase();
      const unique = !seen.has(key);
      seen.add(key);
      return { id, name: unique ? name : id, description, scope };
    });
}

ipcMain.handle("skills:list", (_event, root) => skillScan(root));

ipcMain.handle("skills:create", (_event, payload = {}) => {
  skills.create({
    root: payload.root,
    userDir: skillsDir(),
    name: payload.name,
    description: payload.description,
    body: payload.body,
    scope: payload.scope === "user" ? "user" : "project",
  });
  return skillScan(payload.root);
});

ipcMain.handle("skills:toggle", (_event, payload = {}) => {
  const disabled = new Set(store.getState().settings.disabledSkills || []);
  if (payload.enabled) disabled.delete(payload.id);
  else disabled.add(payload.id);
  store.setSettings({ disabledSkills: [...disabled] });
  return skillScan(payload.root);
});

ipcMain.handle("skills:remove", (_event, payload = {}) => {
  skills.remove({ root: payload.root, userDir: skillsDir(), builtinDir: builtinSkillsDir(), id: payload.id });
  return skillScan(payload.root);
});

/* -------------------------------- agent -------------------------------- */

function startAgentRun({ sessionId, session, settings, context, origin = "desktop" }) {
  if (running.has(sessionId)) stopAgentRun(sessionId);
  const controller = new AbortController();
  running.set(sessionId, controller);

  const emit = (event) => {
    // A newer run owns this session now; an old one winding down must not write into it.
    if (running.has(sessionId) && running.get(sessionId) !== controller) return;
    // Phones subscribed to the remote server always see live events.
    remote?.broadcast({ kind: "event", sessionId, event });
    if (origin === "remote") remote?.handleEvent(sessionId, event);
    else win?.webContents.send("agent:event", { sessionId, event });
  };

  const approve = ({ id }) =>
    new Promise((resolve) => {
      const key = approvalKey(sessionId, id);
      const entry = { sessionId, resolve };
      pendingApprovals.set(key, entry);
      setTimeout(() => {
        if (pendingApprovals.get(key) !== entry) return;
        pendingApprovals.delete(key);
        resolve("deny");
      }, 5 * 60_000);
    });

  const liveSession = { ...session, transcript: [...(session.transcript || [])] };
  if (context) liveSession.transcript.push({ role: "user", content: context });
  const turnId = String(Date.now());
  const turnDir = checkpointDir(sessionId, turnId);

  // The renderer never receives the API key, so resolve credentials here.
  const stored = store.getState().settings.provider || {};
  const liveSettings = {
    ...settings,
    provider: {
      ...stored,
      ...(settings.provider || {}),
      apiKey: decrypt(stored.apiKeyEnc || ""),
    },
  };

  runAgent({
    session: liveSession,
    settings: liveSettings,
    emit,
    approve,
    checkpointDir: turnDir,
    mcp: {
      tools: mcp.toolDefinitions(),
      call: (serverId, toolName, args) => mcp.callTool(serverId, toolName, args),
    },
    skills: {
      available: skillIndex(liveSession.projectPath),
      load: (name, resource) =>
        skills.read({
          root: liveSession.projectPath,
          userDir: skillsDir(),
          builtinDir: builtinSkillsDir(),
          id: name,
          resource,
          disabled: store.getState().settings.disabledSkills || [],
        }),
    },
    signal: controller.signal,
    onTranscript: (transcript) => emit({ type: "transcript", transcript }),
  })
    .catch((error) => emit({ type: "error", message: error?.message || String(error) }))
    .finally(() => {
      if (running.get(sessionId) === controller) running.delete(sessionId);
      emit({ type: "finished" });
      win?.webContents.send("agent:checkpoints", { sessionId });
    });

  return { ok: true };
}

function stopAgentRun(sessionId) {
  running.get(sessionId)?.abort();
  running.delete(sessionId);
  // Only this session's questions: other sessions may be waiting on the user too.
  for (const [key, entry] of pendingApprovals) {
    if (entry.sessionId !== sessionId) continue;
    pendingApprovals.delete(key);
    entry.resolve("deny");
  }
  return true;
}

/** Tool-call ids are chosen by the model and can repeat across sessions. */
function approvalKey(sessionId, id) {
  return JSON.stringify([String(sessionId), String(id)]);
}

/** Stop its agent and drop the phone's live copy first: either would otherwise write the session back. */
function deleteSession(id) {
  stopAgentRun(id);
  remote?.forget(id);
  store.removeSession(id);
}

function answerApproval(sessionId, id, decision) {
  const key = approvalKey(sessionId, id);
  const entry = pendingApprovals.get(key);
  if (!entry) return false;
  pendingApprovals.delete(key);
  entry.resolve(decision);
  return true;
}

ipcMain.handle("agent:start", (_event, payload) =>
  startAgentRun({
    sessionId: payload.sessionId,
    session: payload.session,
    settings: payload.settings,
    context: payload.context,
    origin: "desktop",
  }),
);

ipcMain.handle("agent:respond", (_event, { sessionId, id, decision }) => answerApproval(sessionId, id, decision));

ipcMain.handle("agent:stop", (_event, sessionId) => stopAgentRun(sessionId));

/** Every turn of a session that can still be undone, newest first. */
ipcMain.handle("agent:checkpoints", (_event, sessionId) => {
  const dir = path.join(checkpointsRoot(), String(sessionId).replace(/[^\w.-]/g, "_"));
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  } catch {
    return [];
  }
  return entries
    .map((entry) => {
      let files = [];
      try {
        const manifest = JSON.parse(fs.readFileSync(path.join(dir, entry.name, "manifest.json"), "utf8"));
        if (Array.isArray(manifest)) files = manifest.map((item) => ({ path: item.path, created: !!item.created }));
      } catch {}
      return { turnId: entry.name, at: Number(entry.name) || 0, files };
    })
    .filter((turn) => turn.files.length)
    .sort((a, b) => b.at - a.at);
});

ipcMain.handle("agent:revert", (_event, { sessionId, turnId, root }) => {
  const dir = checkpointDir(sessionId, turnId);
  const result = tools.revertCheckpoint(root, dir);
  if (result.ok) win?.webContents.send("agent:checkpoints", { sessionId });
  return result;
});

/* ---------------------------- remote access ---------------------------- */

function createRemote() {
  return new RemoteServer({
    version: () => app.getVersion(),
    settings: () => store.getState().settings,
    projects: () => store.getState().projects,
    sessions: () => store.getState().sessions,
    session: (id) => store.getState().sessions.find((item) => item.id === id),
    saveSession: (session) => store.upsertSession(session),
    deleteSession: (id) => deleteSession(id),
    isRunning: (id) => running.has(id),
    providerReady: () => !!store.getState().settings.provider?.apiKeyEnc,
    setAutoAccept: (value) => store.setSettings({ autoAccept: !!value }),
    respond: (sessionId, id, decision) => answerApproval(sessionId, id, decision),
    stopAgent: (id) => stopAgentRun(id),
    startAgent: ({ sessionId, session }) =>
      startAgentRun({ sessionId, session, settings: store.getState().settings, origin: "remote" }),
    onSession: (session) => win?.webContents.send("session:sync", session),
  });
}

ipcMain.handle("remote:state", async () => {
  const state = await remote.state();
  return { ...state, enabled: !!store.getState().settings.remote?.enabled };
});

ipcMain.handle("remote:set", async (_event, patch = {}) => {
  const current = store.getState().settings.remote || {};
  const next = { ...current, ...patch };
  store.setSettings({ remote: next });
  if (next.enabled) await remote.start(next.port, { allowLan: !!next.allowLan });
  else remote.stop();
  return { ...(await remote.state()), enabled: !!next.enabled };
});

ipcMain.handle("remote:rotate", async () => {
  remote.rotateCode();
  return remote.state();
});

ipcMain.handle("remote:devices", () => remote.devices());

ipcMain.handle("remote:revoke", (_event, id) => remote.revoke(String(id || "")));

/* ------------------------------- github -------------------------------- */

function githubToken() {
  return decrypt(store.getState().settings.github?.tokenEnc || "");
}

function publicGithub() {
  const saved = store.getState().settings.github || {};
  return {
    connected: !!saved.tokenEnc,
    login: saved.login || "",
    name: saved.name || "",
    avatarUrl: saved.avatarUrl || "",
    source: saved.source || "",
  };
}

ipcMain.handle("github:state", () => publicGithub());

ipcMain.handle("github:connect", async (_event, payload = {}) => {
  let token = String(payload.token || "").trim();
  let source = "token";
  if (!token) {
    token = await github.cliToken();
    source = "cli";
  }
  if (!token) {
    return {
      ok: false,
      state: publicGithub(),
      message: "No GitHub token found. Install and sign in with the GitHub CLI, or paste a personal access token.",
    };
  }
  try {
    const user = await github.account(token);
    store.setSettings({
      github: { tokenEnc: encrypt(token), login: user.login, name: user.name, avatarUrl: user.avatarUrl, source, connectedAt: Date.now() },
    });
    return { ok: true, state: publicGithub(), message: `Connected as ${user.login}` };
  } catch (error) {
    return { ok: false, state: publicGithub(), message: error?.message || "GitHub rejected the connection." };
  }
});

ipcMain.handle("github:disconnect", () => {
  store.setSettings({ github: { tokenEnc: "", login: "", name: "", avatarUrl: "", source: "" } });
  return publicGithub();
});

ipcMain.handle("github:repos", async (_event, query = "") => {
  const token = githubToken();
  if (!token) return { ok: false, message: "Connect GitHub first.", repos: [] };
  try {
    const repos = await github.repositories(token, query);
    return { ok: true, message: `${repos.length} repositories`, repos };
  } catch (error) {
    return { ok: false, message: error?.message || "Could not load repositories.", repos: [] };
  }
});

ipcMain.handle("github:clone", async (_event, payload = {}) => {
  const token = githubToken();
  if (!token) return { ok: false, message: "Connect GitHub first." };
  try {
    let destDir = payload.destDir || "";
    if (!destDir) {
      const result = await dialog.showOpenDialog(win, {
        title: "Clone into folder",
        properties: ["openDirectory", "createDirectory"],
        buttonLabel: "Clone here",
      });
      if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
      destDir = result.filePaths[0];
    }
    const cloned = await github.cloneRepo(token, payload.fullName, destDir);
    const project = addProject(cloned.path);
    return { ok: true, message: `Cloned ${payload.fullName}`, project: project || null, path: cloned.path };
  } catch (error) {
    return { ok: false, message: error?.message || "Clone failed." };
  }
});

ipcMain.handle("github:project", async (_event, root) => {
  if (!root) return { repo: false };
  try {
    return await github.projectState(root);
  } catch (error) {
    return { repo: false, error: error?.message || "Could not read this repository." };
  }
});

ipcMain.handle("github:sync", async (_event, payload = {}) => {
ipcMain.handle("notifications:show", async (_event, title, body) => {
  if (!win) return { ok: false, message: "No window" };
  try {
    const result = await dialog.showMessageBox(win, {
      type: "info",
      title: title || "G-Creation",
      message: body || "",
      buttons: ["OK"]
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error?.message || String(error) };
  }
});
  const token = githubToken();
  try {
    const result = await github.sync(payload.root, payload.action, token);
    return result;
  } catch (error) {
    return { ok: false, output: error?.message || "Command failed." };
  }
});
