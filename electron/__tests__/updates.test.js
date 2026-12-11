import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startUpdates } from "../updates.js";

function fakeUpdater() {
  const updater = new EventEmitter();
  updater.checkForUpdates = vi.fn(async () => ({ updateInfo: { version: "1.0.2" } }));
  updater.quitAndInstall = vi.fn();
  return updater;
}

let flow;
afterEach(() => {
  flow?.stop();
  vi.useRealTimers();
});

const downloaded = async (updater, version = "1.0.2") => {
  updater.emit("update-downloaded", { version });
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("updates", () => {
  it("checks at start, downloads by itself, and installs nothing before the user answers", async () => {
    const updater = fakeUpdater();
    // Like electron-updater: the quit hook goes in right after the event, only if the flag is on then.
    let hooked = false;
    updater.on("update-downloaded", () => (hooked = updater.autoInstallOnAppQuit));
    const ask = vi.fn(() => new Promise(() => {}));
    flow = startUpdates({ updater, currentVersion: "1.0.1", ask });
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(updater.autoDownload).toBe(true);
    await downloaded(updater);
    expect(ask).toHaveBeenCalled();
    expect(hooked).toBe(true);
    expect(updater.autoInstallOnAppQuit).toBe(false);
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
  });

  it("installs silently and reopens the app when the user picks Restart now", async () => {
    const updater = fakeUpdater();
    flow = startUpdates({ updater, currentVersion: "1.0.1", ask: async () => "now" });
    await downloaded(updater);
    expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true);
  });

  it("installs on close, not now, when the user picks that", async () => {
    const updater = fakeUpdater();
    flow = startUpdates({ updater, currentVersion: "1.0.1", ask: async () => "on-quit" });
    expect(flow.waitingForQuit()).toBe(false);
    await downloaded(updater);
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    expect(updater.autoInstallOnAppQuit).toBe(true);
    // Closing the window then quits instead of hiding in the tray.
    expect(flow.waitingForQuit()).toBe(true);
    // A later check reports the same download again: the user's choice stays.
    await downloaded(updater);
    expect(updater.autoInstallOnAppQuit).toBe(true);
  });

  it("asks once per version, though later checks report the same download again", async () => {
    const updater = fakeUpdater();
    const ask = vi.fn(async () => "on-quit");
    flow = startUpdates({ updater, currentVersion: "1.0.1", ask });
    await downloaded(updater);
    await downloaded(updater);
    await downloaded(updater, "1.0.3");
    expect(ask.mock.calls.map(([question]) => question.version)).toEqual(["1.0.2", "1.0.3"]);
  });

  it("tells the question that an agent is still working", async () => {
    const updater = fakeUpdater();
    const ask = vi.fn(async () => "on-quit");
    flow = startUpdates({ updater, currentVersion: "1.0.1", ask, isBusy: () => true });
    await downloaded(updater);
    expect(ask).toHaveBeenCalledWith({ version: "1.0.2", busy: true });
  });

  it("checks GitHub again every few hours", async () => {
    vi.useFakeTimers();
    const updater = fakeUpdater();
    flow = startUpdates({ updater, currentVersion: "1.0.1", ask: async () => "on-quit", everyMs: 1000 });
    await vi.advanceTimersByTimeAsync(3000);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(4);
  });

  it("reports a failed check instead of throwing", async () => {
    const updater = fakeUpdater();
    updater.checkForUpdates = vi.fn(async () => {
      throw new Error("offline");
    });
    const send = vi.fn();
    flow = startUpdates({ updater, currentVersion: "1.0.1", ask: async () => "on-quit", send });
    expect(await flow.check()).toEqual({ state: "error", message: "offline" });
    expect(send).toHaveBeenCalledWith({ state: "error", message: "offline" });
  });
});
