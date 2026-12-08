import fs from "node:fs";
import path from "node:path";

/**
 * Agent Skills for G-Creation.
 *
 * A skill is a folder with a SKILL.md file: YAML-ish frontmatter (`name`,
 * `description`) followed by instructions, plus optional resource files next to
 * it. Skills are discovered from the project and from the app data folder:
 *
 *   <project>/.g-creation/skills/<skill>/SKILL.md   (created from Settings → Skills)
 *   <project>/.claude/skills/<skill>/SKILL.md       (compatible with Claude skills)
 *   <userData>/skills/<skill>/SKILL.md              (available in every project)
 *   <resources>/skills/<skill>/SKILL.md             (built in: shipped with the app, read-only)
 *
 * Sources are searched in that order, so a project or user skill wins over a built-in one with the same name.
 *
 * The agent only sees a name + description index and pulls the full
 * instructions with the `use_skill` tool when the work matches.
 */

const PROJECT_SOURCE = ".g-creation/skills";
const COMPAT_SOURCE = ".claude/skills";
const MAX_FILES = 400;
const MAX_DEPTH = 8;
const MAX_RESOURCE = 400_000;

const slug = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

function isDir(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Frontmatter is read simply: top-level `key: value` lines. An indented line continues the key above it,
 * which covers YAML block values (`description: >` or `|`) and long values wrapped onto the next lines.
 */
export function parseSkillFile(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(String(text || ""));
  if (!match) return { data: {}, body: String(text || "") };
  const data = {};
  let key = "";
  let block = "";
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (pair) {
      key = pair[1].toLowerCase();
      const value = pair[2].trim();
      block = /^[>|][+-]?$/.test(value) ? value[0] : "";
      data[key] = block ? "" : value;
    } else if (key && /^\s+\S/.test(line)) {
      data[key] = data[key] ? `${data[key]}${block === "|" ? "\n" : " "}${line.trim()}` : line.trim();
    }
  }
  for (const name of Object.keys(data)) data[name] = data[name].replace(/^["']|["']$/g, "");
  return { data, body: String(text || "").slice(match[0].length) };
}

function listFiles(dir, base = "", depth = 0) {
  if (depth > MAX_DEPTH) return [];
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const entry of entries) {
    if (out.length >= MAX_FILES) break;
    if (entry.name.startsWith(".")) continue;
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...listFiles(path.join(dir, entry.name), rel, depth + 1));
    } else if (entry.isFile()) {
      let size = 0;
      try {
        size = fs.statSync(path.join(dir, entry.name)).size;
      } catch {}
      out.push({ name: entry.name, path: rel, size });
    }
  }
  return out;
}

function sources({ root, userDir, builtinDir }) {
  const list = [];
  if (root) {
    list.push({ id: "project", dir: path.join(root, PROJECT_SOURCE), label: PROJECT_SOURCE, scope: "project" });
    list.push({ id: "claude", dir: path.join(root, COMPAT_SOURCE), label: COMPAT_SOURCE, scope: "project" });
  }
  if (userDir) list.push({ id: "user", dir: userDir, label: "app data", scope: "user" });
  if (builtinDir) list.push({ id: "builtin", dir: builtinDir, label: "built-in", scope: "builtin" });
  return list;
}

/** Every skill visible for a project, with enablement resolved from settings. */
export function scan({ root, userDir, builtinDir, disabled = [] } = {}) {
  const off = new Set(disabled || []);
  const found = [];
  for (const source of sources({ root, userDir, builtinDir })) {
    if (!isDir(source.dir)) continue;
    let folders = [];
    try {
      folders = fs
        .readdirSync(source.dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b));
    } catch {
      continue;
    }
    for (const folder of folders) {
      const dir = path.join(source.dir, folder);
      const file = path.join(dir, "SKILL.md");
      let raw = "";
      try {
        raw = fs.readFileSync(file, "utf8");
      } catch {
        continue;
      }
      const { data, body } = parseSkillFile(raw);
      const id = `${source.id}:${folder}`;
      found.push({
        id,
        name: String(data.name || folder),
        description: String(data.description || ""),
        folder,
        dir,
        path: file,
        scope: source.scope,
        source: source.label,
        files: listFiles(dir).filter((entry) => entry.path !== "SKILL.md"),
        lines: body.trim() ? body.trim().split(/\r?\n/).length : 0,
        enabled: !off.has(id),
      });
    }
  }
  return found;
}

