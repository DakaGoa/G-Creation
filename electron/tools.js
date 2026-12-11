import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, spawn } from "node:child_process";

const IGNORED = new Set([
  "node_modules", ".git", "dist", "build", "out", ".next", ".turbo", ".cache",
  "target", "vendor", "__pycache__", ".venv", "venv", ".idea", ".vscode",
  ".g-creation",
]);

const MAX_READ = 220_000;
const MAX_TOOL_RESULT = 60_000;

/** Folders the user trusts besides the project: the tools also work there, given a full path. */
let trusted = [];

export function setTrustedFolders(dirs) {
  trusted = (Array.isArray(dirs) ? dirs : []).filter((dir) => typeof dir === "string" && dir).map((dir) => path.resolve(dir));
}

export function trustedFolders() {
  return [...trusted];
}

function inside(base, full) {
  const fold = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
  return fold(full) === fold(base) || fold(full).startsWith(fold(base) + path.sep);
}

export function safePath(root, rel) {
  const raw = path.normalize(String(rel || "."));
  if (path.isAbsolute(raw)) {
    const full = path.resolve(raw);
    if (trusted.some((dir) => inside(dir, full))) return full;
  }
  // Anything else is read from the project root, a leading slash included.
  const full = path.resolve(root, raw.replace(/^([/\\])+/, ""));
  if (!inside(path.resolve(root), full)) throw new Error(`Path escapes the project and the trusted folders: ${rel}`);
  return full;
}

function isText(buffer) {
  const sample = buffer.subarray(0, 4096);
  for (const byte of sample) if (byte === 0) return false;
  return true;
}

export function readFile(root, rel, offset = 1, limit = 400) {
  const full = safePath(root, rel);
  const stat = fs.statSync(full);
  if (stat.size > MAX_READ) throw new Error(`File is too large to read (${Math.round(stat.size / 1024)} KB)`);
  const buffer = fs.readFileSync(full);
  if (!isText(buffer)) throw new Error("File appears to be binary");
  const text = buffer.toString("utf8");
  const lines = text.split(/\r?\n/);
  const start = Math.max(1, Number(offset) || 1);
  const count = Math.min(2000, Math.max(1, Number(limit) || 400));
  const slice = lines.slice(start - 1, start - 1 + count);
  const numbered = slice.map((line, i) => `${String(start + i).padStart(6)}| ${line}`).join("\n");
  const suffix = start - 1 + count < lines.length ? `\n… ${lines.length - (start - 1 + count)} more lines` : "";
  return { content: numbered + suffix, lines: lines.length, path: rel, text };
}

