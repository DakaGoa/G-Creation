# Electron safeStorage on Windows → Rust (DPAPI)

Sources: https://github.com/electron/electron/blob/v43.3.0/shell/browser/api/electron_api_safe_storage.cc ·
https://github.com/chromium/chromium/blob/main/components/os_crypt/sync/os_crypt_win.cc ·
https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata ·
https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptunprotectdata ·
https://microsoft.github.io/windows-docs-rs/doc/windows/Win32/Security/Cryptography/fn.CryptUnprotectData.html ·
https://github.com/electron/electron/blob/main/docs/api/safe-storage.md

## What this app actually wrote

`package.json` pins `electron ^33.2.0`, and `main.js` calls the **synchronous**
`safeStorage.encryptString`. On Windows that path is Chromium `OSCrypt::EncryptString` →
`EncryptStringWithDPAPI`:

- `CryptProtectData` with plaintext `DATA_BLOB`, a description string, `pOptionalEntropy = null`,
  no prompt, flags `CRYPTPROTECT_AUDIT`.
- **No extra entropy, no app-specific scope.** Default **user scope** (`CRYPTPROTECT_LOCAL_MACHINE`
  is not set).
- Returns the raw DPAPI bytes; `main.js` itself base64-encodes them and prefixes `enc:`.

(Newer Electron (46+) removed the sync API and uses an AES-GCM key guarded by DPAPI, so its
payload is *not* a raw DPAPI blob. That is not what this app's file contains; do not implement
the async format.)

## What the Rust side must do

1. Take the base64 after `enc:`, decode to bytes, pass them unmodified as `pbData`/`cbData`.
2. Call `CryptUnprotectData(&input, null, null, null, null, 0, &out)`.
3. Copy `out.pbData[0..out.cbData]`, then `LocalFree` it.
4. Encrypt with `CryptProtectData(&input, Some(description), null, null, null, CRYPTPROTECT_AUDIT, &out)`
   and base64 + `enc:` the result, so the Electron app can still read keys written by Rust.

Crate: `windows` with feature `Win32_Security_Cryptography`
(`CRYPT_INTEGER_BLOB` = `DATA_BLOB { cbData: u32, pbData: *mut u8 }`). Both calls are `unsafe`;
isolate them in one module with `// SAFETY:` notes (Skill: no unsafe beyond a minimal isolated
use). `plain:<base64>` stays the fallback when DPAPI fails.

## Traps

- Same user **and** same machine. A DPAPI blob is not portable; roaming profiles may decrypt on
  another machine, but do not rely on it.
- Different Windows user → decryption fails: fall back to `plain:` behaviour and treat the key as
  missing (the UI already shows "add a key").
- `CRYPTPROTECT_UI_FORBIDDEN` (0x1) may be added to avoid prompts; Electron's decrypt uses flags 0.
  Use 0 for byte-compat, or 0x1 to guarantee no UI — either decrypts.
- Empty string: keep returning `""` without calling DPAPI, matching `main.js`'s `if (!value) return ""`.
- Never log the secret or pass it to the renderer (ADR-003 + existing `publicSettings`).
