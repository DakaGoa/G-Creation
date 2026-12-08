/**
 * Fills bundled-skills/ with the skills G-Creation ships with: its own from skills/<name>/, and third-party ones
 * downloaded at the commits pinned in skills/sources.json.
 * Each repo is fetched shallow and sparse (only the listed folders and its license file), so big skill
 * collections cost a few seconds. The installer packs bundled-skills/ as resources/skills.
 *
 * Run: npm run skills
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "bundled-skills");
const { sources } = JSON.parse(fs.readFileSync(path.join(root, "skills", "sources.json"), "utf8"));
const SKIP = new Set([".git", "node_modules", "__pycache__", ".DS_Store"]);
const LICENSE = /^(licen[cs]e|copying)(\.(md|txt))?$/i;

const git = (cwd, ...args) => execFileSync("git", args, { cwd, stdio: ["ignore", "ignore", "inherit"] });

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const src = path.join(from, entry.name);
    if (entry.isDirectory()) copyDir(src, path.join(to, entry.name));
    else if (entry.isFile()) fs.copyFileSync(src, path.join(to, entry.name));
  }
}

/** Folders matching a path whose segments may be "*". */
function expand(base, pattern) {
  let dirs = [base];
  for (const part of pattern.split("/").filter((p) => p && p !== ".")) {
    dirs = dirs.flatMap((dir) => {
      if (part !== "*") return fs.existsSync(path.join(dir, part)) ? [path.join(dir, part)] : [];
      return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !SKIP.has(e.name)).map((e) => path.join(dir, e.name));
    });
  }
  return dirs;
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const notices = [];

// G-Creation's own skills live next to sources.json as skills/<name>/SKILL.md. Copied first, so they keep their names.
const own = fs
  .readdirSync(path.join(root, "skills"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(root, "skills", entry.name, "SKILL.md")));
for (const entry of own) copyDir(path.join(root, "skills", entry.name), path.join(out, entry.name));
console.log(`G-Creation … ${own.length} skill${own.length === 1 ? "" : "s"}`);

for (const source of sources) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "gc-skills-"));
  try {
    process.stdout.write(`${source.repo} … `);
    git(work, "init", "-q");
    git(work, "remote", "add", "origin", `https://github.com/${source.repo}.git`);
    const wanted = source.files
      ? source.files.map((file) => `/${file}`)
      : source.paths.map((p) => `/${p.replace(/\/\*$/, "")}/`);
    git(work, "sparse-checkout", "set", "--no-cone", ...wanted, "/LICENSE*", "/LICENCE*", "/COPYING*");
    git(work, "fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", source.commit);
    git(work, "checkout", "-q", "FETCH_HEAD");

    const repoLicenses = fs.readdirSync(work).filter((name) => LICENSE.test(name));
    const owner = source.repo.split("/")[0].toLowerCase();
    let count = 0;
    for (const pattern of source.paths) {
      for (const dir of expand(work, pattern)) {
        if (!fs.existsSync(path.join(dir, "SKILL.md"))) continue;
        let name = source.name || path.basename(dir);
        if (fs.existsSync(path.join(out, name))) name = `${owner}-${name}`;
        const target = path.join(out, name);
        if (source.files) {
          fs.mkdirSync(target, { recursive: true });
          for (const file of source.files) fs.copyFileSync(path.join(work, file), path.join(target, path.basename(file)));
        } else {
          copyDir(dir, target);
        }
        // Every bundled skill carries its license: the skill's own, else the repository's.
        if (!fs.readdirSync(target).some((file) => LICENSE.test(file))) {
          for (const file of repoLicenses) fs.copyFileSync(path.join(work, file), path.join(target, file));
        }
        const rel = path.relative(work, dir).split(path.sep).join("/") || ".";
        notices.push(`| ${name} | [${source.repo}](https://github.com/${source.repo}/tree/${source.commit}/${rel === "." ? "" : rel}) | ${source.license} |`);
        count++;
      }
    }
    if (!count) throw new Error(`no skills found for ${source.paths.join(", ")}`);
    console.log(`${count} skill${count === 1 ? "" : "s"}`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

fs.writeFileSync(
  path.join(out, "THIRD_PARTY_NOTICES.md"),
  [
    "# Bundled skills",
    "",
    "These skills ship with G-Creation unchanged. Each folder keeps its license file; the authors keep their copyright.",
    "",
    "| Skill folder | Source | License |",
    "| --- | --- | --- |",
    ...notices,
    "",
  ].join("\n"),
  "utf8",
);
console.log(`\n${own.length + notices.length} skills in ${path.relative(root, out)}`);
