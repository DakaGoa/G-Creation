import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseSkillFile, read, remove, scan } from "../skills.js";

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

describe("parseSkillFile", () => {
  it("joins folded and indented descriptions into one value", () => {
    const folded = parseSkillFile("---\nname: pdf\ndescription: >\n  Read and fill\n  PDF forms.\nlicense: MIT\n---\nbody");
    expect(folded.data).toEqual({ name: "pdf", description: "Read and fill PDF forms.", license: "MIT" });
    expect(folded.body).toBe("body");
    const plain = parseSkillFile('---\ndescription: "Use when: the task\n  spans lines"\n---\n');
    expect(plain.data.description).toBe("Use when: the task spans lines");
  });
});

describe("built-in skills", () => {
  it("are listed with the others but cannot be deleted", () => {
    skill("mine", "mine");
    const builtinDir = fs.mkdtempSync(path.join(os.tmpdir(), "gc-builtin-"));
    try {
      fs.mkdirSync(path.join(builtinDir, "pdf"));
      fs.writeFileSync(path.join(builtinDir, "pdf", "SKILL.md"), "---\nname: pdf\n---\npdf steps");
      expect(scan({ userDir, builtinDir }).map((item) => `${item.scope}:${item.name}`)).toEqual(["user:mine", "builtin:pdf"]);
      expect(() => remove({ userDir, builtinDir, id: "pdf" })).toThrow(/ships with G-Creation/);
      expect(fs.existsSync(path.join(builtinDir, "pdf", "SKILL.md"))).toBe(true);
    } finally {
      fs.rmSync(builtinDir, { recursive: true, force: true });
    }
  });
});
