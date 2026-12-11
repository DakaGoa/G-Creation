import { describe, expect, it } from "vitest";
import {
  CONTEXT_BUDGET_TOKENS,
  IMAGE_TOKENS,
  KEEP_RECENT_MESSAGES,
  answerToolCalls,
  backoffMs,
  estimateTokens,
  fitTranscript,
  priceUsage,
  rejectsTools,
  retryableStatus,
  transcriptTokens,
} from "../agent-context.js";

describe("estimateTokens", () => {
  it("counts about four characters per token", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
  });

  it("treats null and undefined as empty", () => {
    expect(estimateTokens(null)).toBe(0);
    expect(estimateTokens(undefined)).toBe(0);
  });
});

describe("transcriptTokens", () => {
  it("adds a little overhead per message", () => {
    const messages = [{ role: "user", content: "abcd" }];
    expect(transcriptTokens(messages)).toBe(estimateTokens("abcd") + 4);
  });

  it("counts tool calls and images, which are the expensive parts", () => {
    const withImage = [{ role: "user", content: "hi", images: [{ dataUrl: "x".repeat(400) }] }];
    const without = [{ role: "user", content: "hi" }];
    expect(transcriptTokens(withImage)).toBeGreaterThan(transcriptTokens(without) + 90);
  });

  it("survives a missing list", () => {
    expect(transcriptTokens(undefined)).toBe(0);
  });

  it("counts a screenshot as a flat image cost, not by the length of its base64 text", () => {
    const screenshot = { dataUrl: `data:image/png;base64,${"A".repeat(1_400_000)}` };
    const messages = [{ role: "user", content: "see this", images: [screenshot] }];
    expect(transcriptTokens(messages)).toBe(estimateTokens("see this") + IMAGE_TOKENS + 4);
    expect(fitTranscript(messages).dropped).toBe(0);
  });
});

describe("rejectsTools", () => {
  const providerError = (status, body) => Object.assign(new Error(`Provider error ${status}: ${body}`), { status, body });

  it("is true only when the provider refuses the tools themselves", () => {
    expect(rejectsTools(providerError(400, '{"error":"tools is not supported for this model"}'))).toBe(true);
    expect(rejectsTools(providerError(422, "function calling is not enabled"))).toBe(true);
  });

  it("keeps the tools for any other 400, like a context that is too long", () => {
    expect(rejectsTools(providerError(400, "This model's maximum context length is 128000 tokens"))).toBe(false);
    expect(rejectsTools(providerError(500, "tool server crashed"))).toBe(false);
    expect(rejectsTools(new Error("fetch failed"))).toBe(false);
  });
});

describe("answerToolCalls", () => {
  const call = (id) => ({ id, type: "function", function: { name: "run_command", arguments: "{}" } });

  it("answers a call a stopped turn left open, right after its message", () => {
    const messages = [
      { role: "assistant", content: "", tool_calls: [call("a"), call("b")] },
      { role: "tool", tool_call_id: "a", content: "ok" },
      { role: "user", content: "next" },
    ];
    const mended = answerToolCalls(messages);
    expect(mended.map((m) => m.tool_call_id || m.role)).toEqual(["assistant", "a", "b", "user"]);
    expect(mended[2].content).toMatch(/Not run/);
  });

  it("leaves a complete chat as it is", () => {
    const messages = [{ role: "user", content: "hi" }, { role: "assistant", content: "", tool_calls: [call("a")] }, { role: "tool", tool_call_id: "a", content: "ok" }];
    expect(answerToolCalls(messages)).toEqual(messages);
  });
});

