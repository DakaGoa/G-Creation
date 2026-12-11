import { describe, expect, it } from "vitest";
import { sentEntryIndex } from "../../src/lib/transcript.ts";

describe("sentEntryIndex", () => {
  const transcript = [
    { role: "system", content: "rules" },
    { role: "user", content: "fix it again" },
    { role: "assistant", content: "done" },
    { role: "user", content: "fix it\n\n<file name=\"a.txt\">\nhi\n</file>" },
    { role: "assistant", content: "ok" },
    { role: "user", content: "" },
    { role: "user", content: "fix it" },
  ];

  it("finds the message itself, not a longer one that starts the same", () => {
    expect(sentEntryIndex(transcript, "fix it", 0)).toBe(3);
    expect(sentEntryIndex(transcript, "fix it", 1)).toBe(6);
  });

  it("finds a picture-only message by its empty text", () => {
    expect(sentEntryIndex(transcript, "", 0)).toBe(5);
  });

  it("returns -1 when the message is not in the transcript", () => {
    expect(sentEntryIndex(transcript, "fix it", 2)).toBe(-1);
    expect(sentEntryIndex(transcript, "something else", 0)).toBe(-1);
  });
});
