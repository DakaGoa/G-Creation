import { useCallback, useEffect, useState } from "react";
import {
  ArrowDownToLine, ArrowUpFromLine, Download, GitBranch, Loader2, Lock, RefreshCw, Search, ShieldCheck, Star,
} from "lucide-react";
import { useStore } from "@/state/store";
import type { GitHubProjectState, GitHubRepo, GitHubState } from "@/types";

function timeAgo(value: string) {
  const stamp = Date.parse(value);
  if (!stamp) return "";
  const hours = Math.round((Date.now() - stamp) / 3_600_000);
  if (hours < 1) return "just now";
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(stamp).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function GitHubSettings() {
  const { toast, settings, projects, active } = useStore();
  const bridge = window.gcreation!;
  const [state, setState] = useState<GitHubState | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<"cli" | "token" | "">("");
  const [repos, setRepos] = useState<GitHubRepo[]>([]);
  const [query, setQuery] = useState("");
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [reposMessage, setReposMessage] = useState("");
  const filtered = query.trim()
    ? repos.filter((repo) => `${repo.fullName} ${repo.description} ${repo.language}`.toLowerCase().includes(query.trim().toLowerCase()))
    : repos;
  const [cloning, setCloning] = useState<string>("");
  const [projectState, setProjectState] = useState<GitHubProjectState | null>(null);
  const [syncing, setSyncing] = useState("");
  const [syncOutput, setSyncOutput] = useState("");

  const root = active?.projectPath || projects.find((p) => p.id === settings.lastProject)?.path || projects[0]?.path || "";

  useEffect(() => {
    void bridge.github.state().then(setState).catch(() => setState(null));
  }, [bridge]);

  const loadRepos = useCallback(
    async (search: string) => {
      if (!state?.connected) return;
      setLoadingRepos(true);
      try {
        const result = await bridge.github.repos(search);
        setRepos(result.repos);
        setReposMessage(result.ok ? "" : result.message);
        if (!result.ok) toast("Could not load repositories", result.message, "error");
      } finally {
        setLoadingRepos(false);
      }
    },
    [bridge, state?.connected, toast],
  );

  useEffect(() => {
    if (!state?.connected) return;
    void loadRepos("");
    // Load the repository list once per connection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.connected]);

  useEffect(() => {
    if (!root) {
      setProjectState(null);
      return;
    }
    let cancelled = false;
    void bridge.github.project(root).then((next) => {
      if (!cancelled) setProjectState(next);
    });
    return () => {
      cancelled = true;
    };
  }, [bridge, root]);

  const connect = async (useCli: boolean) => {
    setBusy(useCli ? "cli" : "token");
    try {
      const result = await bridge.github.connect(useCli ? {} : { token });
      setState(result.state);
      if (result.ok) {
        setToken("");
        toast("GitHub connected", result.message, "success");
      } else {
        toast("GitHub connection failed", result.message, "error");
      }
    } finally {
      setBusy("");
    }
  };

  const disconnect = async () => {
    setState(await bridge.github.disconnect());
    setRepos([]);
    toast("GitHub disconnected", undefined, "info");
  };

  const clone = async (repo: GitHubRepo) => {
    setCloning(repo.fullName);
    try {
      const result = await bridge.github.clone({ fullName: repo.fullName });
      if (result.ok) {
        toast("Repository cloned", result.path, "success");
        setRepos((prev) => prev.filter((item) => item.id !== repo.id));
      } else if (!result.canceled) {
        toast("Clone failed", result.message, "error");
      }
    } finally {
      setCloning("");
    }
  };

  const runSync = async (action: "fetch" | "pull" | "push") => {
    if (!root) return;
    setSyncing(action);
    setSyncOutput("");
    try {
      const result = await bridge.github.sync({ root, action });
      setSyncOutput(result.output || (result.ok ? "Done" : "Command failed"));
      toast(result.ok ? `git ${action} finished` : `git ${action} failed`, result.ok ? undefined : result.output.slice(0, 160), result.ok ? "success" : "error");
      setProjectState(await bridge.github.project(root));
    } finally {
      setSyncing("");
    }
  };

  if (!state) return <section className="settings-page"><h2>GitHub</h2><p className="page-sub">Loading…</p></section>;

  return (
    <section className="settings-page">
      <h2>GitHub</h2>
      <p className="page-sub">Connect your account to clone repositories and sync the project you are working in.</p>

      {!state.connected ? (
        <>
          <div className="gh-connect-card">
            <div className="gh-connect-head">
              <span className="gh-mark">
                <GitBranch size={16} />
              </span>
              <div>
                <strong>Connect GitHub</strong>
                <span>The token stays encrypted on this machine and never reaches the renderer.</span>
              </div>
            </div>
            <button className="btn primary" onClick={() => void connect(true)} disabled={busy !== ""} type="button">
              {busy === "cli" ? <Loader2 size={13} className="spin" /> : <ShieldCheck size={13} />}
              {busy === "cli" ? "Connecting…" : "Use the GitHub CLI account"}
            </button>
            <div className="gh-divider"><span>or paste a personal access token</span></div>
            <label className="field">
              <span className="field-label">Personal access token</span>
              <input
                type="password"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder="ghp_… (needs the repo scope)"
                spellCheck={false}
              />
              <span className="field-hint">Create one at github.com → Settings → Developer settings → Tokens (classic), scope repo.</span>
            </label>
            <button className="btn" onClick={() => void connect(false)} disabled={!token.trim() || busy !== ""} type="button">
              {busy === "token" ? <Loader2 size={13} className="spin" /> : null}
              Connect with token
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="gh-account">
            {state.avatarUrl ? <img className="gh-avatar" src={state.avatarUrl} alt="" /> : <span className="gh-avatar placeholder">{(state.login || "G")[0].toUpperCase()}</span>}
            <div className="gh-account-copy">
              <strong>{state.name || state.login}</strong>
              <span className="mono">@{state.login}{state.source === "cli" ? " · via GitHub CLI" : ""}</span>
            </div>
            <button className="btn ghost sm" onClick={() => void disconnect()} type="button">Disconnect</button>
          </div>

          <div className="setting-group">
            <div className="gh-project">
              <div className="gh-project-head">
                <span className="setting-label">Current project</span>
                {projectState?.repo ? (
                  <span className="pill-soft">
                    <GitBranch size={11} /> {projectState.fullName || "repository"} · {projectState.branch || "branch"}
                  </span>
                ) : (
                  <span className="pill-soft muted">Not a GitHub repository</span>
                )}
              </div>
              {projectState?.repo ? (
                <>
                  <div className="gh-counts">
                    <span><ArrowUpFromLine size={11} /> {projectState.ahead ?? 0} ahead</span>
                    <span><ArrowDownToLine size={11} /> {projectState.behind ?? 0} behind</span>
                    <span>{projectState.changes ?? 0} changed</span>
                  </div>
                  <div className="gh-actions">
                    <button className="btn ghost sm" onClick={() => void runSync("fetch")} disabled={!!syncing} type="button">
                      {syncing === "fetch" ? <Loader2 size={12} className="spin" /> : <RefreshCw size={12} />} Fetch
                    </button>
                    <button className="btn ghost sm" onClick={() => void runSync("pull")} disabled={!!syncing} type="button">
                      {syncing === "pull" ? <Loader2 size={12} className="spin" /> : <ArrowDownToLine size={12} />} Pull
                    </button>
                    <button className="btn ghost sm" onClick={() => void runSync("push")} disabled={!!syncing} type="button">
                      {syncing === "push" ? <Loader2 size={12} className="spin" /> : <ArrowUpFromLine size={12} />} Push
                    </button>
                  </div>
                </>
              ) : (
                <p className="setting-detail">Open a project that has a GitHub remote, or clone one below.</p>
              )}
              {syncOutput && <pre className="gh-output">{syncOutput}</pre>}
            </div>
          </div>

          <div className="gh-repos-head">
            <span className="setting-label">Your repositories</span>
            <div className="gh-search">
              <Search size={13} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter repositories" spellCheck={false} />
              {loadingRepos && <Loader2 size={13} className="spin" />}
            </div>
          </div>

          <div className="gh-repos">
            {filtered.length === 0 && !loadingRepos && (
              <p className="setting-detail">{reposMessage || "No repositories matched."}</p>
            )}
            {filtered.map((repo) => (
              <div className="gh-repo" key={repo.id}>
                <div className="gh-repo-main">
                  <div className="gh-repo-title">
                    <strong>{repo.fullName}</strong>
                    {repo.private && <span className="gh-tag"><Lock size={9} /> private</span>}
                    {repo.archived && <span className="gh-tag">archived</span>}
                  </div>
                  <span className="gh-repo-note">
                    {repo.description || repo.language || "No description"}
                    {repo.description && repo.language ? ` · ${repo.language}` : ""} · {timeAgo(repo.updatedAt)}
                    {repo.stars > 0 ? ` · ${repo.stars} ★` : ""}
                  </span>
                </div>
                <button className="btn ghost sm" onClick={() => void clone(repo)} disabled={cloning === repo.fullName} type="button" title="Clone into a folder and add it as a project">
                  {cloning === repo.fullName ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                  Clone
                </button>
              </div>
            ))}
          </div>
          <p className="setting-detail gh-foot">
            <Star size={11} /> Cloning asks where to put the folder, adds it as a project and switches to it. Push uses the encrypted token when git has no credential helper.
          </p>
        </>
      )}
    </section>
  );
}
