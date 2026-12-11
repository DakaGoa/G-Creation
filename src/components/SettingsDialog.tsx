import { useEffect, useState } from "react";
import {
  Cable, Check, Cpu, FolderPlus, GitBranch, Info, Keyboard, Palette, Plug, RefreshCw, Server, ShieldCheck, Smartphone, Sparkles, Trash2, Wand2, X, Zap,
} from "lucide-react";
import type { CustomModel, CustomProvider, Settings } from "@/types";
import { useStore } from "@/state/store";
import { ACCENTS, PROVIDER_PRESETS } from "@/lib/config";
import { McpSettings } from "@/components/McpSettings";
import { GitHubSettings } from "@/components/GitHubSettings";
import { RemoteSettings } from "@/components/RemoteSettings";
import { SkillsSettings } from "@/components/SkillsSettings";
import { ModsSettings } from "@/components/ModsSettings";

/** Themes designed around one accent pick it when chosen; the accent can still be changed below. */
const PAIRED_ACCENT: Partial<Record<Settings["theme"], Settings["accent"]>> = { cream: "orange", nebula: "violet", solar: "amber" };
/** Shown label, and the Electron accelerator main.js registers ("" = off). */
const QUICK_KEYS: [string, string][] = [["Off", ""], ["Ctrl+Alt+Space", "Control+Alt+Space"], ["Ctrl+Shift+Space", "Control+Shift+Space"]];

const SECTIONS = [
  { id: "general", label: "General", icon: ShieldCheck },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "mods", label: "Mods", icon: Wand2 },
  { id: "models", label: "Models", icon: Cpu },
  { id: "github", label: "GitHub", icon: GitBranch },
  { id: "remote", label: "Remote access", icon: Smartphone },
  { id: "mcp", label: "MCP servers", icon: Cable },
  { id: "skills", label: "Skills", icon: Sparkles },
  { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
  { id: "about", label: "About", icon: Info },
];

function Toggle({ checked, onChange, label, detail }: { checked: boolean; onChange: (value: boolean) => void; label: string; detail?: string }) {
  return (
    <label className="setting-row">
      <span className="setting-copy">
        <span className="setting-label">{label}</span>
        {detail && <span className="setting-detail">{detail}</span>}
      </span>
      <button
        className={`switch ${checked ? "on" : ""}`}
        onClick={() => onChange(!checked)}
        role="switch"
        aria-checked={checked}
        aria-label={label}
        type="button"
      >
        <span />
      </button>
    </label>
  );
}

