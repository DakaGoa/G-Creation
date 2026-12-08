import fs from "node:fs";
import path from "node:path";

/**
 * Mods change how G-Creation looks. A mod is a folder with a mod.json and up to two parts:
 * - theme.css: loaded after the app's own styles, so it can restyle anything;
 * - background.html: a full-window scene behind the interface (canvas, WebGL, 3D), run in a
 *   sandboxed frame with no access to the app, files or commands.
 * The renderer loads both from gc-mod://<scope>/<folder>/<file>, served by resolveUrl below.
 */

export const SCHEME = "gc-mod";
const SCOPES = ["builtin", "user"];

const TYPES = {
  ".css": "text/css",
  ".html": "text/html",
  ".htm": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".wasm": "application/wasm",
};

export const mimeType = (file) => TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";

const exists = (file) => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

const isDir = (file) => {
  try {
    return fs.statSync(file).isDirectory();
  } catch {
    return false;
  }
};

/** Every mod in the built-in and user folders, sorted by folder. A broken mod.json is listed with its error. */
export function scan({ builtinDir, userDir }) {
  const found = [];
  for (const [scope, dir] of [["builtin", builtinDir], ["user", userDir]]) {
    if (!dir) continue;
    let folders = [];
    try {
      folders = fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    } catch {
      continue;
    }
    for (const folder of folders.sort((a, b) => a.localeCompare(b))) {
      const base = path.join(dir, folder);
      const manifestFile = path.join(base, "mod.json");
      if (!exists(manifestFile)) continue;
      const mod = {
        id: `${scope}:${folder}`,
        folder,
        scope,
        dir: base,
        url: `${SCHEME}://${scope}/${encodeURIComponent(folder)}/`,
        name: folder,
        description: "",
        version: "",
        author: "",
        css: null,
        background: null,
      };
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
        const text = (value) => (typeof value === "string" ? value.trim() : "");
        mod.name = text(manifest.name) || folder;
        mod.description = text(manifest.description);
        mod.version = text(manifest.version);
        mod.author = text(manifest.author);
        const css = text(manifest.css) || "theme.css";
        const background = text(manifest.background) || "background.html";
        mod.css = exists(path.join(base, css)) ? css.replace(/\\/g, "/") : null;
        mod.background = exists(path.join(base, background)) ? background.replace(/\\/g, "/") : null;
        if (!mod.css && !mod.background) mod.error = `Add ${css} or ${background} to this folder.`;
      } catch (error) {
        mod.error = `mod.json is not valid JSON: ${error.message}`;
      }
      found.push(mod);
    }
  }
  return found;
}

/** Map gc-mod://<scope>/<folder>/<file> to a file inside that mod's folder, or null. */
export function resolveUrl(url, dirs) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${SCHEME}:` || !SCOPES.includes(parsed.hostname) || !dirs[parsed.hostname]) return null;
  let parts;
  try {
    parts = parsed.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  // ":" would let path.resolve jump to another drive on Windows ("C:").
  if (parts.length < 2 || parts.some((part) => part === "." || part === ".." || /[/\\:]/.test(part))) return null;
  const root = path.resolve(dirs[parsed.hostname]);
  const modDir = path.resolve(root, parts[0]);
  const file = path.resolve(modDir, ...parts.slice(1));
  if (path.dirname(modDir) !== root || !file.startsWith(modDir + path.sep)) return null;
  return exists(file) ? file : null;
}

/** Calls onChange with the changed paths (relative, forward slashes) a moment after edits settle. */
export function watch(dir, onChange, delay = 200) {
  let timer = null;
  const changed = new Set();
  let watcher;
  try {
    watcher = fs.watch(dir, { recursive: true }, (_event, file) => {
      // Windows also reports the folder of an edited file; counting it would restart the scene on every CSS save.
      if (file && !isDir(path.join(dir, String(file)))) changed.add(String(file).split(path.sep).join("/"));
      clearTimeout(timer);
      timer = setTimeout(() => {
        const files = [...changed];
        changed.clear();
        onChange(files);
      }, delay);
    });
  } catch {
    return () => {};
  }
  return () => {
    clearTimeout(timer);
    watcher.close();
  };
}
