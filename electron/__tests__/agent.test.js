import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { executeTool, projectRules, runAgent } from "../agent.js";
import { killBackground, setTrustedFolders } from "../tools.js";

afterEach(() => {
  killBackground();
  setTrustedFolders([]);
  vi.unstubAllGlobals();
});

describe("projectRules", () => {
  it("reads AGENTS.md and CLAUDE.md once each, and cuts a huge file", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "gc-rules-"));
    try {
      expect(projectRules(root)).toBe("");
      fs.writeFileSync(path.join(root, "AGENTS.md"), "Use tabs.");
      fs.writeFileSync(path.join(root, "CLAUDE.md"), "Use tabs.");
      expect(projectRules(root).match(/Use tabs\./g)).toHaveLength(1);
      fs.writeFileSync(path.join(root, "CLAUDE.md"), "x".repeat(30_000));
      const rules = projectRules(root);
      expect(rules).toContain("from CLAUDE.md");
      expect(rules).toContain("the rest was left out");
      expect(rules.length).toBeLessThan(21_000);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("stopping a turn", () => {
  it("answers every tool call, so the provider keeps accepting the chat", async () => {
    const call = (index, id) => ({ index, id, type: "function", function: { name: "run_command", arguments: '{"command":"echo hi"}' } });
    const reply = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [call(0, "a"), call(1, "b")] } }] })}\n\ndata: [DONE]\n\n`;
    vi.stubGlobal("fetch", async () => new Response(reply, { status: 200, headers: { "content-type": "text/event-stream" } }));
    const controller = new AbortController();
    let transcript = [];
    await runAgent({
      session: { projectPath: process.cwd(), transcript: [{ role: "user", content: "go" }] },
      settings: { provider: { apiKey: "k", baseUrl: "http://model.invalid/v1", model: "m" }, autoAccept: false },
      emit: () => {},
      // The user presses Stop while the first command waits for approval.
      approve: async () => {
        controller.abort();
        return "deny";
      },
      signal: controller.signal,
      onTranscript: (messages) => {
        transcript = messages;
      },
    });
    const asked = transcript.flatMap((message) => (message.tool_calls || []).map((c) => c.id));
    const answered = transcript.filter((message) => message.role === "tool").map((message) => message.tool_call_id);
    expect(asked).toEqual(["a", "b"]);
    expect(answered).toEqual(["a", "b"]);
  });
});

describe("check after each turn", () => {
  it("sends a failed check back to the agent once, then runs it again", async () => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), "gc-check-"));
    const sse = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`;
    const write = (file) => sse({ tool_calls: [{ index: 0, id: file, type: "function", function: { name: "write_file", arguments: JSON.stringify({ path: file, content: "x" }) } }] });
    const replies = [write("a.txt"), sse({ content: "Done." }), write("ok.txt"), sse({ content: "Fixed." })];
    let n = 0;
    vi.stubGlobal("fetch", async () => new Response(replies[n++], { status: 200, headers: { "content-type": "text/event-stream" } }));
    const checks = [];
    let transcript = [];
    try {
      await runAgent({
        session: { projectPath: project, transcript: [{ role: "user", content: "go" }] },
        settings: {
          provider: { apiKey: "k", baseUrl: "http://model.invalid/v1", model: "m" },
          autoAccept: true,
          checkCommands: { [project]: `node -e "process.exit(require('fs').existsSync('ok.txt') ? 0 : 1)"` },
        },
        emit: (event) => event.type === "tool" && event.name === "project_check" && event.phase === "end" && checks.push(event.ok),
        approve: async () => "allow",
        onTranscript: (messages) => {
          transcript = messages;
        },
      });
      expect(checks).toEqual([false, true]);
      expect(n).toBe(4);
      expect(transcript.filter((message) => message.role === "user" && /check .* failed/.test(message.content))).toHaveLength(1);
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
    }
  });
});

