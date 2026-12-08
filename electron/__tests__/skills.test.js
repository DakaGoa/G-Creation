import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { read } from "../skills.js";

let userDir;

const skill = (folder, name) => {
  fs.mkdirSync(path.join(userDir, folder), { recursive: true });
  fs.writeFileSync(path.join(userDir, folder, "SKILL.md"), `---\nname: ${name}\n---\n${folder} steps`);
};

beforeEach(() => {
  userDir = fs.mkdtempSync(path.join(os.tmpdir(), "gc-skills-"));
});

afterEach(() => {
  fs.rmSync(userDir, { recursive: true, force: true });
});

describe("skills.read", () => {
  it("refuses a skill the user turned off", () => {
    skill("deploy", "deploy");
    expect(read({ userDir, id: "deploy" }).text).toContain("deploy steps");
    expect(() => read({ userDir, id: "deploy", disabled: ["user:deploy"] })).toThrow(/turned off/);
  });

  it("picks the enabled skill when a turned-off one has the same name", () => {
    skill("a-old", "deploy");
    skill("b-new", "deploy");
    expect(read({ userDir, id: "deploy", disabled: ["user:a-old"] }).text).toContain("b-new steps");
  });
});
