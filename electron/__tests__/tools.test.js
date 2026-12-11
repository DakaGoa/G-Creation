import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkpoint, clip, decodeEntities, editFile, git, gitDiff, gitInfo, gitSnapshot, glob, htmlToText, previewChange, readFile, recordGitChanges,
  revertCheckpoint, revertGitChanges, runCommand, safePath, setTrustedFolders, turnFiles,
} from "../tools.js";

let root;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "gc-tools-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("safePath", () => {
  it("resolves inside the project", () => {
    expect(safePath(root, "src/app.js")).toBe(path.join(root, "src", "app.js"));
    expect(safePath(root, "./a/b.txt")).toBe(path.join(root, "a", "b.txt"));
  });

  it("refuses to escape the project", () => {
    expect(() => safePath(root, "../secret.txt")).toThrow(/escapes the project/);
    expect(() => safePath(root, "a/../../secret.txt")).toThrow(/escapes the project/);
  });

  it("treats a leading slash as project-relative, not absolute", () => {
    expect(safePath(root, "/etc/passwd")).toBe(path.join(root, "etc", "passwd"));
  });

  it("allows the root itself", () => {
    expect(safePath(root, ".")).toBe(path.resolve(root));
  });
});

describe("trusted folders", () => {
  let shared;
  const dir = () => path.join(root, ".checkpoint");

  beforeEach(() => {
    shared = fs.mkdtempSync(path.join(os.tmpdir(), "gc-shared-"));
  });

  afterEach(() => {
    setTrustedFolders([]);
    fs.rmSync(shared, { recursive: true, force: true });
  });

  it("lets a full path into a trusted folder, and nothing next to it", () => {
    const file = path.join(shared, "lib", "a.js");
    expect(() => safePath(root, file)).toThrow(/escapes the project/);
    setTrustedFolders([shared]);
    expect(safePath(root, file)).toBe(file);
    expect(() => safePath(root, `${shared}-other${path.sep}a.js`)).toThrow(/escapes the project/);
    expect(() => safePath(root, path.join(shared, "..", "a.js"))).toThrow(/escapes the project/);
  });

  it("undoes an edit in a trusted folder", () => {
    setTrustedFolders([shared]);
    const file = path.join(shared, "a.txt");
    fs.writeFileSync(file, "before");
    checkpoint(root, file, dir());
    fs.writeFileSync(file, "after");

    const result = revertCheckpoint(root, dir());
    expect(result.restored).toEqual([file.split(path.sep).join("/")]);
    expect(fs.readFileSync(file, "utf8")).toBe("before");
  });

  it("skips a file whose folder is no longer trusted, instead of writing it into the project", () => {
    setTrustedFolders([shared]);
    const file = path.join(shared, "a.txt");
    fs.writeFileSync(file, "before");
    checkpoint(root, file, dir());
    fs.writeFileSync(file, "after");
    setTrustedFolders([]);

    const result = revertCheckpoint(root, dir());
    expect(result.restored).toEqual([]);
    expect(result.skipped).toEqual([file.split(path.sep).join("/")]);
    expect(fs.readFileSync(file, "utf8")).toBe("after");
    expect(fs.readdirSync(root)).toEqual([".checkpoint"]);
  });
});

describe("glob", () => {
  it("treats * and **/ as wildcards and plain text as a substring", () => {
    fs.mkdirSync(path.join(root, "src", "lib"), { recursive: true });
    for (const file of ["src/App.tsx", "src/lib/util.ts", "src/lib/util.test.ts"]) fs.writeFileSync(path.join(root, file), "x");
    const find = (pattern) => glob(root, pattern).files.sort();
    expect(find("**/*.tsx")).toEqual(["src/App.tsx"]);
    expect(find("src/**/*.ts")).toEqual(["src/lib/util.test.ts", "src/lib/util.ts"]);
    expect(find("*.test.ts")).toEqual(["src/lib/util.test.ts"]);
    expect(find("*.ts")).not.toContain("src/App.tsx");
    expect(find("util")).toEqual(["src/lib/util.test.ts", "src/lib/util.ts"]);
    expect(find("")).toHaveLength(3);
  });
});

