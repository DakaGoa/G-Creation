import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp, FilePlus2, FolderTree, Loader2, Paperclip, Settings2, Square, Terminal, X, Zap,
} from "lucide-react";
import { useStore, type ImageAttachment } from "@/state/store";

type Attachment = { name: string; path: string; size: number };

const IMAGE_FILE = /\.(png|jpe?g|gif|webp)$/i;

const readDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const COMMANDS = [
  { name: "/new", description: "Start a new session" },
  { name: "/export", description: "Export this session as JSON" },
  { name: "/settings", description: "Open settings" },
  { name: "/files", description: "Toggle the file panel" },
  { name: "/review", description: "Open the change review" },
];

export function Composer({ variant }: { variant: "home" | "session" }) {
  const {
    active, createSession, send, stop, running, queue, editQueued, settings, projects,
    searchFiles, fileMatches, setSettingsOpen, toggleRight, setRightTab,
    exportSession, addProject, toast, updateProvider, loadModels, context,
  } = useStore();
  const [value, setValue] = useState("");
  const [mode, setMode] = useState<"prompt" | "shell">("prompt");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const [menu, setMenu] = useState<"model" | null>(null);
  const [providerModels, setProviderModels] = useState<string[]>([]);
  const [mention, setMention] = useState<{ query: string; index: number } | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const sessionId = active?.id ?? null;
  const isRunning = sessionId ? !!running[sessionId] : false;
  const pending = sessionId ? queue[sessionId] || [] : [];
  // Live from this run, else as saved with the chat.
  const usage = (sessionId && context[sessionId]) || active?.context || null;
  const project = projects.find((p) => p.id === settings.lastProject) ?? projects[0] ?? null;

  const slashQuery = value.startsWith("/") && !value.includes(" ") ? value.slice(1).toLowerCase() : null;
  const slashMatches = useMemo(
    () => (slashQuery === null ? [] : COMMANDS.filter((c) => c.name.slice(1).startsWith(slashQuery))),
    [slashQuery],
  );

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = Math.min(220, el.scrollHeight) + "px";
  }, [value]);

  useEffect(() => {
    if (!mention) return;
    void searchFiles(mention.query);
  }, [mention?.query, searchFiles, mention]);

  useEffect(() => {
    const onFocus = () => inputRef.current?.focus();
    window.addEventListener("gcreation:focus-composer", onFocus);
    return () => window.removeEventListener("gcreation:focus-composer", onFocus);
  }, []);

  const reset = () => {
    setValue("");
    setAttachments([]);
    setImages([]);
    setMention(null);
  };

  const addAttachments = (files: Attachment[]) =>
    setAttachments((prev) => {
      const merged = [...prev];
      for (const file of files) if (!merged.some((p) => p.path === file.path)) merged.push(file);
      return merged.slice(0, 8);
    });

  /** Pictures go to the model as images (if it can see); other files as text. */
  const addImage = async (load: Promise<{ name: string; dataUrl: string; note?: string }>) => {
    try {
      const image = await load;
      if (!image.dataUrl) return toast(`Can't attach ${image.name}`, image.note, "error");
      setImages((prev) => [...prev, { name: image.name, dataUrl: image.dataUrl }].slice(0, 6));
    } catch (error: any) {
      toast("Can't attach that image", error?.message, "error");
    }
  };

  /** Dropped or pasted files. A pasted screenshot has no path, so it is read here. */
  const addFiles = async (files: File[]) => {
    const bridge = window.gcreation!;
    const others: Attachment[] = [];
    for (const file of files) {
      const full = bridge.attachments.pathFor(file);
      if (file.type.startsWith("image/") || IMAGE_FILE.test(file.name)) {
        await addImage(full ? bridge.attachments.image(full) : readDataUrl(file).then((url) => bridge.attachments.imageData(url)).then((image) => ({ ...image, name: file.name || image.name })));
      } else if (full) others.push({ name: file.name, path: full, size: file.size });
      else toast(`Can't attach ${file.name || "that"}`, "Only files saved on this PC can be attached.", "error");
    }
    if (others.length) addAttachments(others);
    inputRef.current?.focus();
  };

  // Files dropped anywhere on the window arrive here (the store turns dropped folders into projects).
  const addFilesRef = useRef(addFiles);
  addFilesRef.current = addFiles;
  useEffect(() => {
    const onDrop = (event: Event) => void addFilesRef.current((event as CustomEvent<File[]>).detail);
    window.addEventListener("gcreation:drop-files", onDrop);
    return () => window.removeEventListener("gcreation:drop-files", onDrop);
  }, []);

  const submit = async () => {
    const text = value.trim();
    if (!text && !attachments.length && !images.length) return;

    if (text.startsWith("/") && slashMatches.length && !text.includes(" ")) {
      const command = slashMatches[slashIndex] ?? slashMatches[0];
      if (command) {
        await runCommand(command.name);
        return;
      }
    }

    if (variant === "home") {
      const chosen = project ?? (await window.gcreation!.projects.pick());
      if (!chosen) {
        toast("Choose a project first", "Open a folder to start a session.", "error");
        return;
      }
      const created = createSession(chosen.id);
      if (!created) return;
      reset();
      await send(created.id, text, { mode, attachments, images });
      return;
    }

    if (!sessionId) return;
    reset();
    await send(sessionId, text, { mode, attachments, images });
  };

  const runCommand = async (name: string) => {
    reset();
    if (name === "/new") {
      if (project) createSession(project.id);
      return;
    }
    if (name === "/export" && sessionId) return void exportSession(sessionId);
    if (name === "/settings") return setSettingsOpen(true);
    if (name === "/files") return toggleRight();
    if (name === "/review") {
      setRightTab("review");
      toggleRightIfHidden();
    }
  };

  const toggleRightIfHidden = () => {
    if (!settings.showRightPanel) toggleRight();
  };

  const attach = async () => {
    const bridge = window.gcreation!;
    const picked = await bridge.attachments.pick();
    if (!picked.length) return;
    for (const file of picked.filter((item) => IMAGE_FILE.test(item.name))) await addImage(bridge.attachments.image(file.path));
    addAttachments(picked.filter((item) => !IMAGE_FILE.test(item.name)));
  };

  const insertMention = (path: string) => {
    setValue((prev) => prev.replace(/@([\w./-]*)$/, `@${path} `));
    setMention(null);
    inputRef.current?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && fileMatches.length) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setMention({ ...mention, index: (mention.index + 1) % Math.min(fileMatches.length, 8) });
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setMention({ ...mention, index: (mention.index - 1 + Math.min(fileMatches.length, 8)) % Math.min(fileMatches.length, 8) });
        return;
      }
      if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) {
        event.preventDefault();
        insertMention(fileMatches[mention.index] ?? fileMatches[0]);
        return;
      }
      if (event.key === "Escape") {
        setMention(null);
        return;
      }
    }
    if (slashMatches.length > 1) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setSlashIndex((i) => (i + 1) % slashMatches.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setSlashIndex((i) => (i - 1 + slashMatches.length) % slashMatches.length);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  };

  const onInput = (next: string) => {
    setValue(next);
    const at = /@([\w./-]*)$/.exec(next);
    setMention(at ? { query: at[1], index: 0 } : null);
    if (!next.startsWith("/")) setSlashIndex(0);
  };

  const modelLabel = settings.provider.model;

  const openModelMenu = async () => {
    setMenu("model");
    if (providerModels.length) return;
    try {
      const result = await loadModels({ baseUrl: settings.provider.baseUrl });
      if (result.ok) setProviderModels(result.models.filter((model) => model !== "auto").slice(0, 8));
    } catch {}
  };

  return (
    <div className={`composer ${variant === "home" ? "composer-home" : ""} ${mode === "shell" ? "shell-mode" : ""}`}>
      {pending.length > 0 && (
        <div className="queue-bar">
          <span className="queue-count">{pending.length} queued</span>
          {pending.map((item) => (
            <span key={item.id} className="queue-chip">
              {item.text.slice(0, 42) || "Attachment"}
              <button onClick={() => editQueued(sessionId!, item.id, true)} aria-label="Remove queued prompt" type="button">
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}

      {attachments.length + images.length > 0 && (
        <div className="attachment-bar">
          {images.map((image, index) => (
            <span key={`${image.name}-${index}`} className="attachment-chip">
              <img className="attachment-thumb" src={image.dataUrl} alt="" /> {image.name}
              <button onClick={() => setImages((prev) => prev.filter((_, at) => at !== index))} aria-label={`Remove ${image.name}`} type="button">
                <X size={11} />
              </button>
            </span>
          ))}
          {attachments.map((file) => (
            <span key={file.path} className="attachment-chip">
              <FilePlus2 size={12} /> {file.name}
              <button onClick={() => setAttachments((prev) => prev.filter((a) => a.path !== file.path))} aria-label="Remove attachment" type="button">
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="composer-input-wrap">
        {mode === "shell" && <span className="shell-prefix">$</span>}
        <textarea
          ref={inputRef}
          className="composer-input"
          value={value}
          onChange={(e) => onInput(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={(event) => {
            const pasted = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith("image/"));
            if (!pasted.length) return;
            event.preventDefault();
            void addFiles(pasted);
          }}
          placeholder={
            mode === "shell"
              ? "Run a command in this project…"
              : variant === "home"
                ? "Ask anything, or describe what to build…"
                : "Ask a follow-up, or describe the next change…"
          }
          rows={1}
          spellCheck={false}
        />

        {mention && fileMatches.length > 0 && (
          <div className="mention-menu">
            <div className="mention-head">Files</div>
            {fileMatches.slice(0, 8).map((file, index) => (
              <button
                key={file}
                className={index === mention.index ? "selected" : ""}
                onMouseDown={(e) => { e.preventDefault(); insertMention(file); }}
                type="button"
              >
                <span className="mono">{file}</span>
              </button>
            ))}
          </div>
        )}

        {slashQuery !== null && slashMatches.length > 0 && (
          <div className="slash-menu">
            {slashMatches.map((command, index) => (
              <button
                key={command.name}
                className={index === slashIndex ? "selected" : ""}
                onMouseDown={(e) => { e.preventDefault(); void runCommand(command.name); }}
                type="button"
              >
                <span className="slash-name">{command.name}</span>
                <span className="muted">{command.description}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="composer-tools">
        <div className="tools-left">
          <button className={`mode-pill ${mode === "shell" ? "on" : ""}`} onClick={() => setMode(mode === "shell" ? "prompt" : "shell")} type="button" title="Toggle shell mode">
            {mode === "shell" ? <Terminal size={13} /> : <Zap size={13} />}
            {mode === "shell" ? "Shell" : "Prompt"}
          </button>
          <button className="tool-btn" onClick={() => void attach()} type="button" title="Attach files">
            <Paperclip size={14} />
          </button>
          {active && (
            <button className="tool-btn" onClick={() => toggleRight()} type="button" title="Toggle files panel">
              <FolderTree size={14} />
            </button>
          )}
          <div className="model-picker">
            <button className="model-chip" onClick={() => (menu === "model" ? setMenu(null) : void openModelMenu())} type="button">
              <span className="model-dot" />
              {modelLabel}
            </button>
            {menu === "model" && (
              <div className="menu model-menu">
                <div className="menu-label">Model</div>
                {Array.from(new Set(["auto", settings.provider.model, ...providerModels, ...settings.recentModels]))
                  .filter(Boolean)
                  .slice(0, 9)
                  .map((model) => (
                    <button
                      key={model}
                      className={model === settings.provider.model ? "selected" : ""}
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        if (model !== settings.provider.model) void updateProvider({ model });
                      }}
                    >
                      <span className="mono">{model}</span>
                      {model === "auto" && <em className="menu-hint">router decides</em>}
                    </button>
                  ))}
                {(settings.customModels ?? []).length > 0 && (
                  <>
                    <span className="menu-sep" />
                    <div className="menu-label">Custom</div>
                    {(settings.customModels ?? []).slice(0, 6).map((entry) => (
                      <button
                        key={entry.id}
                        className={entry.model === settings.provider.model && entry.baseUrl === settings.provider.baseUrl ? "selected" : ""}
                        type="button"
                        onClick={() => {
                          setMenu(null);
                          if (entry.model !== settings.provider.model || entry.baseUrl !== settings.provider.baseUrl) {
                            void updateProvider({ model: entry.model, baseUrl: entry.baseUrl });
                          }
                        }}
                      >
                        <span className="mono">{entry.label}</span>
                        {entry.label !== entry.model && <em className="menu-hint">{entry.model.length > 20 ? `${entry.model.slice(0, 20)}…` : entry.model}</em>}
                      </button>
                    ))}
                  </>
                )}
                <span className="menu-sep" />
                <button onClick={() => { setMenu(null); setSettingsOpen(true, "models"); }} type="button">
                  <Settings2 size={13} /> Change model & provider
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="tools-right">
          <span className="hint">{isRunning ? "Agent is working…" : "Enter to send · Shift+Enter for a new line"}</span>
          {isRunning && sessionId ? (
            <button className="send-btn stop" onClick={() => void stop(sessionId)} type="button" title="Stop">
              <Square size={13} />
            </button>
          ) : (
            <button className="send-btn" onClick={() => void submit()} disabled={!value.trim() && !attachments.length && !images.length} type="button" title="Send">
              {isRunning ? <Loader2 size={15} className="spin" /> : <ArrowUp size={16} />}
            </button>
          )}
        </div>
      </div>

      {attachments.length === 0 && value.includes("@") && fileMatches.length === 0 && (
        <div className="composer-footnote">
          Tip: type <kbd>@</kbd> to reference a file, <kbd>/</kbd> for commands
        </div>
      )}

      {variant === "session" && usage && (
        <div className="composer-footnote" title="How much of the model's context window this conversation fills">
          Context {Math.round(usage.tokens / 1000)}k of {Math.round(usage.budget / 1000)}k tokens
          {` (${Math.min(100, Math.round((usage.tokens / usage.budget) * 100))}%)`}
          {usage.dropped > 0 && ` · ${usage.dropped} older messages left out to fit`}
        </div>
      )}

      {variant === "home" && !project && (
        <div className="composer-footnote">
          <button className="link-btn" onClick={() => void addProject()} type="button">Open a folder</button> to give the agent a workspace.
        </div>
      )}
    </div>
  );
}