export function SettingsDialog() {
  const {
    settings, settingsOpen, settingsSection, setSettingsOpen, setSettingsSection, updateSettings,
    updateProvider, clearKey, removeCustomProvider, testProvider, info, toast, detectFreellm, loadModels,
    updateStatus, checkUpdate, installUpdate, addTrustedFolder, removeTrustedFolder, projects,
  } = useStore();
  const updateText =
    !updateStatus ? "Not checked yet."
    : updateStatus.state === "checking" ? "Checking…"
    : updateStatus.state === "current" ? `You have the latest version${updateStatus.version ? ` (${updateStatus.version})` : ""}.`
    : updateStatus.state === "available" ? `Version ${updateStatus.version} is downloading…`
    : updateStatus.state === "ready" ? `Version ${updateStatus.version} is ready. Restart to install it.`
    : updateStatus.state === "error" ? `Could not check: ${updateStatus.message}`
    : "This build can't update itself. Download new versions from the releases page.";
  const [keyDraft, setKeyDraft] = useState("");
  const [baseUrl, setBaseUrl] = useState(settings.provider.baseUrl);
  const [model, setModel] = useState(settings.provider.model);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; models?: string[] } | null>(null);
  const [gateway, setGateway] = useState<{ available: boolean; port: number | null; baseUrl: string; version: string | null } | null>(null);
  const [gatewayChecking, setGatewayChecking] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [modelsMessage, setModelsMessage] = useState("");
  const [loadingModels, setLoadingModels] = useState(false);
  const [customLabel, setCustomLabel] = useState("");
  const [customId, setCustomId] = useState("");
  const [customUrl, setCustomUrl] = useState("");
  const [providerLabel, setProviderLabel] = useState("");
  const [providerUrl, setProviderUrl] = useState("");
  const [providerModel, setProviderModel] = useState("");
  const [providerKey, setProviderKey] = useState("");

  useEffect(() => {
    if (!settingsOpen) return;
    setBaseUrl(settings.provider.baseUrl);
    setModel(settings.provider.model);
    setKeyDraft("");
    setTestResult(null);
    setModels([]);
    setModelsMessage("");
    setCustomLabel("");
    setCustomId("");
    setCustomUrl("");
    setProviderLabel("");
    setProviderUrl("");
    setProviderModel("");
    setProviderKey("");
  }, [settingsOpen, settings.provider.baseUrl, settings.provider.model]);

  const detectGateway = async () => {
    setGatewayChecking(true);
    try {
      setGateway(await detectFreellm());
    } finally {
      setGatewayChecking(false);
    }
  };

  useEffect(() => {
    if (!settingsOpen || settingsSection !== "models") return;
    void detectGateway();
    // Detect once whenever the Models page is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsOpen, settingsSection]);

  if (!settingsOpen) return null;

  const saveProvider = async (extra?: { apiKey?: string }) => {
    await updateProvider({ baseUrl: baseUrl.trim(), model: model.trim(), apiKey: extra?.apiKey ?? (keyDraft || undefined) });
    setKeyDraft("");
    toast("Provider saved", `${model.trim()} · ${baseUrl.trim()}`, "success");
  };

  const customProviders = settings.customProviders ?? [];

  const chooseProvider = async (entry: CustomProvider) => {
    setBaseUrl(entry.baseUrl);
    setModel(entry.model);
    const pending = keyDraft.trim();
    // Keep a typed key under the provider it was typed for, then switch.
    if (pending) await updateProvider({ apiKey: pending });
    setKeyDraft("");
    await updateProvider({ id: entry.id, label: entry.label, baseUrl: entry.baseUrl, model: entry.model });
  };

  const addProvider = async () => {
    const url = providerUrl.trim().replace(/\/+$/, "");
    if (!url) return;
    let label = providerLabel.trim();
    if (!label) {
      try {
        label = new URL(url).hostname || "Custom provider";
      } catch {
        label = "Custom provider";
      }
    }
    const entry: CustomProvider = {
      id: `custom:${crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`,
      label,
      baseUrl: url,
      model: providerModel.trim() || "auto",
    };
    // Same endpoint twice would only confuse the grid; reuse the existing entry.
    const existing = customProviders.find((item) => item.baseUrl === url);
    const next = existing ? customProviders : [...customProviders, entry];
    if (!existing) await updateSettings({ customProviders: next });
    await chooseProvider(existing || entry);
    if (providerKey.trim()) await updateProvider({ apiKey: providerKey.trim() });
    setBaseUrl(entry.baseUrl);
    setModel(entry.model);
    setKeyDraft("");
    setProviderLabel("");
    setProviderUrl("");
    setProviderModel("");
    setProviderKey("");
    toast(existing ? "Provider selected" : "Provider added", `${entry.label} · ${entry.baseUrl}`, "success");
  };

  const dropProvider = async (id: string) => {
    await removeCustomProvider(id);
  };

  const useGateway = async () => {
    if (!gateway) return;
    setBaseUrl(gateway.baseUrl);
    setModel("auto");
    await updateProvider({ id: "freellmapi", label: "FreeLLMAPI", baseUrl: gateway.baseUrl, model: "auto" });
    toast("Using FreeLLMAPI", gateway.baseUrl, "success");
  };

  const customModels = settings.customModels ?? [];

  const addCustomModel = async () => {
    const modelId = customId.trim();
    if (!modelId) return;
    const entry: CustomModel = {
      id: crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2),
      label: customLabel.trim() || modelId,
      model: modelId,
      baseUrl: customUrl.trim() || baseUrl.trim() || settings.provider.baseUrl,
    };
    const next = [
      ...customModels.filter((item) => !(item.model === entry.model && item.baseUrl === entry.baseUrl)),
      entry,
    ];
    await updateSettings({ customModels: next });
    setCustomLabel("");
    setCustomId("");
    setCustomUrl("");
    toast("Custom model added", `${entry.label} · ${entry.baseUrl}`, "success");
  };

  const removeCustomModel = async (id: string) => {
    await updateSettings({ customModels: customModels.filter((item) => item.id !== id) });
    toast("Custom model removed", undefined, "info");
  };

  const useCustomModel = async (entry: CustomModel) => {
    setBaseUrl(entry.baseUrl);
    setModel(entry.model);
    await updateProvider({ baseUrl: entry.baseUrl, model: entry.model });
    toast("Model selected", `${entry.label} · ${entry.baseUrl}`, "success");
  };

  const fetchModels = async () => {
    setLoadingModels(true);
    setModelsMessage("");
    try {
      const result = await loadModels({ baseUrl, apiKey: keyDraft || undefined });
      setModels(result.models);
      setModelsMessage(result.message);
      if (!result.ok) toast("Could not load models", result.message, "error");
    } finally {
      setLoadingModels(false);
    }
  };

  const runTest = async () => {
    setTesting(true);
    try {
      const result = await testProvider({ baseUrl, apiKey: keyDraft || undefined });
      setTestResult(result);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setSettingsOpen(false); }}>
      <div className="settings-modal" role="dialog" aria-modal="true" aria-label="Settings">
        <aside className="settings-nav">
          <div className="settings-brand">
            <Sparkles size={15} />
            <span>Settings</span>
          </div>
          {SECTIONS.map((section) => {
            const Icon = section.icon;
            return (
              <button
                key={section.id}
                className={settingsSection === section.id ? "active" : ""}
                onClick={() => setSettingsSection(section.id)}
                type="button"
              >
                <Icon size={14} /> {section.label}
              </button>
            );
          })}
          <div className="settings-nav-foot">G-Creation {info?.version}</div>
        </aside>

        <div className="settings-content">
          <button className="icon-btn settings-close" onClick={() => setSettingsOpen(false)} aria-label="Close settings" type="button">
            <X size={15} />
          </button>

          {settingsSection === "general" && (
            <section className="settings-page">
              <h2>General</h2>
              <p className="page-sub">How the agent behaves in this workspace.</p>
              <div className="setting-group">
                <Toggle
                  label="Auto-accept tool actions"
                  detail="Skip approval prompts for file writes and shell commands."
                  checked={settings.autoAccept}
                  onChange={(value) => void updateSettings({ autoAccept: value })}
                />
                <Toggle
                  label="Show the file & review panel"
                  detail="Keep the right-hand workspace panel open."
                  checked={settings.showRightPanel}
                  onChange={(value) => void updateSettings({ showRightPanel: value })}
                />
                <Toggle
                  label="Keep running in the tray"
                  detail="Closing the window hides it in the system tray, so running turns and phone access keep going. Quit from the tray icon."
                  checked={settings.closeToTray !== false}
                  onChange={(value) => void updateSettings({ closeToTray: value })}
                />
                <div className="setting-row static">
                  <span className="setting-copy">
                    <span className="setting-label">Quick-ask shortcut</span>
                    <span className="setting-detail">
                      Brings G-Creation to the front with a new chat in your last project, from any app.
                      {settings.quickAskTaken && " Another app already uses this shortcut, so pick a different one."}
                    </span>
                  </span>
                  <div className="segmented">
                    {QUICK_KEYS.map(([label, key]) => (
                      <button key={label} className={(settings.quickAskKey ?? "") === key ? "active" : ""} onClick={() => void updateSettings({ quickAskKey: key })} type="button">
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="setting-group">
                <div className="setting-row static">
                  <span className="setting-copy">
                    <span className="setting-label">Check after each turn</span>
                    <span className="setting-detail">
                      A command per project, such as <code>npm test</code>. It runs when the agent finishes a turn that changed
                      something. If it fails, the agent gets the error and one chance to fix it. Leave empty for no check.
                    </span>
                  </span>
                </div>
                {projects.map((project) => (
                  <div className="setting-row static" key={project.id}>
                    <span className="setting-copy">
                      <span className="setting-detail" title={project.path}>{project.name}</span>
                    </span>
                    <input
                      className="check-input mono"
                      defaultValue={settings.checkCommands?.[project.path] ?? ""}
                      placeholder="npm test"
                      aria-label={`Check command for ${project.name}`}
                      spellCheck={false}
                      onBlur={(event) => {
                        const value = event.target.value.trim();
                        if (value === (settings.checkCommands?.[project.path] ?? "")) return;
                        void updateSettings({ checkCommands: { ...settings.checkCommands, [project.path]: value } });
                      }}
                    />
                  </div>
                ))}
                {!projects.length && (
                  <div className="setting-row static">
                    <span className="setting-detail">Open a project to set its check.</span>
                  </div>
                )}
              </div>
              <div className="setting-group">
                <div className="setting-row static">
                  <span className="setting-copy">
                    <span className="setting-label">Trusted folders</span>
                    <span className="setting-detail">
                      The agent always works in the open project. It may also read and edit files in these folders, in every
                      project. Changes there still ask for approval unless auto-accept is on.
                    </span>
                  </span>
                  <button className="btn ghost sm" onClick={() => void addTrustedFolder()} type="button">
                    <FolderPlus size={13} /> Add folder
                  </button>
                </div>
                {(settings.trustedFolders ?? []).map((dir) => (
                  <div className="setting-row static" key={dir}>
                    <span className="setting-copy">
                      <span className="setting-detail mono">{dir}</span>
                    </span>
                    <button className="icon-btn tiny" onClick={() => void removeTrustedFolder(dir)} aria-label={`Stop trusting ${dir}`} title="Stop trusting" type="button">
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
              <div className="setting-group">
                <div className="setting-row static">
                  <span className="setting-copy">
                    <span className="setting-label">Allowed sites</span>
                    <span className="setting-detail">
                      The agent asks before it fetches a web page. Pages from these sites it fetches without asking. Add one with
                      "Allow this site" on an approval card.
                    </span>
                  </span>
                </div>
                {(settings.allowedSites ?? []).map((host) => (
                  <div className="setting-row static" key={host}>
                    <span className="setting-copy">
                      <span className="setting-detail mono">{host}</span>
                    </span>
                    <button
                      className="icon-btn tiny"
                      onClick={() => void updateSettings({ allowedSites: (settings.allowedSites ?? []).filter((entry) => entry !== host) })}
                      aria-label={`Ask again before fetching from ${host}`}
                      title="Ask again"
                      type="button"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
              <div className="setting-group">
                <div className="setting-row static">
                  <span className="setting-copy">
                    <span className="setting-label">Data location</span>
                    <span className="setting-detail mono">{info?.dataPath}</span>
                  </span>
                </div>
                <div className="setting-row static">
                  <span className="setting-copy">
                    <span className="setting-label">Workspace</span>
                    <span className="setting-detail">Sessions, projects and settings stay on this machine.</span>
                  </span>
                </div>
              </div>
            </section>
          )}

          {settingsSection === "appearance" && (
            <section className="settings-page">
              <h2>Appearance</h2>
              <p className="page-sub">Make the workspace feel like yours.</p>

              <div className="field">
                <span className="field-label">Theme</span>
                <div className="segmented">
                  {(["system", "light", "paper", "cream", "dark", "nebula", "solar"] as const).map((theme) => (
                    <button
                      key={theme}
                      className={settings.theme === theme ? "active" : ""}
                      onClick={() => {
                        const accent = PAIRED_ACCENT[theme];
                        void updateSettings(accent ? { theme, accent } : { theme });
                      }}
                      type="button"
                    >
                      {theme}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <span className="field-label">Accent</span>
                <div className="accent-grid">
                  {(Object.keys(ACCENTS) as Array<keyof typeof ACCENTS>).map((accent) => (
                    <button
                      key={accent}
                      className={`accent-swatch ${settings.accent === accent ? "active" : ""}`}
                      onClick={() => void updateSettings({ accent })}
                      type="button"
                    >
                      <span style={{ background: ACCENTS[accent].value }} />
                      {ACCENTS[accent].name}
                      {settings.accent === accent && <Check size={12} />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <span className="field-label">Interface scale <em>{settings.fontSize}px</em></span>
                <input
                  type="range"
                  min={12}
                  max={17}
                  step={1}
                  value={settings.fontSize}
                  onChange={(e) => void updateSettings({ fontSize: Number(e.target.value) })}
                />
              </div>

              <div className="field">
                <span className="field-label">Density</span>
                <div className="segmented">
                  {(["comfortable", "compact"] as const).map((density) => (
                    <button key={density} className={settings.density === density ? "active" : ""} onClick={() => void updateSettings({ density })} type="button">
                      {density}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          )}

          {settingsSection === "models" && (
            <section className="settings-page">
              <h2>Models</h2>
              <p className="page-sub">G-Creation talks to any OpenAI-compatible chat completions endpoint, plus Google's Gemini Interactions API.</p>

              <div className={`gateway-banner ${gateway?.available ? "ok" : ""}`}>
                <Zap size={15} />
                <div className="gateway-copy">
                  {gateway?.available ? (
                    <>
                      <strong>FreeLLMAPI detected</strong>
                      <span className="mono">
                        localhost:{gateway.port} · {gateway.baseUrl}
                        {gateway.version ? ` · v${gateway.version}` : ""}
                      </span>
                    </>
                  ) : (
                    <>
                      <strong>FreeLLMAPI not detected</strong>
                      <span>Start the FreeLLMAPI app and it will be used as your model source.</span>
                    </>
                  )}
                </div>
                {gateway?.available && settings.provider.baseUrl !== gateway.baseUrl && (
                  <button className="btn ghost sm" onClick={() => void useGateway()} type="button">Use gateway</button>
                )}
                <button
                  className="icon-btn tiny"
                  onClick={() => void detectGateway()}
                  aria-label="Detect FreeLLMAPI"
                  title="Detect again"
                  type="button"
                >
                  <RefreshCw size={13} className={gatewayChecking ? "spin" : ""} />
                </button>
              </div>

              <div className="provider-grid">
                {PROVIDER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    className={`provider-card ${settings.provider.id === preset.id ? "active" : ""}`}
                    onClick={() => void chooseProvider(preset)}
                    type="button"
                  >
                    <span className="provider-card-top">
                      <Plug size={13} />
                      <strong>{preset.label}</strong>
                      {settings.providerKeyIds?.includes(preset.id) && (
                        <span className="key-chip" title="An API key is saved for this provider">
                          <ShieldCheck size={11} /> saved
                        </span>
                      )}
                      {settings.provider.id === preset.id && <Check size={13} />}
                    </span>
                    <span className="provider-note">{preset.note}</span>
                  </button>
                ))}
                {customProviders.map((preset) => (
                  <div key={preset.id} className={`provider-card custom ${settings.provider.id === preset.id ? "active" : ""}`}>
                    <button className="provider-card-body" onClick={() => void chooseProvider(preset)} type="button">
                      <span className="provider-card-top">
                        <Server size={13} />
                        <strong>{preset.label}</strong>
                        {settings.providerKeyIds?.includes(preset.id) && (
                          <span className="key-chip" title="An API key is saved for this provider">
                            <ShieldCheck size={11} /> saved
                          </span>
                        )}
                        {settings.provider.id === preset.id && <Check size={13} />}
                      </span>
                      <span className="provider-note mono">{preset.baseUrl}</span>
                    </button>
                    <button
                      className="icon-btn tiny provider-card-remove"
                      onClick={() => void dropProvider(preset.id)}
                      title={`Remove ${preset.label}`}
                      aria-label={`Remove ${preset.label}`}
                      type="button"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="provider-add">
                <div className="custom-models-head">
                  <span className="custom-models-title">Add a provider</span>
                  <span className="field-hint">
                    Any OpenAI-compatible endpoint. It joins the grid above with its own key and stays until you remove it.
                  </span>
                </div>
                <div className="custom-model-form">
                  <input
                    value={providerLabel}
                    onChange={(e) => setProviderLabel(e.target.value)}
                    placeholder="Name, e.g. My gateway"
                    spellCheck={false}
                  />
                  <input
                    value={providerModel}
                    onChange={(e) => setProviderModel(e.target.value)}
                    placeholder="Default model (optional)"
                    spellCheck={false}
                  />
                  <input
                    className="wide"
                    value={providerUrl}
                    onChange={(e) => setProviderUrl(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") void addProvider(); }}
                    placeholder="Base URL, e.g. https://api.example.com/v1"
                    spellCheck={false}
                  />
                  <input
                    className="wide"
                    type="password"
                    value={providerKey}
                    onChange={(e) => setProviderKey(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") void addProvider(); }}
                    placeholder="API key for this provider (optional)"
                    spellCheck={false}
                  />
                  <div className="custom-model-actions">
                    <button className="btn ghost sm" onClick={() => void addProvider()} disabled={!providerUrl.trim()} type="button">
                      Add provider
                    </button>
                  </div>
                </div>
              </div>

              <div className="custom-models">
                <div className="custom-models-head">
                  <span className="custom-models-title">Custom models</span>
                  <span className="field-hint">
                    Pin any model id — including ones the provider's /models list leaves out — and pick it from the composer.
                  </span>
                </div>
                {customModels.length > 0 && (
                  <ul className="custom-model-list">
                    {customModels.map((entry) => (
                      <li key={entry.id} className={entry.model === settings.provider.model && entry.baseUrl === settings.provider.baseUrl ? "active" : ""}>
                        <button className="custom-model-main" onClick={() => void useCustomModel(entry)} type="button" title="Use this model">
                          <span className="custom-model-label">
                            <strong>{entry.label}</strong>
                            <span className="mono">{entry.model}</span>
                          </span>
                          <span className="custom-model-url mono">{entry.baseUrl}</span>
                        </button>
                        <button className="icon-btn tiny" onClick={() => void removeCustomModel(entry.id)} aria-label={`Remove ${entry.label}`} type="button">
                          <Trash2 size={13} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="custom-model-form">
                  <input
                    value={customLabel}
                    onChange={(e) => setCustomLabel(e.target.value)}
                    placeholder="Display name (optional)"
                    spellCheck={false}
                  />
                  <input
                    value={customId}
                    onChange={(e) => setCustomId(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") void addCustomModel(); }}
                    placeholder="Model id, e.g. gemini-3-flash-preview"
                    spellCheck={false}
                  />
                  <input
                    className="wide"
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") void addCustomModel(); }}
                    placeholder={`Base URL (optional — defaults to ${settings.provider.baseUrl})`}
                    spellCheck={false}
                  />
                  <div className="custom-model-actions">
                    <button className="btn ghost sm" onClick={() => void addCustomModel()} disabled={!customId.trim()} type="button">
                      Add model
                    </button>
                  </div>
                </div>
              </div>

              <div className="settings-form">
                <label className="field">
                  <span className="field-label">Base URL</span>
                  <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} spellCheck={false} placeholder="https://api.openai.com/v1" />
                </label>
                <label className="field">
                  <span className="field-label">Model</span>
                  <div className="model-row">
                    <input value={model} onChange={(e) => setModel(e.target.value)} spellCheck={false} placeholder="auto" list="known-models" />
                    <button className="btn ghost sm" onClick={() => void fetchModels()} disabled={loadingModels} type="button">
                      {loadingModels ? "Loading…" : "Load models"}
                    </button>
                  </div>
                  <datalist id="known-models">
                    {[...customModels.map((entry) => entry.model), ...(models.length ? models : testResult?.models ?? [])]
                      .filter((m, index, all) => m && all.indexOf(m) === index)
                      .slice(0, 200)
                      .map((m) => <option key={m} value={m} />)}
                  </datalist>
                  {models.length > 0 && (
                    <select className="model-select" value={models.includes(model) ? model : ""} onChange={(e) => e.target.value && setModel(e.target.value)}>
                      <option value="">Choose from {models.length} models…</option>
                      {models.slice(0, 400).map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  )}
                  <span className="field-hint">
                    {modelsMessage || "auto lets the FreeLLMAPI router pick a model with free quota."}
                  </span>
                </label>
                <label className="field">
                  <span className="field-label">
                    API key
                    {settings.providerHasKey && <em className="ok"><ShieldCheck size={11} /> stored securely</em>}
                  </span>
                  <input
                    type="password"
                    value={keyDraft}
                    onChange={(e) => setKeyDraft(e.target.value)}
                    placeholder={settings.providerHasKey ? "•••••••••••• (leave blank to keep)" : "sk-… or AQ.…"}
                    spellCheck={false}
                  />
                  <span className="field-hint">
                    Encrypted with your operating system keychain where available. Each provider's key is kept, so switching away and back fills this in again — no need to paste it twice.
                  </span>
                </label>

                <div className="form-actions">
                  <button className="btn primary" onClick={() => void saveProvider()} type="button">Save provider</button>
                  <button className="btn ghost" onClick={() => void runTest()} disabled={testing} type="button">
                    {testing ? "Testing…" : "Test connection"}
                  </button>
                  {settings.providerHasKey && (
                    <button className="btn danger-ghost" onClick={() => void clearKey()} type="button">Remove key</button>
                  )}
                </div>

                {testResult && (
                  <div className={`test-result ${testResult.ok ? "ok" : "error"}`}>
                    {testResult.message}
                  </div>
                )}
              </div>
            </section>
          )}

          {settingsSection === "github" && <GitHubSettings />}

          {settingsSection === "remote" && <RemoteSettings />}

          {settingsSection === "mcp" && <McpSettings />}
          {settingsSection === "skills" && <SkillsSettings />}
          {settingsSection === "mods" && <ModsSettings />}

          {settingsSection === "shortcuts" && (
            <section className="settings-page">
              <h2>Shortcuts</h2>
              <p className="page-sub">Keyboard-first, everywhere.</p>
              <div className="shortcut-list">
                {[
                  ["Command palette", "Ctrl K"],
                  ["New session", "Ctrl N"],
                  ["Focus composer", "Ctrl L"],
                  ["Toggle sidebar", "Ctrl B"],
                  ["Toggle file panel", "Ctrl J"],
                  ["Settings", "Ctrl ,"],
                  ["Send prompt", "Enter"],
                  ["New line", "Shift Enter"],
                  ["Stop the agent", "Esc Esc"],
                  ["Close tab", "Ctrl W"],
                ].map(([label, keys]) => (
                  <div className="shortcut-row" key={label}>
                    <span>{label}</span>
                    <kbd>{keys}</kbd>
                  </div>
                ))}
              </div>
            </section>
          )}

          {settingsSection === "about" && (
            <section className="settings-page">
              <h2>About</h2>
              <p className="page-sub">A modern desktop workspace for AI-assisted engineering.</p>
              <div className="about-card">
                <div className="about-mark">G</div>
                <div>
                  <strong>G-Creation {info?.version ?? "1.0.0"}</strong>
                  <p>Local-first · open source · no telemetry</p>
                </div>
              </div>
              <div className="setting-group">
                <div className="setting-row static">
                  <span className="setting-copy">
                    <span className="setting-label">Platform</span>
                    <span className="setting-detail">{info?.platform} · Electron</span>
                  </span>
                </div>
                <div className="setting-row static">
                  <span className="setting-copy">
                    <span className="setting-label">Updates</span>
                    <span className="setting-detail">{updateText}</span>
                  </span>
                  {updateStatus?.state === "ready" ? (
                    <button className="btn primary sm" onClick={() => void installUpdate()} type="button">Restart to update</button>
                  ) : (
                    <button className="btn ghost sm" disabled={updateStatus?.state === "checking"} onClick={() => void checkUpdate()} type="button">
                      Check for updates
                    </button>
                  )}
                </div>
                <div className="setting-row static">
                  <span className="setting-copy">
                    <span className="setting-label">Agent tools</span>
                    <span className="setting-detail">Read, write, edit, search, shell and task checklist — all scoped to the open project.</span>
                  </span>
                </div>
                <div className="setting-row static">
                  <span className="setting-copy">
                    <span className="setting-label">Interface study</span>
                    <span className="setting-detail">Feature set derived from a reverse-engineering review of OpenCode Desktop. This is an independent implementation.</span>
                  </span>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