describe("previewChange", () => {
  it("shows an edit before it happens and leaves the file alone", () => {
    fs.writeFileSync(path.join(root, "a.txt"), "one two");
    expect(previewChange(root, "edit_file", { path: "a.txt", old_string: "two", new_string: "2" })).toEqual({ before: "one two", after: "one 2" });
    expect(fs.readFileSync(path.join(root, "a.txt"), "utf8")).toBe("one two");
    expect(previewChange(root, "write_file", { path: "new.txt", content: "hi" })).toEqual({ before: "", after: "hi" });
    expect(previewChange(root, "edit_file", { path: "a.txt", old_string: "missing", new_string: "x" })).toBeNull();
  });

  it("writes $ patterns in the new text literally", () => {
    fs.writeFileSync(path.join(root, "r.js"), "x = a;");
    editFile(root, "r.js", "a", "s.replace(/b/, '$&$&')");
    expect(fs.readFileSync(path.join(root, "r.js"), "utf8")).toBe("x = s.replace(/b/, '$&$&');");
  });
});

describe("undo for what commands change", () => {
  it("brings back edited and deleted files, removes new ones, and leaves git's own index alone", async () => {
    const turn = fs.mkdtempSync(path.join(os.tmpdir(), "gc-turn-"));
    try {
      expect((await git(root, ["init", "-q"])).ok).toBe(true);
      fs.writeFileSync(path.join(root, "a.txt"), "one");
      fs.writeFileSync(path.join(root, "gone.txt"), "keep me");
      const before = await gitSnapshot(root);
      // What a command such as a code generator might do.
      fs.writeFileSync(path.join(root, "a.txt"), "two");
      fs.rmSync(path.join(root, "gone.txt"));
      fs.writeFileSync(path.join(root, "new.txt"), "x");
      await recordGitChanges(root, turn, before, await gitSnapshot(root));
      expect(turnFiles(turn).map((file) => file.path).sort()).toEqual(["a.txt", "gone.txt", "new.txt"]);

      const result = await revertGitChanges(turn);
      expect(result.ok).toBe(true);
      expect(fs.readFileSync(path.join(root, "a.txt"), "utf8")).toBe("one");
      expect(fs.readFileSync(path.join(root, "gone.txt"), "utf8")).toBe("keep me");
      expect(fs.existsSync(path.join(root, "new.txt"))).toBe(false);
      expect(turnFiles(turn)).toEqual([]);
      expect((await git(root, ["ls-files"])).stdout).toBe("");
    } finally {
      fs.rmSync(turn, { recursive: true, force: true });
    }
  });

  it("in a project inside a bigger repo, records and undoes only the project's files", async () => {
    const turn = fs.mkdtempSync(path.join(os.tmpdir(), "gc-turn-"));
    const app = path.join(root, "app");
    try {
      expect((await git(root, ["init", "-q"])).ok).toBe(true);
      fs.mkdirSync(app);
      fs.writeFileSync(path.join(app, "x.txt"), "x1");
      fs.writeFileSync(path.join(root, "outside.txt"), "o1");
      const before = await gitSnapshot(app);
      fs.writeFileSync(path.join(app, "x.txt"), "x2");
      fs.writeFileSync(path.join(root, "outside.txt"), "o2");
      await recordGitChanges(app, turn, before, await gitSnapshot(app));
      expect(turnFiles(turn).map((file) => file.path)).toEqual(["x.txt"]);

      expect((await revertGitChanges(turn)).ok).toBe(true);
      expect(fs.readFileSync(path.join(app, "x.txt"), "utf8")).toBe("x1");
      expect(fs.readFileSync(path.join(root, "outside.txt"), "utf8")).toBe("o2");
    } finally {
      fs.rmSync(turn, { recursive: true, force: true });
    }
  });

  it("undoes one file and keeps the rest of the turn undoable", async () => {
    const turn = fs.mkdtempSync(path.join(os.tmpdir(), "gc-turn-"));
    const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
    try {
      expect((await git(root, ["init", "-q"])).ok).toBe(true);
      fs.writeFileSync(path.join(root, "a.txt"), "a1");
      fs.writeFileSync(path.join(root, "b.txt"), "b1");
      const before = await gitSnapshot(root);
      checkpoint(root, "a.txt", turn); // the agent writes a.txt
      fs.writeFileSync(path.join(root, "a.txt"), "a2");
      fs.writeFileSync(path.join(root, "b.txt"), "b2"); // a command changes b.txt
      await recordGitChanges(root, turn, before, await gitSnapshot(root));

      expect(revertCheckpoint(root, turn, "a.txt").ok).toBe(true);
      expect((await revertGitChanges(turn, "a.txt")).ok).toBe(true);
      expect([read("a.txt"), read("b.txt")]).toEqual(["a1", "b2"]);
      expect(turnFiles(turn).map((file) => file.path)).toEqual(["b.txt"]);

      expect((await revertGitChanges(turn)).ok).toBe(true);
      expect(read("b.txt")).toBe("b1");
      expect(turnFiles(turn)).toEqual([]);
    } finally {
      fs.rmSync(turn, { recursive: true, force: true });
    }
  });
});

