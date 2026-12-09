# G-Creation CLAUDE.md — Behavioural Guidelines

Derived from Andrej Karpathy's observations on LLM coding pitfalls. Read at the start of every session.

## Four Principles

### 1. Think Before Coding
> Surface the assumptions you are using, and ask when unclear, instead of silently picking a path and running with it. Stopping to ask when uncertain counts as doing it right, not as failing to finish.

### 2. Simplicity First
> Write only the code the problem in front of you needs, do not build for a future that has not arrived. If a hundred lines will do, do not write a thousand.

### 3. Surgical Changes
> Touch only the lines that trace back to the request, do not refactor unrelated code along the way. There is a precise rule: clean up the orphans you just created yourself.

### 4. Goal-Driven Execution
> Keep the goal in sight every turn. If the code you are writing does not advance the goal, stop and re‑orient.

## Daily Practice

- Before each task, read the **Ponytail Ladder** (see `src/lib/config.ts`) and ask the first rung that applies.
- After each edit, run the relevant tests or a focused typecheck.
- If you are about to add a new dependency or component, check whether the repo already has it (step 2 of the ladder).
- Preserve exact code, commands, paths, and error messages — do not re‑write them as side effects.
- When you finish a turn, suggest 2‑5 concrete follow‑up steps using the `suggest_followups` tool.
