(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const store = {
    get token() {
      try { return localStorage.getItem("gc.token") || ""; } catch { return ""; }
    },
    set token(value) {
      try { value ? localStorage.setItem("gc.token", value) : localStorage.removeItem("gc.token"); } catch {}
    },
  };

  let token = store.token;
  let boot = null;
  let current = null;
  let stream = null;
  let running = false;
  let stick = true;
  let streamErrors = 0;
  let renderTimer = 0;

  /* -------------------------------- helpers ------------------------------- */

  const esc = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  function toast(message, tone) {
    const node = $("toast");
    node.textContent = message;
    node.className = "toast" + (tone === "error" ? " error" : "");
    node.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => (node.hidden = true), 3600);
  }

  function relative(timestamp) {
    const diff = Date.now() - (timestamp || 0);
    const minutes = Math.round(diff / 60000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return minutes + "m ago";
    const hours = Math.round(minutes / 60);
    if (hours < 24) return hours + "h ago";
    const days = Math.round(hours / 24);
    if (days < 7) return days + "d ago";
    return new Date(timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
        ...(options.headers || {}),
      },
    });
    if (res.status === 401) {
      signedOut();
      throw new Error("Not paired");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Request failed (" + res.status + ")");
    return data;
  }

  function show(screen) {
    for (const id of ["pair", "home", "chat"]) $(id).hidden = id !== screen;
  }

  function signedOut() {
    token = "";
    store.token = "";
    current = null;
    boot = null;
    if (stream) { stream.close(); stream = null; }
    show("pair");
    $("code").value = "";
    $("code").focus();
  }

  /* -------------------------------- markdown ------------------------------ */

  function linkify(html) {
    return html.replace(/(https?:\/\/[^\s<)]+)/g, (url) => '<a href="' + url + '" target="_blank" rel="noreferrer noopener">' + url + "</a>");
  }

  function markdown(text) {
    let html = esc(text);
    html = html.replace(/```[a-zA-Z0-9]*\n?([\s\S]*?)```/g, (_m, code) => "<pre><code>" + code.replace(/\n$/, "") + "</code></pre>");
    html = html.replace(/`([^`\n]+)`/g, "<code>$1</code>");
    html = html.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/^### (.*)$/gm, "<h3>$1</h3>");
    html = html.replace(/^## (.*)$/gm, "<h2>$1</h2>");
    html = html.replace(/^# (.*)$/gm, "<h1>$1</h1>");
    html = linkify(html);
    html = html.split(/\n{2,}/).map((chunk) => {
      const trimmed = chunk.trim();
      if (!trimmed) return "";
      if (/^<(pre|ul|ol|h1|h2|h3)/.test(trimmed)) return trimmed;
      if (/^([-*] .+)$/m.test(trimmed) && trimmed.split("\n").every((line) => /^[-*] /.test(line.trim()))) {
        return "<ul>" + trimmed.split("\n").map((line) => "<li>" + line.replace(/^[-*]\s+/, "") + "</li>").join("") + "</ul>";
      }
      return "<p>" + trimmed.replace(/\n/g, "<br>") + "</p>";
    }).join("");
    return html;
  }

  /* --------------------------------- home --------------------------------- */

  function renderHome() {
    const list = $("session-list");
    if (!boot) return;
    const sessions = boot.sessions || [];
    if (!sessions.length) {
      list.innerHTML = '<div class="empty">No sessions yet.<br>Tap + to start one on your PC.</div>';
    } else {
      const groups = new Map();
      for (const session of sessions) {
        const day = new Date(session.updatedAt || 0).toDateString() === new Date().toDateString() ? "Today" : "Earlier";
        if (!groups.has(day)) groups.set(day, []);
        groups.get(day).push(session);
      }
      list.innerHTML = [...groups.entries()].map(([label, items]) =>
        '<div class="group-label">' + label + "</div>" +
        items.map((session) =>
          '<div class="row" data-id="' + esc(session.id) + '" role="button" tabindex="0">' +
            '<span class="dot' + (session.running ? " live" : "") + '"></span>' +
            '<div class="row-main">' +
              "<strong>" + esc(session.title || "Session") + "</strong>" +
              "<span>" + esc((session.projectPath || "").split(/[\\/]/).pop() || "project") + " · " + relative(session.updatedAt) + "</span>" +
            "</div>" +
          "</div>",
        ).join(""),
      ).join("");
    }
    const provider = boot.provider || {};
    $("home-sub").textContent = provider.ready ? (provider.model || provider.label || "Connected") : "No provider key on PC";
    $("home-foot").innerHTML =
      esc((provider.label || "model") + (provider.model ? " · " + provider.model : "")) +
      ' <span style="opacity:.6">· v' + esc(boot.version || "") + "</span>" +
      ' · <a href="#" id="sign-out" style="color:#8b7dff;text-decoration:none">unpair</a>';
    const out = $("sign-out");
    if (out) out.onclick = (event) => { event.preventDefault(); signedOut(); };
    for (const row of list.querySelectorAll(".row")) {
      row.onclick = () => openSession(row.dataset.id);
    }
  }

  async function loadBootstrap() {
    boot = await api("/api/bootstrap");
    renderHome();
  }

  /* --------------------------------- chat --------------------------------- */

  async function openSession(id) {
    show("chat");
    $("messages").innerHTML = '<div class="empty">Opening…</div>';
    try {
      const data = await api("/api/session/" + encodeURIComponent(id));
      current = data.session;
      running = !!data.running;
      stick = true;
      renderChat();
    } catch (error) {
      toast(error.message, "error");
      show("home");
    }
  }

  function renderChat() {
    if (!current) return;
    $("chat-title").textContent = current.title || "Session";
    const projectName = (current.projectPath || "").split(/[\\/]/).pop() || "";
    $("chat-sub").textContent = projectName;
    const badge = $("chat-state");
    if (running) {
      badge.hidden = false;
      badge.textContent = "working";
      badge.className = "pill working";
    } else {
      badge.hidden = false;
      badge.textContent = current.model || "auto";
      badge.className = "pill";
    }
    $("send-btn").hidden = running;
    $("stop-btn").hidden = !running;
    scheduleRender();
  }

  function toolLabel(tool) {
    const args = tool.args || {};
    return args.path || args.command || args.pattern || args.query || args.url || "";
  }

  function renderBlock(block) {
    if (block.kind === "reasoning") {
      return '<div class="reasoning">' + esc(block.text) + "</div>";
    }
    if (block.kind === "tools") {
      return block.tools.map((tool) => {
        const status = tool.status || "running";
        const out = tool.output || tool.result || (tool.meta && tool.meta.before && tool.meta.after ? "" : "") || "";
        const awaiting = status === "awaiting";
        return (
          '<div class="tool">' +
            '<div class="tool-top">' +
              '<span class="tool-name">' + esc(tool.name) + "</span>" +
              '<span class="tool-arg">' + esc(toolLabel(tool)) + "</span>" +
              '<span class="tool-status ' + esc(status) + '">' + esc(status) + "</span>" +
            "</div>" +
            (awaiting
              ? '<div class="approve" style="border:0;border-top:1px solid #232830;border-radius:0;background:rgba(240,180,95,.06)">' +
                  "<p>Allow this action on your PC?</p>" +
                  '<div class="approve-actions">' +
                    '<button class="allow" data-allow="' + esc(tool.id) + '">Allow</button>' +
                    '<button class="allow" data-always="' + esc(tool.id) + '">Always</button>' +
                    '<button class="deny" data-deny="' + esc(tool.id) + '">Deny</button>' +
                  "</div>" +
                "</div>"
              : out
                ? "<details class=\"tool\"><summary style=\"display:none\"></summary><pre class=\"tool-out\">" + esc(String(out).slice(0, 4000)) + "</pre></details>"
                : "") +
          "</div>"
        );
      }).join("");
    }
    return '<div class="body">' + markdown(block.text || "") + "</div>";
  }

  function renderMessages() {
    if (!current) return;
    const box = $("messages");
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
    const messages = current.messages || [];
    const html = messages.map((message) => {
      if (message.role === "user") {
        const text = (message.blocks || []).map((block) => block.text || "").join("\n");
        return '<div class="msg user"><div class="bubble">' + esc(text) + "</div></div>";
      }
      const blocks = message.blocks || [];
      const meta = [];
      if (message.route && (message.route.via || message.route.model)) {
        meta.push('<span>via ' + esc(message.route.via || message.route.model) + "</span>");
      }
      if (message.usage && message.usage.total_tokens) meta.push("<span>" + message.usage.total_tokens.toLocaleString() + " tokens</span>");
      if (message.durationMs) meta.push("<span>" + Math.max(1, Math.round(message.durationMs / 1000)) + "s</span>");
      if (message.error) meta.push('<span class="err">' + esc(message.error) + "</span>");
      const body = blocks.length
        ? blocks.map(renderBlock).join("")
        : running && message === messages[messages.length - 1]
          ? '<div class="typing"><i></i><i></i><i></i></div>'
          : "";
      return '<div class="msg assistant">' + body + (meta.length ? '<div class="meta">' + meta.join("") + "</div>" : "") + "</div>";
    }).join("");
    box.innerHTML = html || '<div class="empty">Ask the agent to build something.</div>';
    if (nearBottom || stick) box.scrollTop = box.scrollHeight;

    for (const button of box.querySelectorAll("[data-allow]")) button.onclick = () => respond(button.dataset.allow, "allow");
    for (const button of box.querySelectorAll("[data-always]")) button.onclick = () => respond(button.dataset.always, "always");
    for (const button of box.querySelectorAll("[data-deny]")) button.onclick = () => respond(button.dataset.deny, "deny");
  }

  function scheduleRender() {
    if (renderTimer) return;
    renderTimer = setTimeout(() => {
      renderTimer = 0;
      renderMessages();
    }, 70);
  }

  async function respond(id, decision) {
    try {
      await api("/api/respond", { method: "POST", body: JSON.stringify({ sessionId: current?.id, id, decision }) });
      toast(decision === "deny" ? "Denied" : "Allowed");
    } catch (error) {
      toast(error.message, "error");
    }
  }

  /* ------------------------------ live events ----------------------------- */

  function applyEvent(event) {
    if (!current) return;
    const messages = current.messages || [];
    let index = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") { index = i; break; }
    }
    if (index === -1) { scheduleRender(); return; }
    const message = messages[index];
    const blocks = [...(message.blocks || [])];

    if (event.type === "text") {
      const last = blocks[blocks.length - 1];
      if (last && last.kind === "text") blocks[blocks.length - 1] = { kind: "text", text: last.text + event.delta };
      else blocks.push({ kind: "text", text: event.delta });
    } else if (event.type === "reasoning") {
      const last = blocks[blocks.length - 1];
      if (last && last.kind === "reasoning") blocks[blocks.length - 1] = { kind: "reasoning", text: last.text + event.delta };
      else blocks.push({ kind: "reasoning", text: event.delta });
    } else if (event.type === "tool") {
      let toolBlock = blocks[blocks.length - 1];
      if (!toolBlock || toolBlock.kind !== "tools") {
        toolBlock = { kind: "tools", tools: [] };
        blocks.push(toolBlock);
      }
      const tools = [...toolBlock.tools];
      const at = tools.findIndex((tool) => tool.id === event.id);
      if (at >= 0) {
        const patch = {};
        if (event.phase === "start" || event.phase === "awaiting") {
          patch.status = event.phase === "awaiting" ? "awaiting" : "running";
          patch.args = event.args || tools[at].args || {};
        }
        if (event.phase === "output") patch.output = (tools[at].output || "") + (event.chunk || "");
        if (event.phase === "end") {
          patch.status = event.ok ? "ok" : "error";
          patch.result = event.result;
          patch.meta = event.meta;
        }
        tools[at] = { ...tools[at], ...patch };
      } else {
        tools.push({
          id: event.id,
          name: event.name,
          args: event.args || {},
          status: event.phase === "awaiting" ? "awaiting" : "running",
        });
      }
      blocks[blocks.length - 1] = { kind: "tools", tools };
    } else if (event.type === "usage") {
      message.usage = event.usage;
    } else if (event.type === "route") {
      message.route = event.route;
    } else if (event.type === "todos") {
      current.todos = event.todos;
    } else if (event.type === "error") {
      message.error = event.message;
    } else if (event.type === "done") {
      message.durationMs = Date.now() - (message.createdAt || Date.now());
    } else if (event.type === "finished") {
      running = false;
      renderChat();
      void loadBootstrap().then(renderHome);
      return;
    }

    message.blocks = blocks;
    current.messages = [...messages.slice(0, index), message, ...messages.slice(index + 1)];
    scheduleRender();
  }

  function onStream(payload) {
    streamErrors = 0;
    if (payload.kind === "event") {
      if (current && current.id === payload.sessionId) applyEvent(payload.event);
    } else if (payload.kind === "session") {
      if (current && payload.session && payload.session.id === current.id) {
        current = payload.session;
        scheduleRender();
      }
    } else if (payload.kind === "sessions") {
      void loadBootstrap().then(renderHome).catch(() => {});
    } else if (payload.kind === "running") {
      if (current && current.id === payload.sessionId) {
        running = !!payload.running;
        renderChat();
      }
    }
  }

  function connectStream() {
    if (stream) stream.close();
    stream = new EventSource("/api/events?t=" + encodeURIComponent(token));
    stream.onopen = () => { streamErrors = 0; };
    stream.onmessage = (event) => {
      try { onStream(JSON.parse(event.data)); } catch {}
    };
    stream.onerror = () => {
      streamErrors += 1;
      if (streamErrors === 3) {
        api("/api/bootstrap")
          .then(() => toast("Reconnecting…"))
          .catch(() => signedOut());
      }
    };
  }

  /* -------------------------------- actions ------------------------------- */

  async function pair() {
    const code = $("code").value.replace(/\s+/g, "").toUpperCase();
    const error = $("pair-error");
    error.hidden = true;
    if (code.length < 4) {
      error.textContent = "Enter the 6-character code from your PC.";
      error.hidden = false;
      return;
    }
    $("pair-btn").disabled = true;
    try {
      const res = await fetch("/api/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not pair");
      token = data.token;
      store.token = token;
      await start();
    } catch (err) {
      error.textContent = err.message || "Could not pair";
      error.hidden = false;
    } finally {
      $("pair-btn").disabled = false;
    }
  }

  async function start() {
    try {
      await loadBootstrap();
      connectStream();
      show("home");
    } catch (error) {
      signedOut();
      if (!/Not paired/.test(error.message)) {
        $("pair-error").textContent = error.message;
        $("pair-error").hidden = false;
      }
    }
  }

  async function send() {
    const input = $("input");
    const text = input.value.trim();
    if (!text || !current) return;
    if (!boot?.provider?.ready) return toast("Add a provider key on your PC first", "error");
    input.value = "";
    input.style.height = "auto";
    running = true;
    stick = true;
    renderChat();
    try {
      const data = await api("/api/message", {
        method: "POST",
        body: JSON.stringify({ sessionId: current.id, text }),
      });
      current = data.session;
      renderChat();
    } catch (error) {
      running = false;
      input.value = text;
      renderChat();
      toast(error.message, "error");
    }
  }

  async function stop() {
    if (!current) return;
    try {
      await api("/api/stop", { method: "POST", body: JSON.stringify({ sessionId: current.id }) });
    } catch (error) {
      toast(error.message, "error");
    }
  }

  function openSheet() {
    const list = $("project-list");
    list.innerHTML = (boot?.projects || []).map((project) =>
      '<button class="project" data-id="' + esc(project.id) + '" type="button"><strong>' + esc(project.name) + "</strong><span>" + esc(project.path) + "</span></button>",
    ).join("") || '<div class="empty">Add a project on your PC first.</div>';
    for (const button of list.querySelectorAll(".project")) {
      button.onclick = async () => {
        $("sheet").hidden = true;
        try {
          const data = await api("/api/session", { method: "POST", body: JSON.stringify({ projectId: button.dataset.id }) });
          current = data.session;
          running = false;
          show("chat");
          renderChat();
          void loadBootstrap().then(renderHome).catch(() => {});
        } catch (error) {
          toast(error.message, "error");
        }
      };
    }
    $("sheet").hidden = false;
  }

  /* --------------------------------- wiring ------------------------------- */

  $("pair-btn").onclick = () => void pair();
  $("code").onkeydown = (event) => {
    if (event.key === "Enter") void pair();
  };
  $("code").oninput = (event) => {
    event.target.value = event.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 6);
  };

  $("back-btn").onclick = () => {
    current = null;
    show("home");
    stick = true;
    void loadBootstrap().then(renderHome).catch(() => {});
  };
  $("refresh-btn").onclick = () => void loadBootstrap().then(renderHome).catch((error) => toast(error.message, "error"));
  $("new-btn").onclick = openSheet;
  $("sheet-cancel").onclick = () => ($("sheet").hidden = true);
  $("sheet").onclick = (event) => { if (event.target === $("sheet")) $("sheet").hidden = true; };

  $("composer").onsubmit = (event) => {
    event.preventDefault();
    void send();
  };
  $("stop-btn").onclick = () => void stop();

  const input = $("input");
  input.oninput = () => {
    input.style.height = "auto";
    input.style.height = Math.min(132, input.scrollHeight) + "px";
  };
  input.onkeydown = (event) => {
    if (event.key === "Enter" && !event.shiftKey && window.innerWidth > 0) {
      event.preventDefault();
      void send();
    }
  };

  const messages = $("messages");
  messages.onscroll = () => {
    stick = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 60;
  };

  window.addEventListener("focus", () => {
    if (token && !stream) connectStream();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && token) {
      if (!stream || stream.readyState === 2) connectStream();
      if (current) void api("/api/session/" + encodeURIComponent(current.id)).then((data) => {
        current = data.session;
        running = !!data.running;
        renderChat();
      }).catch(() => {});
    }
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  if (token) void start();
  else {
    show("pair");
    $("code").focus();
  }
})();
