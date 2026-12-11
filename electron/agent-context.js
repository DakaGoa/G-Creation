/**
 * The parts of the agent loop that are pure: how big the transcript is, how to
 * make it fit the model's window, and what a turn cost. Kept free of imports so
 * they can be unit-tested and ported without dragging in the tool layer.
 */

/** Rough token estimate: about 4 characters per token for prose and code. */
export function estimateTokens(text) {
  return Math.ceil(String(text ?? "").length / 4);
}

/** Leave headroom under a 128k window for the reply and the tool definitions. */
export const CONTEXT_BUDGET_TOKENS = 100_000;
/** Never drop the most recent messages: that is where the work is. */
export const KEEP_RECENT_MESSAGES = 10;
/** How much of an old tool result survives, the rest replaced by a note. */
export const TOOL_STUB_CHARS = 1_500;
/** Providers bill an image by its size in pixels (about 1–2k tokens), not by the length of its base64 text. */
export const IMAGE_TOKENS = 1_500;

function messageText(message) {
  if (!message) return "";
  const parts = [typeof message.content === "string" ? message.content : JSON.stringify(message.content ?? "")];
  if (message.name) parts.push(message.name);
  if (Array.isArray(message.tool_calls)) parts.push(JSON.stringify(message.tool_calls));
  return parts.join(" ");
}

/** Estimated tokens of a whole transcript, counting the small per-message overhead. */
export function transcriptTokens(messages) {
  return (Array.isArray(messages) ? messages : []).reduce(
    (sum, message) =>
      sum + estimateTokens(messageText(message)) + (Array.isArray(message?.images) ? message.images.length : 0) * IMAGE_TOKENS + 4,
    0,
  );
}

/**
 * Make a transcript fit the budget, cheapest damage first.
 *
 * 1. Shrink old tool results. They are the bulk of a long session and the least
 *    useful once the work has moved on.
 * 2. Drop the oldest turns, keeping the system prompt and the recent tail. The
 *    cut never leaves a tool result whose assistant message went with it, which
 *    both OpenAI and Gemini reject.
 *
 * Returns the fitted list plus what was lost, so the UI can say so.
 */
export function fitTranscript(
  messages,
  budget = CONTEXT_BUDGET_TOKENS,
  keep = KEEP_RECENT_MESSAGES,
) {
  const list = Array.isArray(messages) ? messages : [];
  const tokens = transcriptTokens(list);
  if (tokens <= budget) return { messages: list, tokens, dropped: 0, trimmed: 0 };

  const system = list.filter((message) => message?.role === "system");
  const rest = list.filter((message) => message?.role !== "system");
  const keepFrom = Math.max(0, rest.length - keep);

  let trimmed = 0;
  const shrunk = rest.map((message, index) => {
    if (index >= keepFrom || message?.role !== "tool") return message;
    const text = typeof message.content === "string" ? message.content : "";
    if (text.length <= TOOL_STUB_CHARS) return message;
    trimmed += 1;
    return {
      ...message,
      content:
        `${text.slice(0, TOOL_STUB_CHARS)}\n… ${text.length - TOOL_STUB_CHARS} characters were trimmed to fit ` +
        "the context window. Read the source again if you need them.",
    };
  });

  const afterTrim = [...system, ...shrunk];
  const trimmedTokens = transcriptTokens(afterTrim);
  if (trimmedTokens <= budget) {
    return { messages: afterTrim, tokens: trimmedTokens, dropped: 0, trimmed };
  }

  let start = keepFrom;
  while (start > 0 && shrunk[start]?.role === "tool") start -= 1;
  const dropped = start;
  const note = {
    role: "user",
    content:
      `[${dropped} earlier messages were dropped to fit the context window. ` +
      "Ask the user before assuming anything they contained.]",
  };
  const fitted = [...system, ...(dropped ? [note] : []), ...shrunk.slice(start)];
  return { messages: fitted, tokens: transcriptTokens(fitted), dropped, trimmed };
}

/**
 * Give every tool call an answer. A call left unanswered (a turn stopped by version 1.0.4
 * or older) makes OpenAI-style providers reject every later message in the chat.
 */
export function answerToolCalls(messages) {
  const list = Array.isArray(messages) ? messages : [];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    out.push(list[i]);
    const calls = Array.isArray(list[i]?.tool_calls) ? list[i].tool_calls : [];
    if (!calls.length) continue;
    // Answers follow their call directly: keep those, then fill the gaps.
    const answered = new Set();
    while (list[i + 1]?.role === "tool") {
      i += 1;
      out.push(list[i]);
      answered.add(list[i].tool_call_id);
    }
    for (const call of calls) {
      if (!answered.has(call.id)) out.push({ role: "tool", tool_call_id: call.id, name: call.function?.name, content: "Not run: the turn was stopped." });
    }
  }
  return out;
}

/** USD per million tokens, [prompt, completion]. Longest name wins. */
const PRICES = {
  "gpt-4o-mini": [0.15, 0.6],
  "gpt-4o": [2.5, 10],
  "gpt-4.1-mini": [0.4, 1.6],
  "gpt-4.1": [2, 8],
  "o3-mini": [1.1, 4.4],
  "claude-3.7-sonnet": [3, 15],
  "claude-3.5-haiku": [0.8, 4],
  "deepseek-chat": [0.27, 1.1],
  "gemini-2.5-flash": [0.3, 2.5],
  "gemini-2.5-pro": [1.25, 10],
  "llama-3.3-70b-versatile": [0.59, 0.79],
  "codestral-latest": [0.3, 0.9],
  "mistral-large-latest": [2, 6],
  "grok-2-latest": [2, 10],
};

/**
 * What a turn cost in USD, or null when the model is unknown or free. A wrong
 * number is worse than none: local gateways and free tiers must show as "—".
 */
export function priceUsage(model, usage) {
  const name = String(model || "").toLowerCase();
  const key = Object.keys(PRICES)
    .filter((candidate) => name.includes(candidate))
    .sort((a, b) => b.length - a.length)[0];
  if (!key) return null;
  const prompt = Number(usage?.prompt_tokens) || 0;
  const completion = Number(usage?.completion_tokens) || 0;
  const [inPrice, outPrice] = PRICES[key];
  return (prompt * inPrice + completion * outPrice) / 1_000_000;
}

/**
 * True when the provider refused the tools themselves. Any other 400 (context too
 * long, a malformed history) must not cost the agent its tools for the rest of the turn.
 */
export function rejectsTools(error) {
  return [400, 422].includes(error?.status) && /tool|function/i.test(String(error?.body ?? ""));
}

/** True when a provider status is worth trying again. */
export function retryableStatus(status) {
  return status === 429 || (status >= 500 && status <= 599);
}

/**
 * How long to wait before the next attempt. Honors Retry-After when the provider
 * sends a sane one; otherwise backs off 0.8s, 1.6s, 3.2s.
 */
export function backoffMs(attempt, retryAfter) {
  const seconds = Number(retryAfter);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(30_000, seconds * 1000);
  return 800 * 2 ** attempt;
}
