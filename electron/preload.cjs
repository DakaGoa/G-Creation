const { contextBridge, ipcRenderer, webUtils } = require("electron");

const api = {
  info: () => ipcRenderer.invoke("app:info"),

  window: {
    minimize: () => ipcRenderer.invoke("window:minimize"),
    toggleMaximize: () => ipcRenderer.invoke("window:toggleMaximize"),
    close: () => ipcRenderer.invoke("window:close"),
    state: () => ipcRenderer.invoke("window:state"),
    onState: (handler) => {
      const listener = (_e, state) => handler(state);
      ipcRenderer.on("window:state", listener);
      return () => ipcRenderer.removeListener("window:state", listener);
    },
    onQuickAsk: (handler) => {
      const listener = () => handler();
      ipcRenderer.on("app:quickAsk", listener);
      return () => ipcRenderer.removeListener("app:quickAsk", listener);
    },
  },

  settings: {
    get: () => ipcRenderer.invoke("settings:get"),
    set: (patch) => ipcRenderer.invoke("settings:set", patch),
    setProvider: (provider) => ipcRenderer.invoke("settings:setProvider", provider),
    clearKey: () => ipcRenderer.invoke("settings:clearKey"),
    removeCustomProvider: (id) => ipcRenderer.invoke("settings:removeCustomProvider", id),
    testProvider: (provider) => ipcRenderer.invoke("settings:testProvider", provider),
    addTrustedFolder: () => ipcRenderer.invoke("settings:addTrustedFolder"),
    removeTrustedFolder: (dir) => ipcRenderer.invoke("settings:removeTrustedFolder", dir),
  },

  projects: {
    list: () => ipcRenderer.invoke("projects:list"),
    pick: () => ipcRenderer.invoke("projects:pick"),
    add: (path) => ipcRenderer.invoke("projects:add", path),
    remove: (id) => ipcRenderer.invoke("projects:remove", id),
  },

  sessions: {
    list: () => ipcRenderer.invoke("sessions:list"),
    save: (session) => ipcRenderer.invoke("sessions:save", session),
    remove: (id) => ipcRenderer.invoke("sessions:delete", id),
    export: (session) => ipcRenderer.invoke("sessions:export", session),
    search: (query) => ipcRenderer.invoke("sessions:search", query),
    onSync: (handler) => {
      const listener = (_e, session) => handler(session);
      ipcRenderer.on("session:sync", listener);
      return () => ipcRenderer.removeListener("session:sync", listener);
    },
  },

  github: {
    state: () => ipcRenderer.invoke("github:state"),
    connect: (payload) => ipcRenderer.invoke("github:connect", payload || {}),
    disconnect: () => ipcRenderer.invoke("github:disconnect"),
    repos: (query) => ipcRenderer.invoke("github:repos", query),
    clone: (payload) => ipcRenderer.invoke("github:clone", payload),
    project: (root) => ipcRenderer.invoke("github:project", root),
    sync: (payload) => ipcRenderer.invoke("github:sync", payload),
  },

  skills: {
    list: (root) => ipcRenderer.invoke("skills:list", root),
    create: (payload) => ipcRenderer.invoke("skills:create", payload),
    toggle: (payload) => ipcRenderer.invoke("skills:toggle", payload),
    remove: (payload) => ipcRenderer.invoke("skills:remove", payload),
  },

  mods: {
    list: () => ipcRenderer.invoke("mods:list"),
    folder: () => ipcRenderer.invoke("mods:folder"),
    install: (source) => ipcRenderer.invoke("mods:install", source),
    onChange: (handler) => {
      const listener = (_e, files) => handler(files);
      ipcRenderer.on("mods:changed", listener);
      return () => ipcRenderer.removeListener("mods:changed", listener);
    },
  },

  remote: {
    state: () => ipcRenderer.invoke("remote:state"),
    set: (patch) => ipcRenderer.invoke("remote:set", patch),
    rotate: () => ipcRenderer.invoke("remote:rotate"),
    devices: () => ipcRenderer.invoke("remote:devices"),
    revoke: (id) => ipcRenderer.invoke("remote:revoke", id),
  },

  updates: {
    check: () => ipcRenderer.invoke("updates:check"),
    install: () => ipcRenderer.invoke("updates:install"),
    onStatus: (handler) => {
      const listener = (_e, status) => handler(status);
      ipcRenderer.on("updates:status", listener);
      return () => ipcRenderer.removeListener("updates:status", listener);
    },
  },

  fs: {
    tree: (root) => ipcRenderer.invoke("fs:tree", root),
    list: (root, rel) => ipcRenderer.invoke("fs:list", root, rel),
    read: (root, rel) => ipcRenderer.invoke("fs:read", root, rel),
    write: (root, rel, content) => ipcRenderer.invoke("fs:write", root, rel, content),
    search: (root, pattern) => ipcRenderer.invoke("fs:search", root, pattern),
  },

  git: {
    status: (root) => ipcRenderer.invoke("git:status", root),
    diff: (root, file) => ipcRenderer.invoke("git:diff", root, file),
  },

  provider: {
    models: (payload) => ipcRenderer.invoke("provider:models", payload),
  },

  menu: {
    file: (payload) => ipcRenderer.invoke("menu:file", payload),
  },

  freellm: {
    detect: () => ipcRenderer.invoke("freellm:detect"),
  },

  mcp: {
    list: () => ipcRenderer.invoke("mcp:list"),
    save: (server) => ipcRenderer.invoke("mcp:save", server),
    remove: (id) => ipcRenderer.invoke("mcp:remove", id),
    toggle: (id, enabled) => ipcRenderer.invoke("mcp:toggle", id, enabled),
    reconnect: (id) => ipcRenderer.invoke("mcp:reconnect", id),
    onUpdate: (handler) => {
      const listener = (_e, snapshot) => handler(snapshot);
      ipcRenderer.on("mcp:update", listener);
      return () => ipcRenderer.removeListener("mcp:update", listener);
    },
  },

  attachments: {
    pick: () => ipcRenderer.invoke("attachments:pick"),
    read: (path) => ipcRenderer.invoke("attachments:read", path),
    image: (path) => ipcRenderer.invoke("attachments:image", path),
    imageData: (dataUrl) => ipcRenderer.invoke("attachments:imageData", dataUrl),
    // A dropped File no longer carries its path in the page (Electron 32+); only the preload can ask for it.
    pathFor: (file) => webUtils.getPathForFile(file),
  },

  agent: {
    start: (payload) => ipcRenderer.invoke("agent:start", payload),
    stop: (sessionId) => ipcRenderer.invoke("agent:stop", sessionId),
    respond: (sessionId, id, decision) => ipcRenderer.invoke("agent:respond", { sessionId, id, decision }),
    checkpoints: (sessionId) => ipcRenderer.invoke("agent:checkpoints", sessionId),
    revert: (payload) => ipcRenderer.invoke("agent:revert", payload),
    onEvent: (handler) => {
      const listener = (_e, payload) => handler(payload);
      ipcRenderer.on("agent:event", listener);
      return () => ipcRenderer.removeListener("agent:event", listener);
    },
    onCheckpoints: (handler) => {
      const listener = (_e, payload) => handler(payload);
      ipcRenderer.on("agent:checkpoints", listener);
      return () => ipcRenderer.removeListener("agent:checkpoints", listener);
    },
  },

  system: {
    openExternal: (url) => ipcRenderer.invoke("shell:openExternal", url),
    reveal: (path) => ipcRenderer.invoke("shell:reveal", path),
    run: (root, command) => ipcRenderer.invoke("shell:run", root, command),
    openInEditor: (payload) => ipcRenderer.invoke("shell:openInEditor", payload),
    openTerminal: (dir) => ipcRenderer.invoke("shell:openTerminal", dir),
  },
};

contextBridge.exposeInMainWorld("gcreation", api);
