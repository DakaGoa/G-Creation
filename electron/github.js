import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import * as tools from "./tools.js";

const API = "https://api.github.com";
const TIMEOUT = 20_000;

function headers(token) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "User-Agent": "G-Creation",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

function request(token, endpoint) {
  return fetch(`${API}${endpoint}`, { headers: headers(token), signal: AbortSignal.timeout(TIMEOUT) });
}

async function failure(res) {
  if (res.status === 401) return "GitHub rejected this token. Create a new one with repo scope.";
  if (res.status === 403) {
    const body = await res.text().catch(() => "");
    if (/rate limit/i.test(body)) return "GitHub rate limit reached. Try again in a minute.";
    return "This token is not allowed to do that. Check its repo scope.";
  }
  if (res.status === 404) return "GitHub could not find that repository.";
  return `GitHub returned HTTP ${res.status}.`;
}

/* --------------------------------- auth --------------------------------- */

/** The GitHub CLI keeps a token in the OS credential store; reuse it when present. */
export function cliToken() {
  return new Promise((resolve) => {
    execFile("gh", ["auth", "token"], { windowsHide: true, timeout: 12_000 }, (error, stdout) => {
      if (error) return resolve("");
      const token = String(stdout || "").trim();
      resolve(/^gh[opsu]_/.test(token) ? token : "");
    });
  });
}

export async function account(token) {
  const res = await request(token, "/user");
  if (!res.ok) throw new Error(await failure(res));
  const user = await res.json();
  return {
    login: String(user.login || ""),
    name: String(user.name || user.login || ""),
    avatarUrl: String(user.avatar_url || ""),
  };
}

/* -------------------------------- repos --------------------------------- */

function mapRepo(repo) {
  return {
    id: Number(repo.id) || 0,
    fullName: String(repo.full_name || ""),
    name: String(repo.name || ""),
    owner: String(repo.owner?.login || ""),
    private: !!repo.private,
    description: String(repo.description || ""),
    language: repo.language ? String(repo.language) : "",
    stars: Number(repo.stargazers_count) || 0,
    updatedAt: String(repo.updated_at || ""),
    defaultBranch: String(repo.default_branch || "main"),
    cloneUrl: String(repo.clone_url || ""),
    archived: !!repo.archived,
  };
}

export async function repositories(token, query = "") {
  const found = [];
  for (let page = 1; page <= 3; page++) {
    const res = await request(
      token,
      `/user/repos?per_page=100&sort=updated&page=${page}&affiliation=owner,collaborator,organization_member`,
    );
    if (!res.ok) throw new Error(await failure(res));
    const batch = await res.json();
    if (!Array.isArray(batch) || !batch.length) break;
    found.push(...batch.map(mapRepo));
    if (batch.length < 100) break;
  }
  const needle = query.trim().toLowerCase();
  if (!needle) return found;
  return found.filter(
    (repo) =>
      repo.fullName.toLowerCase().includes(needle) ||
      repo.description.toLowerCase().includes(needle) ||
      repo.language.toLowerCase().includes(needle),
  );
}

/* --------------------------------- git ---------------------------------- */

const { git } = tools;

export async function cloneRepo(token, fullName, destDir) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(fullName)) throw new Error("That repository name is not valid.");
  const resolved = path.resolve(destDir);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) throw new Error("Choose an existing folder to clone into.");
  const folder = fullName.split("/")[1];
  const target = path.join(resolved, folder);
  if (fs.existsSync(target) && fs.readdirSync(target).length) {
    throw new Error(`${target} already exists and is not empty.`);
  }
  // Pass the token to git through an authenticated URL, then strip it from the
  // remote so it is never written to .git/config.
  const authUrl = `https://x-access-token:${token}@github.com/${fullName}.git`;
  const result = await git(resolved, ["clone", "--quiet", authUrl, target], 600_000);
  if (!result.ok) throw new Error(result.output || "git clone failed.");
  await git(target, ["remote", "set-url", "origin", `https://github.com/${fullName}.git`]);
  return { path: target, name: folder };
}

export async function remoteInfo(root) {
  const res = await git(root, ["remote", "get-url", "origin"], 15_000);
  if (!res.ok) return { repo: false, url: "", fullName: "", branch: "" };
  const url = res.output.trim();
  const branch = (await git(root, ["rev-parse", "--abbrev-ref", "HEAD"], 15_000)).output.trim();
  const match = url.match(/github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/i);
  return { repo: true, url, fullName: match ? `${match[1]}/${match[2]}` : "", branch };
}

export async function sync(root, action, token, branch) {
  if (action === "push") {
    const plain = await git(root, ["push"], 240_000);
    if (plain.ok) return { ok: true, output: plain.output || "Pushed." };
    // Retry once with the token embedded, because the CLI credential helper is
    // not always configured for this machine.
    if (!token) return { ok: false, output: plain.output || "Push failed." };
    const info = await remoteInfo(root);
    if (!info.fullName) return { ok: false, output: plain.output };
    const url = `https://x-access-token:${token}@github.com/${info.fullName}.git`;
    const retry = await git(root, ["push", url, `HEAD:${branch || info.branch || "HEAD"}`], 240_000);
    return { ok: retry.ok, output: retry.output || (retry.ok ? "Pushed." : "Push failed.") };
  }
  if (action === "pull") {
    const res = await git(root, ["pull", "--ff-only"], 240_000);
    return { ok: res.ok, output: res.output || (res.ok ? "Already up to date." : "Pull failed.") };
  }
  if (action === "fetch") {
    const res = await git(root, ["fetch", "--prune"], 180_000);
    const counts = await git(root, ["rev-list", "--left-right", "--count", "HEAD...@{u}"], 20_000);
    return { ok: res.ok, output: [res.output, counts.ok ? `ahead/behind: ${counts.output.replace(/\s+/g, "/")}` : ""].filter(Boolean).join("\n") };
  }
  return { ok: false, output: `Unknown action: ${action}` };
}

/** Branch list and status for the GitHub panel. */
export async function projectState(root) {
  const info = await remoteInfo(root);
  if (!info.repo) return { ...info, branch: "", ahead: 0, behind: 0 };
  const counts = await git(root, ["rev-list", "--left-right", "--count", "HEAD...@{u}"], 20_000);
  let ahead = 0;
  let behind = 0;
  if (counts.ok) {
    const [a, b] = counts.output.split(/\s+/).map((n) => Number(n) || 0);
    ahead = a || 0;
    behind = b || 0;
  }
  const status = await tools.gitInfo(root);
  return { ...info, branch: info.branch || status.branch || "", ahead, behind, changes: status.changes?.length || 0 };
}