describe("fitTranscript", () => {
  const filler = (chars) => "x".repeat(chars);

  it("leaves a small transcript alone", () => {
    const messages = [
      { role: "system", content: "rules" },
      { role: "user", content: "hello" },
    ];
    const fitted = fitTranscript(messages);
    expect(fitted.messages).toBe(messages);
    expect(fitted.dropped).toBe(0);
    expect(fitted.trimmed).toBe(0);
  });

  it("shortens old tool results before dropping anything", () => {
    const messages = [
      { role: "system", content: "rules" },
      { role: "user", content: "start" },
      { role: "tool", name: "read_file", content: filler(120_000) },
      { role: "user", content: "recent" },
    ];
    // keep = 1, so only the last message is protected and the tool result is old.
    const fitted = fitTranscript(messages, 20_000, 1);
    expect(fitted.dropped).toBe(0);
    expect(fitted.trimmed).toBe(1);
    expect(fitted.messages[2].content.length).toBeLessThan(2_000);
    expect(fitted.messages[2].content).toContain("trimmed to fit");
    // The recent tail is untouched.
    expect(fitted.messages[3]).toBe(messages[3]);
  });

  it("never shortens a tool result inside the protected tail", () => {
    const messages = [
      { role: "system", content: "rules" },
      { role: "tool", name: "read_file", content: filler(120_000) },
    ];
    const fitted = fitTranscript(messages, 20_000, 5);
    expect(fitted.trimmed).toBe(0);
  });

  it("drops the oldest turns when trimming is not enough", () => {
    const messages = [
      { role: "system", content: "rules" },
      ...Array.from({ length: 30 }, (_, index) => ({ role: "user", content: `${index} ${filler(2_000)}` })),
    ];
    const fitted = fitTranscript(messages, 5_000, 4);
    expect(fitted.dropped).toBeGreaterThan(0);
    expect(fitted.tokens).toBeLessThanOrEqual(5_000);
    // The system prompt always survives.
    expect(fitted.messages[0]).toEqual(messages[0]);
    // The newest message always survives.
    expect(fitted.messages.at(-1)).toEqual(messages.at(-1));
  });

  it("never leaves a tool result whose assistant message was dropped", () => {
    const messages = [
      { role: "system", content: "rules" },
      { role: "user", content: filler(4_000) },
      { role: "assistant", content: "calling", tool_calls: [{ id: "1" }] },
      { role: "tool", content: filler(4_000), tool_call_id: "1" },
      { role: "user", content: "latest" },
    ];
    const fitted = fitTranscript(messages, 1_500, 1);
    const firstKept = fitted.messages.find((message) => message.role !== "system");
    expect(firstKept.role).not.toBe("tool");
  });

  it("says how much was lost so the UI can tell the user", () => {
    const messages = [
      { role: "system", content: "rules" },
      ...Array.from({ length: 40 }, () => ({ role: "user", content: filler(2_000) })),
    ];
    const fitted = fitTranscript(messages, 2_000, 2);
    expect(fitted.dropped).toBeGreaterThan(0);
    expect(fitted.messages.some((message) => String(message.content).includes("were dropped"))).toBe(true);
  });

  it("uses a budget that leaves room under a 128k window", () => {
    expect(CONTEXT_BUDGET_TOKENS).toBeLessThan(128_000);
    expect(KEEP_RECENT_MESSAGES).toBeGreaterThan(0);
  });
});

describe("priceUsage", () => {
  it("prices a known model", () => {
    // gpt-4o-mini: $0.15 per million prompt, $0.60 per million completion.
    const cost = priceUsage("gpt-4o-mini", { prompt_tokens: 1_000_000, completion_tokens: 1_000_000 });
    expect(cost).toBeCloseTo(0.75, 5);
  });

  it("prefers the longest matching model name", () => {
    const mini = priceUsage("gpt-4o-mini", { prompt_tokens: 1_000_000, completion_tokens: 0 });
    const full = priceUsage("gpt-4o", { prompt_tokens: 1_000_000, completion_tokens: 0 });
    expect(mini).toBeLessThan(full);
  });

  it("returns null for an unknown or free model rather than guessing", () => {
    expect(priceUsage("auto", { prompt_tokens: 100 })).toBeNull();
    expect(priceUsage("", { prompt_tokens: 100 })).toBeNull();
    expect(priceUsage("some-local-model", null)).toBeNull();
  });
});

describe("retry policy", () => {
  it("retries only what can succeed later", () => {
    expect(retryableStatus(429)).toBe(true);
    expect(retryableStatus(500)).toBe(true);
    expect(retryableStatus(503)).toBe(true);
    expect(retryableStatus(400)).toBe(false);
    expect(retryableStatus(401)).toBe(false);
    expect(retryableStatus(404)).toBe(false);
    expect(retryableStatus(422)).toBe(false);
  });

  it("honors a sane Retry-After and otherwise backs off", () => {
    expect(backoffMs(0, "2")).toBe(2_000);
    expect(backoffMs(0, null)).toBe(800);
    expect(backoffMs(1, null)).toBe(1_600);
    expect(backoffMs(2, null)).toBe(3_200);
    // A nonsense header must not make the app wait forever.
    expect(backoffMs(0, "banana")).toBe(800);
    expect(backoffMs(0, "9999")).toBe(30_000);
  });
});