export function writeFile(root, rel, content) {
  const full = safePath(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const existed = fs.existsSync(full);
  const before = existed ? fs.readFileSync(full, "utf8") : "";
  fs.writeFileSync(full, content ?? "", "utf8");
  return { path: rel, created: !existed, bytes: Buffer.byteLength(content ?? ""), before, after: content ?? "" };
}

/** The text after an edit, without writing it. Throws the same errors the edit would. */
function applyEdit(before, oldString, newString, replaceAll) {
  if (!oldString) throw new Error("old_string is required");
  const occurrences = before.split(oldString).length - 1;
  if (occurrences === 0) throw new Error("old_string was not found in the file");
  if (occurrences > 1 && !replaceAll) throw new Error(`old_string appears ${occurrences} times; add more context or set replace_all`);
  // A function replacement keeps "$&" and friends in the new text literal.
  const after = replaceAll ? before.split(oldString).join(newString) : before.replace(oldString, () => newString);
  return { after, replacements: replaceAll ? occurrences : 1 };
}

export function editFile(root, rel, oldString, newString, replaceAll = false) {
  const full = safePath(root, rel);
  if (!fs.existsSync(full)) throw new Error(`File not found: ${rel}`);
  const before = fs.readFileSync(full, "utf8");
  const { after, replacements } = applyEdit(before, oldString, newString, replaceAll);
  fs.writeFileSync(full, after, "utf8");
  return { path: rel, replacements, before, after };
}

/** What a write_file or edit_file call would change, for the approval card. Null when it can't be worked out. */
export function previewChange(root, name, args) {
  try {
    const full = safePath(root, args.path);
    const before = fs.existsSync(full) ? fs.readFileSync(full, "utf8") : "";
    const after = name === "write_file" ? String(args.content ?? "") : applyEdit(before, args.old_string, args.new_string, !!args.replace_all).after;
    return { before: before.slice(0, 6000), after: after.slice(0, 6000) };
  } catch {
    return null;
  }
}

export function listDir(root, rel = ".") {
  const full = safePath(root, rel);
  const entries = fs.readdirSync(full, { withFileTypes: true })
    .filter((e) => !IGNORED.has(e.name))
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
  return entries.map((e) => ({
    name: e.name,
    path: path.posix.join(rel === "." ? "" : rel.replace(/\\/g, "/"), e.name),
    type: e.isDirectory() ? "dir" : "file",
    size: e.isDirectory() ? 0 : fs.statSync(path.join(full, e.name)).size,
  }));
}

export function tree(root, rel = ".", depth = 2) {
  const make = (dirRel, level) => {
    if (level > depth) return [];
    return listDir(root, dirRel).map((entry) => {
      const node = { ...entry };
      if (entry.type === "dir" && level < depth) {
        try {
          node.children = make(entry.path, level + 1);
        } catch {
          node.children = [];
        }
      }
      return node;
    });
  };
  return make(rel, 1);
}

function walk(root, dir, out, budget) {
  if (out.length >= budget) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (out.length >= budget) return;
    if (IGNORED.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(root, full, out, budget);
    else out.push(path.relative(root, full).replace(/\\/g, "/"));
  }
}

export function glob(root, pattern = "", limit = 300) {
  const files = [];
  walk(root, root, files, 6000);
  // "*" and "**/" stand for anything: the pieces between them must appear in order. Without "*" it is a plain substring.
  // shortcut: "src/*.ts" also matches nested files; fine for finding files, swap in a real glob matcher if exact matches matter.
  const raw = String(pattern || "").toLowerCase();
  const pieces = raw.split(/\*+\/?/).filter(Boolean);
  // With a wildcard, the text after the last "*" must end the path: "*.ts" is not "*.tsx".
  const anchored = raw.includes("*") && !raw.endsWith("*") && pieces.length > 0;
  const fits = (file) => {
    const name = file.toLowerCase();
    let at = 0;
    for (const piece of pieces) {
      at = name.indexOf(piece, at);
      if (at < 0) return false;
      at += piece.length;
    }
    return !anchored || name.endsWith(pieces.at(-1));
  };
  const matched = files.filter(fits);
  return { files: matched.slice(0, limit), total: matched.length };
}

export function grep(root, pattern, limit = 80) {
  let regex;
  try {
    regex = new RegExp(pattern, "i");
  } catch (error) {
    throw new Error(`Invalid pattern: ${error.message}`);
  }
  const files = [];
  walk(root, root, files, 4000);
  const hits = [];
  for (const rel of files) {
    if (hits.length >= limit) break;
    let text;
    try {
      const buf = fs.readFileSync(path.join(root, rel));
      if (buf.length > 400_000 || !isText(buf)) continue;
      text = buf.toString("utf8");
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (regex.test(lines[i])) {
        hits.push({ path: rel, line: i + 1, text: lines[i].slice(0, 240) });
        if (hits.length >= limit) break;
      }
    }
  }
  return { hits, scanned: files.length };
}

const decodeMap = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(text) {
  return String(text).replace(/&(#[xX]?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity) => {
    const key = entity.toLowerCase();
    if (key.startsWith("#x")) {
      const code = parseInt(key.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (key.startsWith("#")) {
      const code = parseInt(key.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return decodeMap[key] ?? match;
  });
}

export function htmlToText(html) {
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").trim());
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    // The title is returned on its own; leaving it in the text says it twice.
    .replace(/<title[\s\S]*?<\/title>/gi, " ")
    .replace(/<(script|style|noscript|template|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/?(p|div|section|article|header|footer|main|li|tr|h[1-6]|table|form|pre|nav|aside)[^>]*>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  const text = decodeEntities(body)
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title, text };
}

/** The host of an http(s) URL, lowercased, or "" for anything else (a local file, a typo). */
export function webHost(url) {
  try {
    const parsed = new URL(String(url || "").trim());
    return /^https?:$/.test(parsed.protocol) ? parsed.hostname.toLowerCase() : "";
  } catch {
    return "";
  }
}

/**
 * Read a page or a local file as plain text. Local paths stay inside the project,
 * the same rule the file tools follow.
 */
export async function fetchUrl(root, url, maxChars = 40_000) {
  const raw = String(url || "").trim();
  if (!raw) throw new Error("url is required");
  const limit = Math.min(120_000, Math.max(500, Number(maxChars) || 40_000));
  const truncate = (text) =>
    text.length > limit ? `${text.slice(0, limit)}\n… truncated at ${limit} characters` : text;

  if (/^file:/i.test(raw) || !/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    const rel = raw.replace(/^file:\/*/i, "");
    const full = safePath(root, decodeURIComponent(rel));
    const buffer = fs.readFileSync(full);
    if (!isText(buffer)) throw new Error(`File appears to be binary: ${rel}`);
    const source = buffer.toString("utf8");
    const html = /\.(html?|xhtml)$/i.test(full) || /^\s*<(!doctype|html)/i.test(source);
    const parsed = html ? htmlToText(source) : { title: "", text: source };
    return {
      url: `file:///${full.replace(/\\/g, "/")}`,
      status: 200,
      contentType: html ? "text/html" : "text/plain",
      title: parsed.title,
      text: truncate(parsed.text || "(empty file)"),
    };
  }

  if (!/^https?:/i.test(raw)) throw new Error(`Only http, https and file URLs are supported: ${raw}`);
  let response;
  try {
    response = await fetch(raw, {
      redirect: "follow",
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; G-Creation/1.0)",
        accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    if (error?.name === "TimeoutError") throw new Error(`Timed out fetching ${raw}`);
    throw new Error(`Could not fetch ${raw}: ${error?.message || String(error)}`);
  }
  const contentType = response.headers.get("content-type") || "";
  const source = (await response.text()).slice(0, 3_000_000);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText} for ${raw}\n${source.slice(0, 1200)}`);
  }
  const parsed = /html|xml/i.test(contentType) ? htmlToText(source) : { title: "", text: source };
  return {
    url: response.url || raw,
    status: response.status,
    contentType,
    title: parsed.title,
    text: truncate(parsed.text || "(no readable text)"),
  };
}

/**
 * Windows `cmd.exe` re-parses quotes that Node escapes for it, so a command such as
 * `node -e "const n=require('net')"` reaches node unterminated. Writing the command
 * to a temporary script keeps the text exactly as the model wrote it.
 */
function commandScript(command) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "g-creation-cmd-"));
  const file = path.join(dir, "run.cmd");
  fs.writeFileSync(file, `@echo off\r\n${command}\r\n`, "utf8");
  return { dir, file };
}

function killTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === "win32") {
      const killer = spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" });
      killer.on("error", () => {});
      return;
    }
    child.kill("SIGTERM");
  } catch {}
}

/** Background commands outlive their tool call; quitting the app stops them. */
const backgroundChildren = new Set();

export function killBackground() {
  for (const child of backgroundChildren) killTree(child);
  backgroundChildren.clear();
}

export function runCommand(root, command, options = {}) {
  const onData = options.onData;
  const background = !!options.background;
  const signal = options.signal;
  const timeoutMs = Math.min(30 * 60_000, Math.max(1000, Number(options.timeoutMs) || 120_000));
  const text = String(command || "").trim();
  if (!text) return Promise.resolve({ ok: false, output: "No command provided.", code: null });
  if (signal?.aborted) return Promise.resolve({ ok: false, output: "[stopped before it started]", code: null });

  const win = process.platform === "win32";
  const script = win ? commandScript(text) : null;
  const file = win ? process.env.COMSPEC || "cmd.exe" : "/bin/sh";
  const args = win ? ["/d", "/s", "/c", `"${script.file}"`] : ["-lc", text];

  return new Promise((resolve) => {
    let output = "";
    let settled = false;
    let timer = null;
    const onAbort = () => {
      killTree(child);
      finish({ ok: false, output: `${output}\n[stopped]`, code: null });
    };
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // A background command has returned already; stopping the run must not kill it.
      signal?.removeEventListener("abort", onAbort);
      // The shell may still be reading its script; let it finish before removing it.
      if (script) setTimeout(() => fs.rmSync(script.dir, { recursive: true, force: true }), 3000).unref?.();
      resolve(result);
    };

    const child = spawn(file, args, {
      cwd: root,
      windowsHide: true,
      windowsVerbatimArguments: win,
      env: { ...process.env, CI: "1" },
    });
    const append = (chunk) => {
      const piece = chunk.toString();
      output += piece;
      if (output.length > 40_000) output = output.slice(-40_000);
      onData?.(piece);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    if (background) backgroundChildren.add(child);
    signal?.addEventListener("abort", onAbort, { once: true });

    timer = setTimeout(() => {
      if (background) {
        finish({ ok: true, output: output || "(no output yet)", code: null, background: true, pid: child.pid ?? null });
        return;
      }
      killTree(child);
      finish({ ok: false, output: `${output}\n[timed out after ${Math.round(timeoutMs / 1000)}s]`, code: null });
    }, background ? 1200 : timeoutMs);

    child.on("error", (error) => {
      backgroundChildren.delete(child);
      finish({ ok: false, output: `${output}\n${error.message}`, code: null });
    });
    child.on("close", (code) => {
      backgroundChildren.delete(child);
      finish({ ok: code === 0, output, code, pid: child.pid ?? null });
    });
  });
}

export function clip(text) {
  const value = typeof text === "string" ? text : JSON.stringify(text, null, 1);
  return value.length > MAX_TOOL_RESULT ? value.slice(0, MAX_TOOL_RESULT) + "\n… truncated" : value;
}

/* ------------------------------ checkpoints ------------------------------ */

/**
 * Save what a file looks like now, so a turn can be undone.
 *
 * The first snapshot of a path in a turn wins: reverting must return the file to
 * how it was before the turn started, not to how it looked halfway through.
 */
export function checkpoint(root, rel, dir) {
  if (!dir) return { saved: false };
  const full = safePath(root, rel);
  // One name per file, however the model spelled it (a.ts, ./a.ts, D:\proj\a.ts). Trusted-folder files keep their full path.
  const key = (inside(path.resolve(root), full) ? path.relative(path.resolve(root), full) : full).split(path.sep).join("/");
  const sameFile = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
  const manifestPath = path.join(dir, "manifest.json");
  let manifest = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (Array.isArray(parsed)) manifest = parsed;
  } catch {}
  if (manifest.some((entry) => typeof entry?.path === "string" && sameFile(entry.path, key))) return { saved: false };
  const existed = fs.existsSync(full);
  if (existed) {
    const target = path.join(dir, copyName(key));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(full, target);
  }
  manifest.push({ path: key, created: !existed });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  return { saved: true, created: !existed };
}

/** Where a checkpoint keeps its copy: project files under files/, trusted-folder files (full paths) under outside/. */
function copyName(key) {
  return path.isAbsolute(key) ? path.join("outside", key.replace(/:/g, "")) : path.join("files", key);
}

/**
 * Put every file in a checkpoint back. Files the turn created are removed;
 * files it changed are restored. Paths come from the manifest but are still
 * resolved through safePath, so a bad manifest cannot write outside the project
 * and the trusted folders. A file in a folder that is no longer trusted is skipped.
 */
export function revertCheckpoint(root, dir, only) {
  const manifestPath = path.join(dir, "manifest.json");
  let manifest = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (Array.isArray(parsed)) manifest = parsed;
  } catch {
    return { ok: false, restored: [], removed: [], reason: "This checkpoint has no manifest." };
  }
  const restored = [];
  const removed = [];
  const skipped = [];
  // `only`: one file, as turnFiles lists it; the rest of the turn stays undoable.
  const picked = only ? manifest.filter((entry) => entry?.path === only) : manifest;
  if (only && !picked.length) return { ok: false, restored, removed, reason: "Not in this checkpoint." };
  for (const entry of picked) {
    if (!entry || typeof entry.path !== "string") continue;
    let full;
    try {
      full = safePath(root, entry.path);
    } catch {
      skipped.push(entry.path);
      continue;
    }
    // An untrusted full path would otherwise land inside the project as a relative one.
    if (path.isAbsolute(entry.path) && full !== path.resolve(entry.path)) {
      skipped.push(entry.path);
      continue;
    }
    if (entry.created) {
      if (fs.existsSync(full)) {
        fs.rmSync(full, { force: true });
        removed.push(entry.path);
      }
      continue;
    }
    const source = path.join(dir, copyName(entry.path));
    if (!fs.existsSync(source)) continue;
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.copyFileSync(source, full);
    restored.push(entry.path);
  }
  // Undone once: a second undo would overwrite whatever the user changed since. The snapshot stays on disk.
  const rest = manifest.filter((entry) => !picked.includes(entry));
  try {
    if (rest.length) fs.writeFileSync(manifestPath, JSON.stringify(rest, null, 2), "utf8");
    else fs.renameSync(manifestPath, path.join(dir, "manifest.undone.json"));
  } catch {}
  return { ok: true, restored, removed, skipped };
}

/** Runs git without a shell, so a file or branch name can never be read as a command. */
export function git(cwd, args, timeout = 180_000, env = {}) {
  return new Promise((resolve) => {
    execFile(
      "git",
      args,
      { cwd, windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...env } },
      (error, stdout, stderr) => {
        resolve({ ok: !error, stdout: stdout || "", output: `${stdout || ""}${stderr || ""}`.trim(), code: error?.code ?? 0 });
      },
    );
  });
}

