import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { executeTool } from "../agent.js";
import { killBackground } from "../tools.js";

let root;

afterEach(() => {
  killBackground();
  if (root) fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

describe("run_command in the background", () => {
  it("stops streaming output once the tool call has returned", async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "gc-agent-"));
    const events = [];
    const call = {
      id: "c1",
      name: "run_command",
      args: { command: `node -e "setInterval(() => console.log('tick'), 50)"`, background: true },
    };
    await executeTool(call, { projectPath: root }, (event) => events.push(event), null, { autoAccept: true });
    const returned = events.length;
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(events.slice(returned)).toEqual([]);
    expect(events.some((event) => event.phase === "output")).toBe(true);
  });
});
