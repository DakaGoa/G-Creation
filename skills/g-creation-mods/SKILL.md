---
name: g-creation-mods
description: Build or change a G-Creation mod, a theme that restyles the whole app with CSS and can add a live background scene in HTML and JavaScript, including 3D with WebGL or three.js. Use when the user asks for a new look, theme, skin, background, animated or 3D interface for G-Creation itself.
---

# Building G-Creation mods

A mod changes how G-Creation looks. It cannot change what the app does.

## Where mods live

Each mod is one folder inside the user's mods folder. On Windows that is `%APPDATA%\G-Creation\mods`. It is always in your trusted folders: look for the one ending in `G-Creation\mods`. Writing there still needs the user's approval, like any write.

```
mods/
  my-mod/
    mod.json          required
    theme.css         restyles the app (optional)
    background.html   full-window scene behind the app (optional)
    ...               any images, fonts, scripts the two files use
```

A mod needs `theme.css`, `background.html`, or both. Use a short lowercase folder name with dashes. Never edit the built-in Nebula mod; copy it into a new folder if you want to start from it.

`mod.json`:

```json
{
  "name": "Neon Grid",
  "description": "One sentence the user sees in Settings → Mods.",
  "version": "1.0.0",
  "author": "G-Creation agent",
  "css": "theme.css",
  "background": "background.html"
}
```

`css` and `background` are optional and default to `theme.css` and `background.html` when those files exist. All paths are relative to the mod folder.

## theme.css

The stylesheet loads after the app's own styles. The app's themes set their variables on `html[data-theme=…][data-accent=…]`, so put your variables on `html[data-theme][data-accent]`: that selector wins for every theme and accent.

```css
html[data-theme][data-accent] {
  color-scheme: dark;          /* "light" for light mods: native checkboxes and scrollbars follow it */
  --bg: #0a0b0e;               /* window background */
  --bg-elevated: #101216;      /* menus, popovers */
  --panel: #0d0f13;            /* sidebar, panels */
  --panel-2: #12151a;
  --panel-3: #171b21;
  --hover: rgba(255, 255, 255, 0.045);
  --active: rgba(255, 255, 255, 0.075);
  --border: rgba(255, 255, 255, 0.075);
  --border-strong: rgba(255, 255, 255, 0.14);
  --text: #e9ebf1;
  --text-soft: #b9bfcc;
  --text-muted: #8b93a3;
  --text-faint: #626a79;
  --accent: #8b7cff;           /* buttons, links, focus */
  --accent-2: #5ad1e6;
  --accent-soft: rgba(139, 124, 255, 0.13);
  --accent-line: rgba(139, 124, 255, 0.35);
  --accent-contrast: #0b0716;  /* text on accent buttons */
  --ok: #4ade80;
  --warn: #f0b45f;
  --error: #f87171;
  --info: #67c8f5;
  --radius-sm: 7px;
  --radius: 11px;
  --radius-lg: 16px;
  --shadow: 0 18px 48px rgba(0, 0, 0, 0.45), 0 2px 8px rgba(0, 0, 0, 0.35);
  --font-sans: "Inter", "Segoe UI", system-ui, sans-serif;
  --font-mono: "JetBrains Mono", "Cascadia Code", Consolas, monospace;
}
```

Change variables first; most looks need nothing else. Then style parts of the window by class:

| Class | Part |
| --- | --- |
| `.app` | the whole window, above the scene |
| `.titlebar`, `.statusbar` | top and bottom bars |
| `.sidebar` | projects and sessions on the left |
| `.workspace`, `.tabbar` | the middle area and its tabs |
| `.right-panel` | files, changes and terminal on the right |
| `.timeline` | the conversation |
| `.user-bubble`, `.assistant-body` | the user's messages, the agent's replies |
| `.tool-card`, `.code-block` | tool calls, code |
| `.followups` | suggested next steps after a run |
| `.composer`, `.composer-dock` | the message box and the strip around it |
| `.settings-modal`, `.modal-backdrop` | settings and other dialogs |
| `.palette`, `.toast` | command palette, notifications |
| `.btn.primary` | main buttons |

Some built-in rules only apply to one theme, such as `[data-theme="light"] .tool-body`. If a rule of yours does not take, prefix it with `html[data-theme]`.

Custom fonts: put the file in the mod folder and use `@font-face { src: url("font.woff2"); }`. Images work the same way with `url("…")`.

### Showing a scene through the app

The app paints solid panels over the scene. For a background to show, make the variables translucent and blur what is behind the panels:

```css
html[data-theme][data-accent] {
  --bg: rgba(5, 6, 16, 0.28);
  --panel: rgba(9, 11, 26, 0.5);
  --panel-2: rgba(20, 22, 48, 0.55);
  --bg-elevated: rgba(16, 18, 40, 0.86); /* menus stay nearly solid */
}
.titlebar, .sidebar, .right-panel, .statusbar, .tabbar, .composer,
.settings-modal, .palette, .toast {
  backdrop-filter: blur(16px) saturate(150%);
}
```

Keep text readable: check `--text` and `--text-muted` against the busiest part of the scene, and keep panels at least about 0.45 opaque.

## background.html

A complete HTML page drawn full-window behind the app. It runs in a sandboxed frame with scripts only: no access to the app, its files or the user's data, no pop-ups, no forms. The frame does not receive clicks or keys. Load everything with relative paths from the mod folder.

G-Creation sends the page messages:

```js
addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || msg.source !== "g-creation") return;
  if (msg.type === "state") {
    // msg.theme: "dark" | "light" | "paper" | "cream" | "nebula" | "solar"; msg.accent: a CSS color, usually "#rrggbb";
    // msg.busy: true while the agent is working
  }
  if (msg.type === "pointer") {
    // msg.x, msg.y: the pointer over the window, 0..1 from the top left
  }
});
```

`state` arrives when the scene loads and whenever the theme, accent or busy state changes. `pointer` arrives as the pointer moves. Ease toward new values rather than jumping.

### 3D

- Plain WebGL needs no files and loads instantly. The built-in Nebula mod (`mods/nebula/background.html` in the app's resources) draws a 20,000-star galaxy in about 150 lines.
- three.js: save `three.module.js` (from `node_modules/three/build/` of any project that has it, or downloaded) into the mod folder and load it as a module with a relative path:

  ```html
  <script type="module">
    import * as THREE from "./three.module.js";
  </script>
  ```

  A CDN URL also works but needs internet each time the app starts.
- Canvas 2D, CSS animation, SVG and video files work too.

### Keep it light

The scene runs all the time behind the user's work.

- Cap the pixel ratio: `Math.min(devicePixelRatio, 1.5)`, and resize the canvas on `resize`.
- Ask for `powerPreference: "low-power"`.
- Animate with `requestAnimationFrame` and a time step, never a busy loop.
- Respect `matchMedia("(prefers-reduced-motion: reduce)")`: draw a still frame or move very slowly.
- Give `body` a CSS background that looks right on its own, in case WebGL is unavailable.

## Rules

- Never hide, cover or shrink `.approval` and `.approval-actions`, the buttons the user needs to approve your actions. Never make text unreadable or controls invisible.
- Only write inside the mod's own folder.
- `theme.css` is styles only. Scripts run only inside the scene.

## Finishing

1. Write `mod.json` and the files.
2. Tell the user the mod's name and that they can turn it on in Settings → Mods. Only one scene shows at a time; any number of styles can be on.
3. Once it is on, edits show up live: saving `theme.css` restyles the app, saving any other file reloads the scene. Iterate with the user from there.
