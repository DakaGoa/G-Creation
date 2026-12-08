import { describe, expect, it } from "vitest";
import { phoneSession, titleFrom } from "../remote.js";
import { geminiInput, geminiTools, parseToolCalls } from "../agent.js";
import { merge } from "../store-merge.js";

describe("titleFrom", () => {
  it("collapses whitespace", () => {
    expect(titleFrom("  fix   the\n\tbuild  ")).toBe("fix the build");
  });

  it("falls back when there is nothing to show", () => {
    expect(titleFrom("")).toBe("New session");
    expect(titleFrom("   \n ")).toBe("New session");
    expect(titleFrom(null)).toBe("New session");
  });

  it("keeps 52 characters and cuts the 53rd", () => {
    const fits = "a".repeat(52);
    expect(titleFrom(fits)).toBe(fits);

    const long = "a".repeat(53);
    expect(titleFrom(long)).toBe(`${"a".repeat(49)}…`);
  });

  it("counts UTF-16 units, so 26 emoji are still short enough", () => {
    const emoji = "😀".repeat(26);
    expect(titleFrom(emoji)).toBe(emoji);
  });

  it("trims the tail before adding the ellipsis", () => {
    const text = `${"a".repeat(49)}   ${"b".repeat(10)}`;
    expect(titleFrom(text)).toBe(`${"a".repeat(49)}…`);
  });
});

describe("phoneSession", () => {
  it("sends only the keys the phone uses", () => {
    const out = phoneSession({
      id: "s1",
      title: "t",
      projectId: "p",
      projectPath: "/root",
      createdAt: 1,
      updatedAt: 2,
      secret: "must not leak",
      messages: [],
      todos: [],
      transcript: [{ role: "user", content: "hidden" }],
    });
    expect(out.id).toBe("s1");
    expect(out).not.toHaveProperty("secret");
    expect(out).not.toHaveProperty("transcript");
  });

  it("fills the defaults the phone expects", () => {
    const out = phoneSession({ id: "s1" });
    expect(out.pinned).toBe(false);
    expect(out.model).toBe("");
    expect(out.todos).toEqual([]);
    expect(out.messages).toEqual([]);
  });

  it("passes usage, route, duration and error through", () => {
    const out = phoneSession({
      id: "s1",
      messages: [
        { id: "m1", role: "assistant", blocks: [], usage: { total_tokens: 2 }, durationMs: 5, internal: "drop" },
      ],
    });
    expect(out.messages[0].usage).toEqual({ total_tokens: 2 });
    expect(out.messages[0].durationMs).toBe(5);
    expect(out.messages[0]).not.toHaveProperty("internal");
  });

  it("returns null for a missing session", () => {
    expect(phoneSession(null)).toBeNull();
  });
});

describe("parseToolCalls", () => {
  it("reads the arguments JSON", () => {
    const calls = parseToolCalls([{ id: "1", function: { name: "read_file", arguments: '{"path":"a.js"}' } }]);
    expect(calls).toEqual([{ id: "1", name: "read_file", args: { path: "a.js" }, raw: '{"path":"a.js"}' }]);
  });

  it("survives broken arguments", () => {
    const calls = parseToolCalls([{ id: "1", function: { name: "read_file", arguments: "{not json" } }]);
    expect(calls[0].args).toEqual({});
  });

  it("drops entries with no name", () => {
    expect(parseToolCalls([{ id: "1", function: {} }, null])).toEqual([]);
  });
});

describe("geminiTools", () => {
  it("converts OpenAI tool definitions", () => {
    const out = geminiTools([
      { function: { name: "read_file", description: "reads", parameters: { type: "object" } } },
    ]);
    expect(out).toEqual([{ type: "function", name: "read_file", description: "reads", parameters: { type: "object" } }]);
  });

  it("returns undefined when there is nothing to declare", () => {
    expect(geminiTools([])).toBeUndefined();
    expect(geminiTools(undefined)).toBeUndefined();
    expect(geminiTools([{ function: { name: "" } }])).toBeUndefined();
  });
});

describe("geminiInput", () => {
  it("splits user and model text and carries tool output forward", () => {
    const blocks = geminiInput([
      { role: "user", content: "hello" },
      { role: "assistant", content: "hi" },
      { role: "tool", name: "read_file", content: "file body" },
    ]);
    expect(blocks[0]).toEqual({ type: "user_input", content: [{ type: "text", text: "hello" }] });
    expect(blocks[1]).toEqual({ type: "model_output", content: [{ type: "text", text: "hi" }] });
    expect(blocks.at(-1).content[0].text).toContain("[read_file] file body");
  });

  it("says when an image could not be sent", () => {
    const blocks = geminiInput([{ role: "user", content: "look", images: [{ name: "shot.png", dataUrl: "data:," }] }]);
    expect(blocks.some((block) => block.content[0].text.includes("shot.png"))).toBe(true);
    expect(blocks.some((block) => block.content[0].text.includes("cannot receive"))).toBe(true);
  });
});

describe("merge", () => {
  it("merges nested settings without dropping siblings", () => {
    const base = { provider: { id: "openai", model: "a" }, autoAccept: false };
    const out = merge(base, { provider: { model: "b" } });
    expect(out).toEqual({ provider: { id: "openai", model: "b" }, autoAccept: false });
  });

  it("replaces arrays instead of merging them", () => {
    expect(merge({ list: [1, 2] }, { list: [3] })).toEqual({ list: [3] });
  });

  it("keeps the base for a missing or non-object patch", () => {
    const base = { a: 1 };
    expect(merge(base, null)).toBe(base);
    expect(merge(base, "nope")).toBe(base);
  });

  it("does not change the base", () => {
    const base = { nested: { a: 1 } };
    merge(base, { nested: { a: 2 } });
    expect(base.nested.a).toBe(1);
  });
});
