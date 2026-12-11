import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown, ChevronRight, ExternalLink, File, FileWarning, Folder, FolderOpen, GitBranch, RefreshCw, Save, SquareTerminal, X,
} from "lucide-react";
import { useStore } from "@/state/store";
import type { FileNode, GitStatus } from "@/types";
import { CodeBlock } from "@/lib/markdown";

function iconFor(name: string) {
  const ext = name.split(".").pop()?.toLowerCase();
  const color =
    ext === "ts" || ext === "tsx" ? "var(--info)" :
    ext === "js" || ext === "jsx" ? "var(--warn)" :
    ext === "css" || ext === "scss" ? "var(--accent-2)" :
    ext === "json" ? "var(--warn)" :
    ext === "md" ? "var(--text-muted)" : "var(--text-faint)";
  return <File size={12} style={{ color }} />;
}

function TreeNode({ node, depth }: { node: FileNode; depth: number }) {
  const { openPath, active } = useStore();
  const [open, setOpen] = useState(depth < 1);
  const [children, setChildren] = useState<FileNode[] | null>(node.children ?? null);

  const toggle = async () => {
    if (node.type === "file") {
      void openPath(node.path);
      return;
    }
    if (!open && !children && active) {
      const list = await window.gcreation!.fs.list(active.projectPath, node.path);
      setChildren(list);
    }
    setOpen(!open);
  };

  return (
    <div className="tree-node">
      <button
        className="tree-row"
        style={{ paddingLeft: 8 + depth * 12 }}
        onClick={() => void toggle()}
        onContextMenu={(event) => {
          event.preventDefault();
          if (!active) return;
          void window.gcreation?.menu.file({ root: active.projectPath, rel: node.path, isDir: node.type === "dir" });
        }}
        type="button"
      >
        {node.type === "dir" ? (
          <>
            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {open ? <FolderOpen size={12} className="folder-icon" /> : <Folder size={12} className="folder-icon" />}
          </>
        ) : (
          <span className="file-indent">{iconFor(node.name)}</span>
        )}
        <span className={`tree-name ${node.type === "dir" ? "dir" : ""}`}>{node.name}</span>
      </button>
      {node.type === "dir" && open && children && (
        <div>
          {children.map((child) => <TreeNode key={child.path} node={child} depth={depth + 1} />)}
          {children.length === 0 && <div className="tree-empty" style={{ paddingLeft: 28 + depth * 12 }}>empty</div>}
        </div>
      )}
    </div>
  );
}

