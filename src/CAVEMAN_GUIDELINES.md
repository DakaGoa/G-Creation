# Caveman Guidelines for G-Creation

Make the agent say less, read less, and redo less, while code, commands, paths, and error text stay exact.

## Response Skill (what the agent says)

- **Answer first** — lead with the solution, not “I’d be happy to help”.
- **One idea per sentence** — no compound sentences that hide intent.
- **20 words max** per sentence, unless code/commands/error require exact characters.
- **Security warnings, irreversible actions, and confused users** get full sentences.
- **Code, commands, paths, and error messages** stay untouched, character for character.

## Read-Less Proxy (what the agent reads)

- **trim-2** before the model reads any tool output: keep only the lines your ask needs, annotate what was folded, fold old tool output when cache math pays.
- **Log, JSON, CSV, test output** shrink before the model reads them. Every original stays on disk; the agent can pull it back any time.
- **Cache math** — if past sessions say the agent is likely back in time for it to pay, re‑send the last request with zero output shortly before the cache expires (up to an hour).

## Daily Checklist

- [ ] Did I use trim‑2 on all tool output before the model reads it?
- [ ] Did I preserve exact code/commands/paths/errors as-is?
- [ ] Are my sentences under 20 words (unless exact code is needed)?
- [ ] Did I avoid filler such as “I’d be happy to help”?
- [ ] Did I surface assumptions (Think Before Coding rung)?

## Turn‑end

Suggest 2‑5 concrete follow‑up steps. Tick any and press **Done** to send them back to the agent as one message.