describe("clip", () => {
  it("leaves short text alone", () => {
    expect(clip("hello")).toBe("hello");
  });

  it("marks what it cut", () => {
    const long = "x".repeat(70_000);
    const clipped = clip(long);
    expect(clipped.length).toBeLessThan(long.length);
    expect(clipped.endsWith("… truncated")).toBe(true);
  });

  it("stringifies a non-string", () => {
    expect(clip({ a: 1 })).toContain('"a"');
  });
});

describe("decodeEntities", () => {
  it("decodes the named and numeric forms", () => {
    expect(decodeEntities("a &amp; b")).toBe("a & b");
    expect(decodeEntities("&lt;div&gt;")).toBe("<div>");
    expect(decodeEntities("&#65;&#x42;")).toBe("AB");
  });

  it("leaves an unknown entity alone", () => {
    expect(decodeEntities("&nope;")).toBe("&nope;");
  });
});

describe("htmlToText", () => {
  it("drops scripts and styles instead of reading them out", () => {
    const html = "<p>keep</p><script>alert(1)</script><style>p{color:red}</style>";
    const { text } = htmlToText(html);
    expect(text).toContain("keep");
    expect(text).not.toContain("alert");
    expect(text).not.toContain("color:red");
  });

  it("keeps line breaks for block elements", () => {
    const { text } = htmlToText("<p>one</p><p>two</p>");
    expect(text).toMatch(/one[\s\S]*two/);
    expect(text.split("\n").filter(Boolean)).toEqual(["one", "two"]);
  });

  it("returns the page title next to the text", () => {
    const { title, text } = htmlToText("<title>Hello &amp; welcome</title><p>body</p>");
    expect(title).toBe("Hello & welcome");
    expect(text).toBe("body");
  });

  it("does not read comments out as content", () => {
    const { text } = htmlToText("<p>real</p><!-- hidden note -->");
    expect(text).toBe("real");
  });
});

