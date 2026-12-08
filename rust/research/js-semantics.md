# JavaScript semantics vs Rust

Sources: https://docs.rs/regex/latest/regex · https://docs.rs/regress/latest/regress ·
https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions/Character_classes ·
https://tc39.es/ecma262/2026/multipage/ecmascript-language-lexical-grammar.html ·
https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/localeCompare ·
https://doc.rust-lang.org/std/path/struct.Path.html · https://nodejs.org/api/path.html ·
https://nodejs.org/api/buffer.html · https://tc39.es/ecma262/2025/multipage/structured-data.html ·
https://html.spec.whatwg.org/multipage/parsing.html · https://doc.rust-lang.org/std/fmt/

## 1. User-supplied regex (`search_text`, `grep`)

`tools.js` builds `new RegExp(pattern, "i")` from the model/user. Rust `regex` lacks
lookaround and backreferences, and its `\w \b \d \s` are Unicode-aware while JS's are ASCII
(plus case-folded ASCII under `i`). Concretely: `/caf\b/` matches `"café"` in JS, not in Rust.

Recommendation: `regress` (ES2018: lookbehind, backreferences, `u` semantics, backtracking)
for this one user-facing pattern; keep `regex` for the app's own static patterns. Compile
errors must surface as `Invalid pattern: …` exactly like the original, not "0 matches".

Internal patterns to port carefully: `\s+` in `titleFrom` (JS `\s` includes U+FEFF, excludes
U+0085), `[^\w\- ]+` in the export filename, `^models\/`, and `.*` in `htmlToText` (JS `.`
excludes `\r`, U+2028, U+2029; Rust `.` excludes only `\n`).

## 2. Sorting (`localeCompare`)

`listDir` sorts `Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name)`
and `provider:models` sorts via `localeCompare`. That is ICU collation in the **host locale**, so
`"a" < "Z"` is false and accents fold next to base letters. Rust `Ord` is code-point order.

Recommendation: for directory entries use the directory flag first, then
`to_lowercase()` (or `to_ascii_lowercase()` if we decide ASCII-only) with the original string as
tiebreak, and record the divergence in ADR-004 noise if needed. If exact parity matters, use
`icu_collator` with an explicitly pinned locale on **both** sides; the default locale is machine
state, not app state.

## 3. Line splitting

`text.split(/\r?\n/)` keeps a trailing empty field (`"a\n"` → `["a",""]`) and maps `""` to
`[""]`; Rust `lines()` drops both. Port literally:

```rust
fn js_split_lines(s: &str) -> Vec<&str> {
    s.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect()
}
```

This affects `readFile` line numbering, `editFile` occurrence counts and `grep` line numbers.

## 4. Paths

- `path.normalize` collapses separators, converts `/`→`\`, resolves `.`/`..`, keeps a trailing
  separator; empty → `"."`. Rust `std::path` does no lexical `..` resolution.
- The escape guard `full !== base && !full.startsWith(base + path.sep)` becomes component-wise
  `cand.starts_with(&base)` in Rust — that is already stricter (no `uploads-old` vs `uploads`
  bug) and needs no separator hack.
- Windows NTFS is case-insensitive but `Path` comparison is exact: `C:\Base\x` vs `c:\base\x`.
  Canonicalize both sides (as `safePath` effectively does via `path.resolve`), and reject
  absolute/`..` input before canonicalizing so the error text stays `Path escapes the project: <rel>`.
- `path.posix.join("", name)` / `rel.replace(/\\/g,"/")`: keep forward slashes in `FileNode.path`
  — the renderer depends on it.

## 5. Bytes and code points

- `Buffer.byteLength(s, "utf8") == s.len()` (UTF-8 bytes) — used for `bytes` in write results and
  `Content-Length`. JS `.length` is UTF-16 units; never substitute it.
- `String.fromCodePoint` accepts lone surrogates; Rust `char::from_u32` returns `None`. HTML
  numeric references must map surrogates, 0 and >0x10FFFF to U+FFFD (HTML parsing spec), which
  is what `decodeEntities` effectively produces.
- `padStart(6)` for line numbers → `format!("{n:0>6}")` for ASCII digits.

## 6. JSON

- `JSON.stringify` key order: integer-like keys ascending first, then insertion order.
  `serde_json` is a `BTreeMap` (lexicographic) unless `preserve_order`. The settings file is
  round-tripped, not diffed byte-for-byte by the UI, but ADR-004 requires the original to keep
  reading it: key order does not affect that, so plain `serde_json` is acceptable — except
  `providerKeys`/`customProviders` order is preserved by `IndexMap` to keep diffs readable.
- Number text differs: JS prints `1` for `1.0` and `1e+21` for 1e21, serde_json prints `1.0` and
  `1e21`. Stored timestamps are integers; keep them `i64`/`u64` so this never surfaces.
