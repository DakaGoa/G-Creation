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

export function editFile(root, rel, oldString, newString, replaceAll = false) {
  const full = safePath(root, rel);
  if (!fs.existsSync(full)) throw new Error(`File not found: ${rel}`);
  const before = fs.readFileSync(full, "utf8");
  if (!oldString) throw new Error("old_string is required");
  const occurrences = before.split(oldString).length - 1;
  if (occurrences === 0) throw new Error("old_string was not found in the file");
  if (occurrences > 1 && !replaceAll) throw new Error(`old_string appears ${occurrences} times; add more context or set replace_all`);
  const after = replaceAll ? before.split(oldString).join(newString) : before.replace(oldString, newString);
  fs.writeFileSync(full, after, "utf8");
  return { path: rel, replacements: replaceAll ? occurrences : 1, before, after };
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
  const needle = String(pattern || "").replace(/\*/g, "").toLowerCase();
  const matched = needle ? files.filter((f) => f.toLowerCase().includes(needle)) : files;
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

export function runCommand(root, command, timeoutOrOptions = 120_000, onDataArg) {
  const options =
    typeof timeoutOrOptions === "number" ? { timeoutMs: timeoutOrOptions, onData: onDataArg } : timeoutOrOptions || {};
  const onData = options.onData || onDataArg;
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
export function revertCheckpoint(root, dir) {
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
  for (const entry of manifest) {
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
  try {
    fs.renameSync(manifestPath, path.join(dir, "manifest.undone.json"));
  } catch {}
  return { ok: true, restored, removed, skipped };
}

/** Runs git without a shell, so a file or branch name can never be read as a command. */
export function git(cwd, args, timeout = 180_000) {
  return new Promise((resolve) => {
    execFile(
      "git",
      args,
      { cwd, windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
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
