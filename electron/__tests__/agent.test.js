import { afterEach, describe, expect, it } from "vitest";
import { executeTool } from "../agent.js";
import { killBackground } from "../tools.js";

afterEach(() => {
  killBackground();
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
