import { app } from "electron";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { merge } from "./store-merge.js";

const FILE = () => path.join(app.getPath("userData"), "g-creation.json");
/** One file per session, so a save writes only the sessions that changed. */
const SESSIONS = () => path.join(app.getPath("userData"), "sessions");
/** Pasted images, one file per distinct picture, referenced from the sessions that use it. */
const IMAGES = () => path.join(app.getPath("userData"), "images");

const baseSettings = {
  theme: "dark",
  accent: "violet",
  fontSize: 14,
  density: "comfortable",
  autoAccept: false,
  showRightPanel: true,
  provider: { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", apiKeyEnc: "" },
  providerKeys: {},
  recentModels: [],
  customModels: [],
  customProviders: [],
  lastProject: null,
  mcpServers: [],
  /** Folders outside the project that the agent may also read and edit. */
  trustedFolders: [],
  /** Hosts the agent may fetch pages from without asking. */
  allowedSites: [],
  /** Per project path: a command run after each turn, e.g. "npm test". */
  checkCommands: {},
  /** Closing the window hides it in the tray. */
  closeToTray: true,
  /** Global shortcut for a new chat from any app; "" = off. */
  quickAskKey: "Control+Alt+Space",
  /** The one-time "still running in the tray" notice was shown. */
  trayHintShown: false,
};

// devices: paired phones, by token hash. Kept apart from settings, so the window never sees or overwrites them.
const empty = () => ({ settings: baseSettings, projects: [], sessions: [], devices: [], meta: { createdAt: Date.now() } });

let state = empty();
/** Sessions to write, and sessions whose file to delete, at the next flush. */
let dirty = new Set();
let removed = new Set();
/** Files that would not load and were moved aside, so the app can tell the user. */
let rescuedFiles = [];

const sessionFile = (id) => path.join(SESSIONS(), `${String(id).replace(/[^\w.-]/g, "_")}.json`);

function writeAtomic(file, text) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text, "utf8");
  fs.renameSync(tmp, file);
}

/** A file that won't load (a hand edit, a damaged write) is moved aside so the next save can't overwrite it. */
function setAside(file, error) {
  const kept = `${file}.broken-${Date.now()}`;
  try {
    fs.renameSync(file, kept);
    rescuedFiles.push(kept);
    console.error(`Could not load ${file}; kept it as ${kept}`, error);
  } catch (renameError) {
    console.error(`Could not load ${file} or move it aside`, error, renameError);
  }
}

/* ------------------------------- images -------------------------------- */

const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };
const MIME = Object.fromEntries(Object.entries(EXT).map(([mime, ext]) => [ext, mime]));
// shortcut: cleared when it grows past 500 entries, so images of deleted sessions are not held forever.
const fileByDataUrl = new Map();

