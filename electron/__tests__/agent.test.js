import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { executeTool } from "../agent.js";
import { killBackground, setTrustedFolders } from "../tools.js";

afterEach(() => {
  killBackground();
  setTrustedFolders([]);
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