describe("checkpoints", () => {
  const dir = () => path.join(root, ".checkpoint");

  it("restores a changed file", () => {
    const file = path.join(root, "a.txt");
    fs.writeFileSync(file, "before");
    checkpoint(root, "a.txt", dir());
    fs.writeFileSync(file, "after");

    const result = revertCheckpoint(root, dir());
    expect(result.ok).toBe(true);
    expect(result.restored).toEqual(["a.txt"]);
    expect(fs.readFileSync(file, "utf8")).toBe("before");
  });

  it("undoes a turn only once, so later edits are not overwritten by a second undo", () => {
    const file = path.join(root, "a.txt");
    fs.writeFileSync(file, "before");
    checkpoint(root, "a.txt", dir());
    fs.writeFileSync(file, "after");
    revertCheckpoint(root, dir());
    fs.writeFileSync(file, "edited since");

    expect(revertCheckpoint(root, dir()).ok).toBe(false);
    expect(fs.readFileSync(file, "utf8")).toBe("edited since");
  });

  it("removes a file the turn created", () => {
    checkpoint(root, "new.txt", dir());
    fs.writeFileSync(path.join(root, "new.txt"), "made by the agent");

    const result = revertCheckpoint(root, dir());
    expect(result.removed).toEqual(["new.txt"]);
    expect(fs.existsSync(path.join(root, "new.txt"))).toBe(false);
  });

  it("keeps the first snapshot of a file, so a revert goes back to the turn's start", () => {
    const file = path.join(root, "a.txt");
    fs.writeFileSync(file, "original");
    checkpoint(root, "a.txt", dir());
    fs.writeFileSync(file, "edit one");
    checkpoint(root, "a.txt", dir());
    fs.writeFileSync(file, "edit two");

    revertCheckpoint(root, dir());
    expect(fs.readFileSync(file, "utf8")).toBe("original");
  });

  it("treats every spelling of a path as the same file", () => {
    const file = path.join(root, "a.txt");
    fs.writeFileSync(file, "original");
    // A leading drive only means "absolute" on Windows; elsewhere safePath reads "/x" as project-relative.
    const spellings = ["a.txt", "./a.txt", "sub/../a.txt", ...(process.platform === "win32" ? [file] : [])];
    for (const [step, spelling] of spellings.entries()) {
      checkpoint(root, spelling, dir());
      fs.writeFileSync(file, `edit ${step}`);
    }

    const result = revertCheckpoint(root, dir());
    expect(result.restored).toEqual(["a.txt"]);
    expect(fs.readFileSync(file, "utf8")).toBe("original");
  });

  it("restores several files at once", () => {
    fs.writeFileSync(path.join(root, "a.txt"), "a1");
    fs.writeFileSync(path.join(root, "b.txt"), "b1");
    checkpoint(root, "a.txt", dir());
    checkpoint(root, "b.txt", dir());
    fs.writeFileSync(path.join(root, "a.txt"), "a2");
    fs.writeFileSync(path.join(root, "b.txt"), "b2");

    const result = revertCheckpoint(root, dir());
    expect(result.restored.sort()).toEqual(["a.txt", "b.txt"]);
    expect(fs.readFileSync(path.join(root, "a.txt"), "utf8")).toBe("a1");
    expect(fs.readFileSync(path.join(root, "b.txt"), "utf8")).toBe("b1");
  });

  it("refuses a manifest that points outside the project", () => {
    const bad = path.join(root, "bad");
    fs.mkdirSync(bad, { recursive: true });
    fs.writeFileSync(path.join(bad, "manifest.json"), JSON.stringify([{ path: "../outside.txt", created: false }]));
    const outside = path.join(root, "..", "outside.txt");
    fs.writeFileSync(outside, "untouched");

    const result = revertCheckpoint(root, bad);
    expect(result.restored).toEqual([]);
    expect(fs.readFileSync(outside, "utf8")).toBe("untouched");
  });

  it("reports a missing checkpoint instead of throwing", () => {
    const result = revertCheckpoint(root, path.join(root, "nothing-here"));
    expect(result.ok).toBe(false);
    expect(result.restored).toEqual([]);
  });

  it("does nothing without a directory", () => {
    expect(checkpoint(root, "a.txt", null).saved).toBe(false);
  });
});

describe("runCommand", () => {
  it("kills the command when the run is stopped", async () => {
    const controller = new AbortController();
    const late = `"${process.execPath}" -e "setTimeout(() => require('fs').writeFileSync('late.txt', 'x'), 2000)"`;
    const pending = runCommand(root, late, { timeoutMs: 60_000, signal: controller.signal });
    setTimeout(() => controller.abort(), 300);

    const result = await pending;
    expect(result.ok).toBe(false);
    expect(result.output).toContain("[stopped]");
    await new Promise((resolve) => setTimeout(resolve, 3000));
    expect(fs.existsSync(path.join(root, "late.txt"))).toBe(false);
  }, 15_000);
});

describe("readFile", () => {
  it("returns the whole raw text alongside the numbered preview", () => {
    fs.writeFileSync(path.join(root, "a.txt"), "one\ntwo\nthree");
    const res = readFile(root, "a.txt", 1, 1);
    expect(res.text).toBe("one\ntwo\nthree");
    expect(res.lines).toBe(3);
  });
});
