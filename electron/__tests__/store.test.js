import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const paths = vi.hoisted(() => ({ userData: "" }));
vi.mock("electron", () => ({ app: { getPath: () => paths.userData } }));

import { flush, getState, load, removeSession, rescued, upsertSession } from "../store.js";

const file = (...parts) => path.join(paths.userData, ...parts);
const read = (...parts) => fs.readFileSync(file(...parts), "utf8");
const IMAGE = "data:image/png;base64,iVBORw0KGgo=";

const session = (id, updatedAt = 1) => ({
  id,
  title: id,
  updatedAt,
  messages: [{ id: "m1", role: "user", blocks: [], images: [{ name: "shot.png", dataUrl: IMAGE }] }],
  transcript: [{ role: "user", content: "look", images: [{ name: "shot.png", dataUrl: IMAGE }] }],
});

beforeEach(() => {
  paths.userData = fs.mkdtempSync(path.join(os.tmpdir(), "gc-store-"));
});

afterEach(() => {
  fs.rmSync(paths.userData, { recursive: true, force: true });
});

describe("store.load", () => {
  it("moves a data file that won't load aside, so the next save can't overwrite it", () => {
    const damaged = '{"sessions": [{"id": "s1", "title": "weeks of work"';
    fs.writeFileSync(file("g-creation.json"), damaged);

    const state = load();
    expect(state.sessions).toEqual([]);
    const kept = fs.readdirSync(paths.userData).filter((name) => name.startsWith("g-creation.json.broken-"));
    expect(kept).toHaveLength(1);
    expect(read(kept[0])).toBe(damaged);
    expect(fs.existsSync(file("g-creation.json"))).toBe(false);
    expect(rescued()).toEqual([file(kept[0])]);
  });

  it("starts empty without a backup on the first run, when there is no file yet", () => {
    expect(load().sessions).toEqual([]);
    expect(fs.readdirSync(paths.userData)).toEqual([]);
    expect(rescued()).toEqual([]);
  });
});

describe("store files", () => {
  it("writes each session to its own file and each picture once", () => {
    load();
    upsertSession(session("a"));
    flush();

    expect(read("sessions", "a.json")).not.toContain("data:");
    expect(fs.readdirSync(file("images"))).toHaveLength(1);
    expect(JSON.parse(read("g-creation.json"))).toMatchObject({ sessionIds: ["a"] });
    expect(JSON.parse(read("g-creation.json")).sessions).toBeUndefined();

    const [loaded] = load().sessions;
    expect(loaded.messages[0].images).toEqual([{ name: "shot.png", dataUrl: IMAGE }]);
    expect(loaded.transcript[0].images).toEqual([{ name: "shot.png", dataUrl: IMAGE }]);
  });

  it("splits an older single file, keeping a copy of it first", () => {
    const old = { settings: { theme: "light" }, projects: [], sessions: [session("a", 1), session("b", 2)] };
    fs.writeFileSync(file("g-creation.json"), JSON.stringify(old));

    expect(load().sessions.map((s) => s.id)).toEqual(["a", "b"]);
    flush();

    expect(JSON.parse(read("g-creation.json.before-split")).sessions).toHaveLength(2);
    expect(fs.readdirSync(file("sessions")).sort()).toEqual(["a.json", "b.json"]);
    const reloaded = load();
    expect(reloaded.sessions.map((s) => s.id)).toEqual(["a", "b"]);
    expect(reloaded.settings.theme).toBe("light");
  });

  it("keeps the other sessions when one session file is damaged", () => {
    load();
    upsertSession(session("a"));
    upsertSession(session("b"));
    flush();
    fs.writeFileSync(file("sessions", "b.json"), "{ not json");

    expect(load().sessions.map((s) => s.id)).toEqual(["a"]);
    expect(rescued()).toHaveLength(1);
    expect(fs.readdirSync(file("images"))).toHaveLength(1);
  });

  it("deletes a removed session's file, and its picture once nothing uses it", () => {
    load();
    upsertSession(session("a"));
    flush();
    removeSession("a");
    flush();

    expect(fs.existsSync(file("sessions", "a.json"))).toBe(false);
    expect(load().sessions).toEqual([]);
    expect(fs.readdirSync(file("images"))).toEqual([]);
  });

  it("writes only the sessions that changed", () => {
    load();
    upsertSession(session("a"));
    upsertSession(session("b"));
    flush();
    const before = fs.statSync(file("sessions", "a.json")).mtimeMs;
    fs.utimesSync(file("sessions", "a.json"), 0, 0);
    upsertSession({ ...getState().sessions.find((s) => s.id === "b"), title: "renamed" });
    flush();

    expect(fs.statSync(file("sessions", "a.json")).mtimeMs).not.toBe(before);
    expect(fs.statSync(file("sessions", "a.json")).mtimeMs).toBe(0);
    expect(JSON.parse(read("sessions", "b.json")).title).toBe("renamed");
  });
});