describe("web_fetch", () => {
  it("asks before fetching a page, not before reading a project file", async () => {
    const asked = [];
    const approve = async (request) => {
      asked.push(request.name);
      return "deny";
    };
    const run = (id, url) => executeTool({ id, name: "web_fetch", args: { url } }, { projectPath: process.cwd() }, () => {}, approve, {});
    expect((await run("w1", "https://example.invalid/?k=secret")).result).toBe("The user declined this action.");
    expect((await run("w2", "package.json")).ok).toBe(true);
    expect(asked).toEqual(["web_fetch"]);
    // A site the user allowed goes straight to the fetch.
    vi.stubGlobal("fetch", async () => new Response("<title>Docs</title>", { status: 200, headers: { "content-type": "text/html" } }));
    const allowed = await executeTool(
      { id: "w3", name: "web_fetch", args: { url: "https://Docs.Example.invalid/page" } },
      { projectPath: process.cwd() }, () => {}, approve, { allowedSites: ["docs.example.invalid"] },
    );
    expect(allowed.ok).toBe(true);
    expect(asked).toEqual(["web_fetch"]);
  });
});

describe("searching a trusted folder", () => {
  it("returns full paths there, project-relative ones in the project", async () => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), "gc-project-"));
    const shared = fs.mkdtempSync(path.join(os.tmpdir(), "gc-shared-"));
    try {
      fs.mkdirSync(path.join(project, "src"));
      fs.writeFileSync(path.join(project, "src", "needle.js"), "const needle = 1;");
      fs.writeFileSync(path.join(shared, "needle.js"), "const needle = 2;");
      const run = async (args) => (await executeTool({ id: "s", name: "search_text", args }, { projectPath: project }, () => {}, null, {})).result;

      expect(await run({ pattern: "needle", path: "src" })).toBe("src/needle.js:1: const needle = 1;");
      expect(await run({ pattern: "needle", path: shared })).toMatch(/escapes the project/);
      setTrustedFolders([shared]);
      const full = path.join(shared, "needle.js").replace(/\\/g, "/");
      expect(await run({ pattern: "needle", path: shared })).toBe(`${full}:1: const needle = 2;`);
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
      fs.rmSync(shared, { recursive: true, force: true });
    }
  });
});

describe("suggest_followups", () => {
  it("hands the UI clean single-line items, at most six", async () => {
    const events = [];
    const items = ["  Add tests\n for the parser ", "", 42, ...Array.from({ length: 8 }, (_, i) => `step ${i}`)];
    const out = await executeTool({ id: "f", name: "suggest_followups", args: { items } }, { projectPath: process.cwd() }, (e) => events.push(e), null, {});
    expect(out.ok).toBe(true);
    expect(events.at(-1).meta.items).toEqual(["Add tests for the parser", "step 0", "step 1", "step 2", "step 3", "step 4"]);
  });

  it("fails without usable items, so the model can retry", async () => {
    const out = await executeTool({ id: "f", name: "suggest_followups", args: { items: [" "] } }, { projectPath: process.cwd() }, () => {}, null, {});
    expect(out.ok).toBe(false);
  });
});

describe("run_command in the background", () => {
  it("stops streaming output once the tool call has returned", async () => {
    const events = [];
    const call = {
      id: "c1",
      name: "run_command",
      // Ends by itself too: killing it is asynchronous on Windows.
      args: { command: `node -e "setInterval(() => console.log('tick'), 50); setTimeout(() => process.exit(), 5000)"`, background: true },
    };
    // Runs in the repo, not a temp folder: Windows can't remove a folder a live process is still using.
    await executeTool(call, { projectPath: process.cwd() }, (event) => events.push(event), null, { autoAccept: true });
    const returned = events.length;
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(events.slice(returned)).toEqual([]);
    expect(events.some((event) => event.phase === "output")).toBe(true);
  });
});

describe("undo snapshot", () => {
  it("is taken right before an approved command runs, and not for other tools or a declined command", async () => {
    const order = [];
    const beforeCommand = async () => order.push("snapshot");
    const project = { projectPath: process.cwd() };
    const onOutput = (event) => event.phase === "output" && order.push("output");

    await executeTool({ id: "r", name: "read_file", args: { path: "package.json" } }, project, () => {}, null, { autoAccept: true, beforeCommand });
    await executeTool({ id: "d", name: "run_command", args: { command: "echo no" } }, project, onOutput, async () => "deny", { beforeCommand });
    expect(order).toEqual([]);

    await executeTool({ id: "c", name: "run_command", args: { command: "echo hi" } }, project, onOutput, null, { autoAccept: true, beforeCommand });
    expect(order[0]).toBe("snapshot");
    expect(order).toContain("output");
  });
});