function find({ root, userDir, builtinDir, id, disabled }) {
  const needle = String(id || "").trim().toLowerCase();
  if (!needle) throw new Error("A skill name is required.");
  const all = scan({ root, userDir, builtinDir, disabled });
  const matches = (item) =>
    item.id.toLowerCase() === needle || item.name.toLowerCase() === needle || item.folder.toLowerCase() === needle;
  // A turned-off skill must not shadow an enabled one with the same name.
  const skill = all.find((item) => item.enabled && matches(item)) || all.find(matches);
  if (!skill) {
    const known = all.map((item) => item.name).join(", ");
    throw new Error(`Unknown skill: ${id}${known ? `. Available: ${known}` : ""}`);
  }
  return skill;
}

/** Read a skill's instructions, or one of its resource files. */
export function read({ root, userDir, builtinDir, id, resource, disabled = [] } = {}) {
  const skill = find({ root, userDir, builtinDir, id, disabled });
  if (!skill.enabled) throw new Error(`${skill.name} is turned off in Settings → Skills.`);
  if (!resource) {
    return { name: skill.name, resource: "", text: fs.readFileSync(path.join(skill.dir, "SKILL.md"), "utf8") };
  }
  const rel = String(resource).replace(/\\/g, "/").replace(/^[/]+/, "");
  const full = path.resolve(skill.dir, rel);
  if (full !== skill.dir && !full.startsWith(skill.dir + path.sep)) {
    throw new Error("That resource path is outside the skill folder.");
  }
  let stat;
  try {
    stat = fs.statSync(full);
  } catch {
    throw new Error(`Resource not found in ${skill.name}: ${rel}`);
  }
  if (!stat.isFile()) throw new Error(`${rel} is not a file.`);
  if (stat.size > MAX_RESOURCE) throw new Error(`${rel} is too large to load (${Math.round(stat.size / 1024)} KB).`);
  return { name: skill.name, resource: rel, text: fs.readFileSync(full, "utf8") };
}

/** Write a new project skill and return the folder it created. */
export function create({ root, userDir, name, description = "", body = "", scope = "project" } = {}) {
  const clean = String(name || "").trim();
  if (!clean) throw new Error("A skill needs a name.");
  const target = sources({ root, userDir }).find((source) => source.id === (scope === "user" ? "user" : "project"));
  if (!target) throw new Error(scope === "user" ? "The skills folder is unavailable." : "Open a project before creating a skill.");
  const folder = slug(clean) || `skill-${Date.now()}`;
  const dir = path.join(target.dir, folder);
  if (fs.existsSync(path.join(dir, "SKILL.md"))) throw new Error(`A skill called ${clean} already exists here.`);
  fs.mkdirSync(dir, { recursive: true });
  const summary = String(description || "").replace(/\r?\n/g, " ").trim().replace(/"/g, "'");
  const instructions = String(body || "").trim() || `# ${clean}\n\nDescribe the steps, conventions and checks for this work.`;
  const content = `---\nname: ${clean}\ndescription: "${summary}"\n---\n\n${instructions}\n`;
  fs.writeFileSync(path.join(dir, "SKILL.md"), content, "utf8");
  return { dir, path: path.join(dir, "SKILL.md") };
}

/** Delete a skill folder. Only folders inside a project or app-data skills directory are touched; built-ins stay. */
export function remove({ root, userDir, builtinDir, id } = {}) {
  const skill = find({ root, userDir, builtinDir, id });
  if (skill.scope === "builtin") throw new Error(`${skill.name} ships with G-Creation. Turn it off instead.`);
  const allowed = sources({ root, userDir }).some((source) => skill.dir.startsWith(source.dir + path.sep));
  if (!allowed) throw new Error("That skill lives outside the skills folders.");
  fs.rmSync(skill.dir, { recursive: true, force: true });
  return { id: skill.id, name: skill.name };
}