export async function gitInfo(root) {
  const [branch, status, stat] = await Promise.all([
    git(root, ["rev-parse", "--abbrev-ref", "HEAD"], 60_000),
    git(root, ["status", "--porcelain"], 60_000),
    git(root, ["diff", "--stat"], 60_000),
  ]);
  if (!branch.ok || !status.ok) return { repo: false, branch: null, changes: [], diffStat: "" };
  // Raw stdout: trimming would eat the leading space of the first status code.
  const changes = status.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => ({ status: line.slice(0, 2).trim(), path: line.slice(3).trim() }));
  return { repo: true, branch: branch.output, changes, diffStat: stat.stdout.trim() };
}

export async function gitDiff(root, file) {
  return (await git(root, file ? ["diff", "--", file] : ["diff"], 60_000)).stdout;
}

/* ---------------------- undo for what commands change ---------------------- */

/**
 * The project's files as a git tree, written through a temporary index: the real index,
 * branches and history are never touched. Null outside a git repo or if git fails.
 * shortcut: files git ignores (node_modules, build output) are not in it, so undo can't bring those back.
 */
export async function gitSnapshot(root) {
  const [top, prefix, indexPath] = await Promise.all([
    git(root, ["rev-parse", "--show-toplevel"], 15_000),
    // From git, not path.relative: git spells the top folder its own way (long name, not RUNNER~1; through junctions).
    git(root, ["rev-parse", "--show-prefix"], 15_000),
    git(root, ["rev-parse", "--git-path", "index"], 15_000),
  ]);
  if (!top.ok || !prefix.ok || !indexPath.ok) return null;
  const temp = path.join(os.tmpdir(), `g-creation-index-${process.pid}-${crypto.randomUUID()}`);
  try {
    // A copy of the real index lets git skip rehashing every file that hasn't changed.
    const real = path.resolve(root, indexPath.stdout.trim());
    if (fs.existsSync(real)) fs.copyFileSync(real, temp);
    const env = { GIT_INDEX_FILE: temp };
    if (!(await git(root, ["add", "-A", "--", "."], 300_000, env)).ok) return null;
    const tree = await git(root, ["write-tree"], 60_000, env);
    return tree.ok ? { top: top.stdout.trim(), prefix: prefix.stdout.trim().replace(/\/$/, ""), tree: tree.stdout.trim() } : null;
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

/** Save what changed in the project between two snapshots, so the turn can be undone. */
export async function recordGitChanges(root, dir, before, after) {
  if (!before || !after || before.tree === after.tree) return;
  const res = await git(before.top, ["diff", "--name-status", "-z", "--no-renames", before.tree, after.tree], 60_000);
  if (!res.ok) return;
  // Only the project: in a subfolder of a repo, the rest of the repo is the user's business.
  const prefix = before.prefix;
  const parts = res.stdout.split("\0").filter(Boolean);
  const files = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const file = parts[i + 1];
    if (!prefix || file.startsWith(`${prefix}/`)) files.push({ status: parts[i][0], path: file });
  }
  if (!files.length) return;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "git.json"), JSON.stringify({ top: before.top, prefix, tree: before.tree, files }, null, 2), "utf8");
}

