export type DiffLine = { type: "same" | "add" | "remove"; text: string; oldNo?: number; newNo?: number };

const MAX_LINES = 1200;

/** Line diff via LCS. Falls back to a coarse replacement for very large files. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  if (a.length * b.length > 400_000) {
    return [
      ...a.slice(0, MAX_LINES).map((text) => ({ type: "remove" as const, text })),
      ...b.slice(0, MAX_LINES).map((text) => ({ type: "add" as const, text })),
    ];
  }

  const n = a.length;
  const m = b.length;
  const table: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let oldNo = 1;
  let newNo = 1;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: "same", text: a[i], oldNo: oldNo++, newNo: newNo++ });
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      out.push({ type: "remove", text: a[i], oldNo: oldNo++ });
      i++;
    } else {
      out.push({ type: "add", text: b[j], newNo: newNo++ });
      j++;
    }
  }
  while (i < n) out.push({ type: "remove", text: a[i++], oldNo: oldNo++ });
  while (j < m) out.push({ type: "add", text: b[j++], newNo: newNo++ });

  // Collapse long unchanged runs to keep cards compact.
  const compact: DiffLine[] = [];
  let sameRun = 0;
  for (const line of out) {
    if (line.type === "same") {
      sameRun++;
      if (sameRun > 6) {
        sameRun = 0;
        continue;
      }
    } else sameRun = 0;
    compact.push(line);
  }
  return compact.slice(0, MAX_LINES);
}

export function diffStats(before: string, after: string) {
  const lines = diffLines(before, after);
  return {
    added: lines.filter((l) => l.type === "add").length,
    removed: lines.filter((l) => l.type === "remove").length,
  };
}
