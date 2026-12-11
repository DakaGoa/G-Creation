/**
 * Where a sent message sits in the model's transcript: the index of the `nth` (0-based) user entry
 * holding exactly `text`, alone or followed by attached files after a blank line. -1 if there is none.
 * A plain "starts with" would also match a longer earlier message ("fix it again" for "fix it").
 */
export function sentEntryIndex(transcript: { role: string; content?: unknown }[], text: string, nth: number) {
  let seen = -1;
  return transcript.findIndex(
    (entry) =>
      entry.role === "user" &&
      typeof entry.content === "string" &&
      (entry.content === text || entry.content.startsWith(`${text}\n\n`)) &&
      ++seen === nth,
  );
}