const projectPath = (record, file) => (record.prefix ? file.slice(record.prefix.length + 1) : file);

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** Every file a turn changed that can still be undone: written by the agent, or changed by its commands. */
export function turnFiles(dir) {
  const files = new Map();
  const manifest = readJson(path.join(dir, "manifest.json"));
  for (const item of Array.isArray(manifest) ? manifest : []) {
    if (typeof item?.path === "string") files.set(item.path, { path: item.path, created: !!item.created });
  }
  const record = readJson(path.join(dir, "git.json"));
  for (const item of Array.isArray(record?.files) ? record.files : []) {
    const rel = projectPath(record, item.path);
    if (!files.has(rel)) files.set(rel, { path: rel, created: item.status === "A" });
  }
  return [...files.values()];
}

/** Put back what a turn's commands changed: changed and deleted files return, new files go. */
export async function revertGitChanges(dir, only) {
  const file = path.join(dir, "git.json");
  const record = readJson(file);
  if (!record?.top || !record?.tree || !Array.isArray(record.files)) return { ok: false, restored: [], removed: [] };
  const top = path.resolve(record.top);
  const restored = [];
  const removed = [];
  const picked = only ? record.files.filter((item) => projectPath(record, item.path) === only) : record.files;
  if (only && !picked.length) return { ok: false, restored, removed };
  const back = picked.filter((item) => item.status !== "A").map((item) => item.path);
  if (back.length) {
    // From a file, not argv: a big turn can change more paths than a Windows command line holds.
    const list = path.join(dir, "restore-paths.txt");
    fs.writeFileSync(list, back.map((item) => `:(literal)${item}`).join("\0"), "utf8");
    const res = await git(top, ["restore", `--source=${record.tree}`, "--worktree", `--pathspec-from-file=${list}`, "--pathspec-file-nul"], 120_000);
    fs.rmSync(list, { force: true });
    if (!res.ok) return { ok: false, restored, removed, reason: res.output || "git could not restore the files." };
    restored.push(...back.map((item) => projectPath(record, item)));
  }
  for (const item of picked.filter((entry) => entry.status === "A")) {
    const full = path.resolve(top, item.path);
    if (!inside(top, full)) continue;
    fs.rmSync(full, { force: true });
    removed.push(projectPath(record, item.path));
  }
  // Undone once, like the file checkpoint.
  const rest = record.files.filter((item) => !picked.includes(item));
  if (rest.length) fs.writeFileSync(file, JSON.stringify({ ...record, files: rest }, null, 2), "utf8");
  else fs.renameSync(file, path.join(dir, "git.undone.json"));
  return { ok: true, restored, removed };
}
