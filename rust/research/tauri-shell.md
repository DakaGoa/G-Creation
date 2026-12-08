# Tauri 2 shell notes (primary sources)

Sources: https://v2.tauri.app/reference/config/ · https://v2.tauri.app/develop/window-customization/ ·
https://v2.tauri.app/develop/calling-rust/ · https://v2.tauri.app/develop/calling-frontend/ ·
https://v2.tauri.app/plugin/clipboard/ · https://v2.tauri.app/plugin/dialog/ ·
https://v2.tauri.app/plugin/opener/ · https://v2.tauri.app/reference/cli/ ·
https://docs.rs/tauri/latest/tauri/menu/struct.PredefinedMenuItem.html ·
https://docs.rs/tauri/latest/tauri/menu/trait.ContextMenu.html

## Config shape (v2)

- `app.windows[]`: `decorations: false` (frameless), `minWidth`/`minHeight`, `backgroundColor`,
  `title`, `label`.
- `build.devUrl` (e.g. `http://localhost:1420`) and `build.frontendDist` (`../dist`);
  `beforeDevCommand`/`beforeBuildCommand`.
- `bundle.icon` is an **array** including `.ico` for Windows.
- macOS `titleBarStyle` has no `"hidden"`; `Overlay`/`Transparent` need decorations on, so
  traffic-light positioning is incompatible with `decorations: false`. Out of scope (ADR-005).
- No v1 `tauri` object; everything moved under `app`/`build`/`bundle`.

## IPC

- `#[tauri::command]` + `Builder::invoke_handler(tauri::generate_handler![...])`; JS
  `invoke("name", {argName})`; JS camelCase maps to Rust snake_case **arguments**, command
  names are literal. `Result<T, E>` resolves/rejects the promise.
- Rust → JS: `app.emit("event", payload)` (`tauri::Emitter`); JS `listen(name, cb)` resolves
  to an `unlisten` function — wrap it so the current `onX: (handler) => () => void` bridge
  signature keeps working.

## Menus

- `window.popup_menu(&menu)` shows a native context menu at the cursor (also
  `popup_menu_at`); JS `Menu.popup(at?, window?)`. DOM `contextmenu` + `preventDefault()`
  replaces the WebView menu — this is the Tauri equivalent of the `lastFileMenuAt` guard.
- `PredefinedMenuItem` Undo/Redo are **macOS-only**; Cut/Copy/Paste/SelectAll are
  cross-platform. On Windows the existing menu's Undo/Redo entries were Electron roles; in
  Tauri they must be app commands or omitted.

## Plugins (v2)

| Need | Crate | JS package |
| --- | --- | --- |
| Clipboard write | `tauri-plugin-clipboard-manager` | `@tauri-apps/plugin-clipboard-manager` |
| Open/save dialogs | `tauri-plugin-dialog` | `@tauri-apps/plugin-dialog` |
| Open URL / reveal in Explorer | `tauri-plugin-opener` (`openUrl`, `revealItemInDir`) | `@tauri-apps/plugin-opener` |

Each needs a capability permission entry.

## Data dir

Default is `%APPDATA%\<identifier>` (identifier, not productName). To keep today's folder:

```json
{ "app": { "appDirectoriesOverride": { "data": "$DATA/G-Creation" } } }
```

`$DATA` = Roaming AppData; `$APPDATA` means Tauri's app dir and may not be used as the
override root. (ADR-003 requires this exact folder.)

## Packaging

- Windows x64: target `x86_64-pc-windows-msvc`, `bundle.targets: ["nsis"]`.
- `mpn tauri build --no-bundle` produces the raw exe — Tauri does not officially support a
  "portable" mode, so the portable artifact is the unbundled exe, not an NSIS variant.
- No `artifactName` in the v2 schema; `productName` names bundles, `mainBinaryName` names the
  exe. NSIS default filename uses productName/version/arch.
- Unsigned: leave certificate/thumbprint/signCommand unset.

## Traps

- `titleBarStyle: "hidden"` is invalid.
- Undo/Redo predefined items do nothing on Windows.
- Dropping a `JoinHandle` does not stop a task (agent cancellation uses `CancellationToken`).
- Re-verify embedded axum + `decorations: false` on the exact Tauri version; no primary-source
  claim of a limitation, but open issues exist for frameless sizing and NVDA.
