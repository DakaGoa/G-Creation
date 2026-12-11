/**
 * Installed copies look for a new version on GitHub at start and every few hours, download it in the
 * background, and install it only after the user says yes: right away, or when they close the app.
 */
export const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

/**
 * `ask({ version, busy })` resolves to "now" or "on-quit". `send(status)` reports progress to the window.
 * Returns `check()` for the Settings button and `install()` for its "Restart to update".
 */
export function startUpdates({ updater, currentVersion, ask, isBusy = () => false, send = () => {}, everyMs = CHECK_EVERY_MS }) {
  let offered = "";
  let installOnQuit = false;
  const fail = (error) => send({ state: "error", message: error?.message || String(error) });

  updater.autoDownload = true;
  // electron-updater hooks "install on quit" only if this is on when a download finishes. It reads the flag
  // again at quit, so it is switched off right after each download until the user picks "when I close".
  updater.autoInstallOnAppQuit = true;

  // Silent installer (no wizard pages), then the new version opens by itself.
  const install = () => updater.quitAndInstall(true, true);

  updater.on("update-available", (info) => send({ state: "available", version: info?.version || "" }));
  updater.on("update-not-available", () => send({ state: "current", version: currentVersion }));
  updater.on("error", fail);
  updater.on("update-downloaded", async (info) => {
    const version = info?.version || "";
    send({ state: "ready", version });
    await null; // let electron-updater add its quit hook first
    updater.autoInstallOnAppQuit = installOnQuit;
    // Checks repeat every few hours and report the same download again: ask once per version.
    if (!version || offered === version) return;
    offered = version;
    try {
      const answer = await ask({ version, busy: isBusy() });
      if (answer === "now") install();
      else if (answer === "on-quit") updater.autoInstallOnAppQuit = installOnQuit = true;
    } catch (error) {
      fail(error);
    }
  });

  const check = async () => {
    try {
      const result = await updater.checkForUpdates();
      const version = result?.updateInfo?.version || "";
      return { state: version && version !== currentVersion ? "available" : "current", version };
    } catch (error) {
      fail(error);
      return { state: "error", message: error?.message || String(error) };
    }
  };

  void check();
  const timer = setInterval(check, everyMs);
  timer.unref?.();
  // waitingForQuit: closing the window must then really quit, not hide in the tray, or the update never installs.
  return { check, install, waitingForQuit: () => installOnQuit, stop: () => clearInterval(timer) };
}