function FilesPane() {
  const { active, openFile, saveFile, closeFile, toast } = useStore();
  const [tree, setTree] = useState<FileNode[]>([]);
  const [loading, setLoading] = useState(false);
  const bridge = window.gcreation!;

  const openInEditor = async (line = 1) => {
    if (!active || !openFile) return;
    if (!(await bridge.system.openInEditor({ root: active.projectPath, rel: openFile.path, line }))) {
      toast("Could not open VS Code", "Is it installed? It opens files through vscode:// links.", "error");
    }
  };
  const openTerminal = async () => {
    if (active && !(await bridge.system.openTerminal(active.projectPath))) toast("Could not open a terminal", undefined, "error");
  };

  const refresh = async () => {
    if (!active) return;
    setLoading(true);
    try {
      setTree(await bridge.fs.tree(active.projectPath));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id, active?.projectPath]);

  return (
    <div className="files-pane">
      {openFile ? (
        <div className="file-view">
          <div
            className="file-view-head"
            onContextMenu={(event) => {
              event.preventDefault();
              if (!active) return;
              void window.gcreation?.menu.file({ root: active.projectPath, rel: openFile.path });
            }}
          >
            <span className="mono file-path">{openFile.path}</span>
            <div className="file-actions">
              {openFile.dirty && <span className="dirty-dot" title="Unsaved changes" />}
              <button className="icon-btn tiny" onClick={() => void openInEditor()} aria-label="Open in VS Code" title="Open in VS Code" type="button"><ExternalLink size={13} /></button>
              <button className="icon-btn tiny" onClick={() => void saveFile()} aria-label="Save file" type="button"><Save size={13} /></button>
              <button className="icon-btn tiny" onClick={closeFile} aria-label="Close file" type="button"><X size={13} /></button>
            </div>
          </div>
          <div className="file-view-body">
            <div className="code-lines">
              {openFile.content.split("\n").map((line, index) => (
                <div key={index} className="code-line">
                  <button className="line-no" onClick={() => void openInEditor(index + 1)} title="Open in VS Code at this line" tabIndex={-1} type="button">
                    {index + 1}
                  </button>
                  <span className="line-text">{line || " "}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="panel-head">
            <span>Explorer</span>
            <span className="panel-head-actions">
              <button className="icon-btn tiny" onClick={() => void openTerminal()} aria-label="Open a terminal in the project" title="Open a terminal in the project" type="button">
                <SquareTerminal size={12} />
              </button>
              <button className={`icon-btn tiny ${loading ? "spin" : ""}`} onClick={() => void refresh()} aria-label="Refresh files" type="button">
                <RefreshCw size={12} />
              </button>
            </span>
          </div>
          <div className="tree">
            {tree.map((node) => <TreeNode key={node.path} node={node} depth={0} />)}
            {!tree.length && !loading && <div className="tree-empty">No files here.</div>}
          </div>
        </>
      )}
    </div>
  );
}

function ReviewPane() {
  const { active, openPath, settings } = useStore();
  const [git, setGit] = useState<GitStatus | null>(null);
  const [diff, setDiff] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const bridge = window.gcreation!;

  useEffect(() => {
    if (!active) return;
    void bridge.git.status(active.projectPath).then(setGit);
    void bridge.git.diff(active.projectPath).then(setDiff);
  }, [active?.id, active?.projectPath, bridge, settings.showRightPanel]);

  const lines = useMemo(() => diff.split(/\r?\n/), [diff]);

  if (!git) return <div className="panel-empty">Loading changes…</div>;
  if (!git.repo) return <div className="panel-empty">This folder is not a git repository.</div>;

  return (
    <div className="review-pane">
      <div className="panel-head">
        <span><GitBranch size={12} /> {git.branch}</span>
        <span className="muted">{git.changes.length} changed</span>
      </div>

      {git.changes.length === 0 ? (
        <div className="panel-empty compact">Working tree clean. Changes made by the agent will appear here.</div>
      ) : (
        <div className="change-list">
          {git.changes.map((change) => (
            <button
              key={change.path}
              className={`change-row ${selected === change.path ? "selected" : ""}`}
              onClick={() => { setSelected(change.path); void openPath(change.path); }}
              type="button"
            >
              <span className={`change-status ${change.status.includes("D") ? "del" : change.status.includes("A") ? "add" : "mod"}`}>
                {change.status || "M"}
              </span>
              <span className="mono change-path">{change.path}</span>
            </button>
          ))}
        </div>
      )}

      {diff && (
        <div className="review-diff">
          <div className="diff-head">
            <span>Unified diff</span>
            <span className="muted">{git.diffStat}</span>
          </div>
          <div className="diff">
            {lines.map((line, index) => {
              const type = line.startsWith("+") && !line.startsWith("+++") ? "add" : line.startsWith("-") && !line.startsWith("---") ? "remove" : line.startsWith("@@") ? "hunk" : "same";
              return (
                <div key={index} className={`diff-line ${type}`}>
                  <span className="diff-sign">{type === "same" ? " " : line[0]}</span>
                  <span className="diff-text">{line.slice(type === "same" ? 0 : 1) || " "}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!diff && git.changes.length > 0 && (
        <div className="panel-empty compact"><FileWarning size={14} /> No textual diff available.</div>
      )}
    </div>
  );
}

export function RightPanel() {
  const { rightTab, setRightTab, showRight, toggleRight } = useStore();
  if (!showRight) return null;

  return (
    <aside className="right-panel">
      <div className="right-tabs">
        <button className={rightTab === "files" ? "active" : ""} onClick={() => setRightTab("files")} type="button">Files</button>
        <button className={rightTab === "review" ? "active" : ""} onClick={() => setRightTab("review")} type="button">Review</button>
        <button className="icon-btn tiny close" onClick={toggleRight} aria-label="Close panel" type="button"><X size={13} /></button>
      </div>
      <div className="right-body">{rightTab === "files" ? <FilesPane /> : <ReviewPane />}</div>
    </aside>
  );
}

export function DiffPreview({ before, after, path }: { before: string; after: string; path: string }) {
  return <CodeBlock code={`${path}\n---\n${before}\n+++\n${after}`} language="diff" />;
}
