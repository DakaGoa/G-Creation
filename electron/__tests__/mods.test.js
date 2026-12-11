import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installZip, mimeType, resolveUrl, scan, watch } from "../mods.js";

let base;
let userDir;
let builtinDir;

const write = (dir, file, text = "") => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
};

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), "gc-mods-"));
  userDir = path.join(base, "user");
  builtinDir = path.join(base, "builtin");
  fs.mkdirSync(userDir);
  fs.mkdirSync(builtinDir);
});

describe("installZip", () => {
  // bsdtar (Windows' tar) writes a zip when the name ends in .zip.
  const zip = (dir, name) => {
    const file = path.join(base, name);
    execFileSync("tar", ["-a", "-c", "-f", file, "-C", dir, "."]);
    return file;
  };

  it("installs a GitHub-style zip, mod.json one folder down, without overwriting a mod", async () => {
    const src = path.join(base, "src");
    write(src, "neon-grid-main/mod.json", JSON.stringify({ name: "Neon Grid" }));
    write(src, "neon-grid-main/theme.css", "body{}");
    const file = zip(src, "neon.zip");
    expect(await installZip(file, userDir)).toBe("neon-grid");
    expect(await installZip(file, userDir)).toBe("neon-grid-2");
    const installed = scan({ userDir }).map((mod) => [mod.folder, mod.css, mod.error]);
    expect(installed).toEqual([["neon-grid", "theme.css", undefined], ["neon-grid-2", "theme.css", undefined]]);
  });

  it("refuses a zip that isn't a mod", async () => {
    const src = path.join(base, "plain");
    write(src, "readme.txt", "hi");
    await expect(installZip(zip(src, "plain.zip"), userDir)).rejects.toThrow(/no mod\.json/);
    expect(fs.readdirSync(userDir)).toEqual([]);
  });
});

afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true });
});

describe("mods.scan", () => {
  it("lists built-in and user mods with their parts", () => {
    write(builtinDir, "nebula/mod.json", JSON.stringify({ name: "Nebula", version: "1.0.0" }));
    write(builtinDir, "nebula/theme.css", "html{}");
    write(builtinDir, "nebula/background.html", "<canvas>");
    write(userDir, "neon grid/mod.json", JSON.stringify({ name: " Neon ", css: "styles/main.css" }));
    write(userDir, "neon grid/styles/main.css", "html{}");

    const [nebula, neon] = scan({ builtinDir, userDir });
    expect(nebula).toMatchObject({ id: "builtin:nebula", name: "Nebula", version: "1.0.0", css: "theme.css", background: "background.html", url: "gc-mod://builtin/nebula/" });
    expect(nebula.error).toBeUndefined();
    expect(neon).toMatchObject({ id: "user:neon grid", name: "Neon", css: "styles/main.css", background: null, url: "gc-mod://user/neon%20grid/" });
  });

  it("skips folders without mod.json and reports broken mods", () => {
    write(userDir, "notes/readme.txt", "not a mod");
    write(userDir, "broken/mod.json", "{ name: ");
    write(userDir, "empty/mod.json", "{}");

    const mods = scan({ builtinDir, userDir });
    expect(mods.map((mod) => mod.folder)).toEqual(["broken", "empty"]);
    expect(mods[0].error).toMatch(/not valid JSON/);
    expect(mods[1].error).toBe("Add theme.css or background.html to this folder.");
  });

  it("tolerates a missing folder", () => {
    expect(scan({ builtinDir: path.join(base, "nope"), userDir })).toEqual([]);
  });
});

describe("mods.resolveUrl", () => {
  const dirs = () => ({ builtin: builtinDir, user: userDir });

  beforeEach(() => {
    write(userDir, "neon grid/theme.css", "html{}");
    write(userDir, "neon grid/lib/three.module.js", "export {}");
    write(userDir, "other/secret.txt", "x");
    write(base, "outside.txt", "x");
  });

  it("serves files inside the mod's folder", () => {
    expect(resolveUrl("gc-mod://user/neon%20grid/theme.css?v=3", dirs())).toBe(path.join(userDir, "neon grid", "theme.css"));
    expect(resolveUrl("gc-mod://user/neon%20grid/lib/three.module.js", dirs())).toBe(path.join(userDir, "neon grid", "lib", "three.module.js"));
  });

  it("refuses anything outside a mod folder", () => {
    // URL parsing already folds "%2e%2e" segments; these must still never leave the mods folder.
    for (const url of [
      "gc-mod://user/neon%20grid/%2e%2e/%2e%2e/outside.txt",
      "gc-mod://user/neon%20grid/..%2f..%2foutside.txt",
      "gc-mod://user/neon%20grid/..%5C..%5Coutside.txt",
      "gc-mod://user/neon%20grid/C:%5Cwindows%5Cwin.ini",
      "gc-mod://user/%2e%2e/outside.txt",
      "gc-mod://user/theme.css",
      "gc-mod://user/neon%20grid/missing.css",
      "gc-mod://user/neon%20grid/lib",
      "gc-mod://elsewhere/neon%20grid/theme.css",
      "file:///etc/passwd",
      "gc-mod://user/neon%20grid/%E0%A4%A.css",
      "not a url",
    ]) {
      expect(resolveUrl(url, dirs()), url).toBeNull();
    }
    expect(resolveUrl("gc-mod://builtin/neon%20grid/theme.css", { user: userDir })).toBeNull();
  });
});

describe("mods.watch", () => {
  it("reports edited files, not their folders", async () => {
    write(userDir, "probe/theme.css", "a");
    const seen = [];
    const stop = watch(userDir, (files) => seen.push(...files), 50);
    try {
      await new Promise((resolve) => setTimeout(resolve, 100));
      fs.appendFileSync(path.join(userDir, "probe", "theme.css"), "b");
      await new Promise((resolve) => setTimeout(resolve, 500));
    } finally {
      stop();
    }
    expect(seen).toContain("probe/theme.css");
    expect(seen).not.toContain("probe");
  });
});

describe("mods.mimeType", () => {
  it("names the types scenes load", () => {
    expect(mimeType("a/THEME.CSS")).toBe("text/css");
    expect(mimeType("three.module.js")).toBe("text/javascript");
    expect(mimeType("model.glb")).toBe("model/gltf-binary");
    expect(mimeType("data.bin")).toBe("application/octet-stream");
  });
});