function storeImage(image) {
  const dataUrl = image?.dataUrl || "";
  let name = fileByDataUrl.get(dataUrl);
  if (!name) {
    const match = /^data:(image\/[\w+.-]+);base64,(.*)$/s.exec(dataUrl);
    if (!match || !EXT[match[1]]) return image;
    name = `${crypto.createHash("sha256").update(match[2]).digest("hex").slice(0, 40)}.${EXT[match[1]]}`;
    if (fileByDataUrl.size > 500) fileByDataUrl.clear();
    fileByDataUrl.set(dataUrl, name);
  }
  const file = path.join(IMAGES(), name);
  if (!fs.existsSync(file)) writeAtomic(file, Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"));
  const { dataUrl: _inline, ...rest } = image;
  return { ...rest, file: name };
}

/** `cache` gives both copies of a picture (message and transcript) the same string in memory. */
function loadImage(image, cache) {
  if (!image?.file) return image;
  const { file, ...rest } = image;
  const name = path.basename(String(file));
  let dataUrl = cache.get(name);
  if (dataUrl === undefined) {
    try {
      const bytes = fs.readFileSync(path.join(IMAGES(), name));
      dataUrl = `data:${MIME[path.extname(name).slice(1)] || "image/png"};base64,${bytes.toString("base64")}`;
      fileByDataUrl.set(dataUrl, name);
    } catch {
      dataUrl = "";
    }
    cache.set(name, dataUrl);
  }
  // A picture whose file is gone is dropped; an empty data URL would fail the request to the model.
  return dataUrl ? { ...rest, dataUrl } : null;
}

/** Applies `fn` to each image in the messages shown and in the transcript sent to the model. */
function mapImages(session, fn) {
  const each = (entry) =>
    Array.isArray(entry?.images) && entry.images.length ? { ...entry, images: entry.images.map(fn).filter(Boolean) } : entry;
  return {
    ...session,
    ...(Array.isArray(session.messages) ? { messages: session.messages.map(each) } : {}),
    ...(Array.isArray(session.transcript) ? { transcript: session.transcript.map(each) } : {}),
  };
}

/* ------------------------------ load / save ----------------------------- */

function loadSessions(order) {
  let names = [];
  try {
    names = fs.readdirSync(SESSIONS()).filter((name) => name.endsWith(".json"));
  } catch {
    return [];
  }
  const cache = new Map();
  const sessions = [];
  for (const name of names) {
    const file = path.join(SESSIONS(), name);
    try {
      sessions.push(mapImages(JSON.parse(fs.readFileSync(file, "utf8")), (image) => loadImage(image, cache)));
    } catch (error) {
      setAside(file, error);
    }
  }
  // Nothing references them any more: their sessions were deleted. Kept if a session file failed, it may use them.
  if (!rescuedFiles.length) {
    const used = new Set(cache.keys());
    try {
      for (const name of fs.readdirSync(IMAGES())) if (!used.has(name)) fs.rmSync(path.join(IMAGES(), name), { force: true });
    } catch {}
  }
  const rank = new Map(order.map((id, index) => [id, index]));
  return sessions.sort(
    (a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || (b.updatedAt || 0) - (a.updatedAt || 0),
  );
}

export function load() {
  rescuedFiles = [];
  fileByDataUrl.clear();
  dirty = new Set();
  removed = new Set();
  let parsed = null;
  try {
    parsed = JSON.parse(fs.readFileSync(FILE(), "utf8"));
  } catch (error) {
    if (error?.code !== "ENOENT") setAside(FILE(), error);
  }
  state = empty();
  if (parsed) {
    state.settings = merge(baseSettings, parsed.settings || {});
    state.projects = Array.isArray(parsed.projects) ? parsed.projects : [];
    state.meta = merge({ createdAt: Date.now() }, parsed.meta || {});
    state.devices = Array.isArray(parsed.devices) ? parsed.devices : [];
  }
  if (Array.isArray(parsed?.sessions) && parsed.sessions.length) {
    // Older versions kept every session in this one file. Keep a copy, then split it at the next save.
    try {
      fs.copyFileSync(FILE(), `${FILE()}.before-split`, fs.constants.COPYFILE_EXCL);
    } catch {}
    state.sessions = parsed.sessions;
    for (const session of state.sessions) dirty.add(session.id);
    save();
  } else {
    state.sessions = loadSessions(Array.isArray(parsed?.sessionIds) ? parsed.sessionIds : []);
  }
  return state;
}

let timer = null;
export function save() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(flush, 180);
}

export function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  try {
    fs.mkdirSync(SESSIONS(), { recursive: true });
    fs.mkdirSync(IMAGES(), { recursive: true });
    for (const id of dirty) {
      const session = state.sessions.find((item) => item.id === id);
      if (session) writeAtomic(sessionFile(id), JSON.stringify(mapImages(session, storeImage)));
    }
    for (const id of removed) fs.rmSync(sessionFile(id), { force: true });
    // Sessions first: until this rename, an older file with every session inside is still the one that loads.
    const { sessions, ...rest } = state;
    writeAtomic(FILE(), JSON.stringify({ ...rest, sessionIds: sessions.map((session) => session.id) }, null, 2));
    dirty.clear();
    removed.clear();
  } catch (error) {
    console.error("Failed to persist G-Creation data", error);
  }
}

export function getState() {
  return state;
}

export function setSettings(patch) {
  state.settings = merge(state.settings, patch);
  save();
  return state.settings;
}

export function getDevices() {
  return state.devices;
}

export function setDevices(devices) {
  state.devices = devices;
  save();
}

export function setProjects(projects) {
  state.projects = projects;
  save();
  return state.projects;
}

export function upsertSession(session) {
  const idx = state.sessions.findIndex((s) => s.id === session.id);
  if (idx >= 0) state.sessions[idx] = session;
  else state.sessions.unshift(session);
  dirty.add(session.id);
  removed.delete(session.id);
  save();
  return session;
}

export function removeSession(id) {
  state.sessions = state.sessions.filter((s) => s.id !== id);
  dirty.delete(id);
  removed.add(id);
  save();
}

export function dataPath() {
  return FILE();
}

/** Files moved aside at the last load because they would not load. */
export function rescued() {
  return [...rescuedFiles];
}
