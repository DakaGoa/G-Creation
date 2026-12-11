// Headless drill (not shipped): run with ./node_modules/.bin/electron scripts/check-update-drill.mjs
// Uses the same library and the same feed config that the installed 1.0.3 carries in
// resources/app-update.yml, and asks: is there an update over 1.0.3, and can it download?
import { app } from "electron";

app.setName("G-Creation-Update-Drill");

const { autoUpdater } = await import("electron-updater");
autoUpdater.autoDownload = false; // check first, download explicitly below
autoUpdater.autoInstallOnAppQuit = false;
autoUpdater.logger = null;
// Same feed as installed 1.0.3's app-update.yml:
autoUpdater.setFeedURL({ provider: "github", owner: "DakaGoa", repo: "G-Creation" });

const result = await autoUpdater.checkForUpdates();
const info = result?.updateInfo;
console.log("UPDATE_INFO_VERSION=" + (info?.version || "(none)"));
console.log("UPDATE_INFO_FILE=" + (info?.files?.[0]?.url || "(none)"));

if (!info?.version || info.version === "1.0.3") {
  console.log("RESULT=no-update-over-1.0.3");
  app.quit();
  process.exit(0);
}

const downloaded = await autoUpdater.downloadUpdate();
console.log("DOWNLOADED_FILE=" + (downloaded?.[0] || "(unknown path)"));
console.log("RESULT=found-and-downloaded-" + info.version);
app.quit();
process.exit(0);
