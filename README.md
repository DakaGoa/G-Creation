# G-Creation

A desktop AI coding agent for Windows. Open a project folder, say what you want, and the agent reads files,
edits code and runs commands for you. It asks before it changes a file or runs a command.

![G-Creation with a finished task and suggested next steps](docs/screenshots/workspace-dark.png)

## Download

Get the latest version from [Releases](https://github.com/DakaGoa/G-Creation/releases/latest):

- **`G-Creation-Setup-<version>.exe`**: the installer. Installed copies check GitHub every few hours and download a new
  release in the background. They then ask once: restart now, or install when you close G-Creation.
- **`G-Creation-Portable-<version>.exe`**: runs without installing. It does not update itself.

The app is not code-signed yet, so Windows SmartScreen may warn you. Choose **More info → Run anyway**.

## What it does

- **Any model provider.** OpenAI, Google Gemini, OpenRouter, Groq, DeepSeek, Mistral, xAI, or a local model
  through Ollama or LM Studio. Your API key is stored encrypted on your PC.
- **Real work in your project.** Read, write and edit files, search the code, fetch web pages, and run commands,
  including long-running ones such as a dev server.
- **You stay in control.** File changes, commands and web page fetches wait for your approval, unless you turn on
  auto-accept. The approval card shows the change before you approve it. **Allow this site** lets the agent fetch
  pages from that site without asking again; remove sites in **Settings → General → Allowed sites**. While the window
  is in the background, Windows shows a notification when the agent needs you or is done.
- **Trusted folders.** The agent's file tools stay inside the open project. To let it also work in other folders,
  such as a shared library, add them in **Settings → General → Trusted folders**.
- **Undo a turn.** Before the agent changes a file, it keeps a copy. **Undo changes** under a reply puts the files back.
  In a git project, it also undoes what the agent's commands changed, except files git ignores (such as
  `node_modules`). Your commits, branches and staged changes are left alone. When a turn changed several files,
  each file has its own undo button, so you can keep the rest.
- **Project instructions.** If the project has an `AGENTS.md` or `CLAUDE.md` in its root folder, the agent reads it
  and follows it. Only open projects you trust: whoever wrote that file can tell the agent what to do.
- **Check after each turn.** Set a command per project in **Settings → General → Check after each turn**, such as
  `npm test`. When the agent finishes a turn that changed something, the command runs. If it fails, the agent gets
  the output and one chance to fix it.
- **Edit and run again.** Hover over one of your messages and press the pencil. The edited message runs as a new chat
  from that point; the original chat stays as it is. Files changed after that message are not undone.
- **Drag and drop.** Drop a folder on the window to open it as a project. Drop files to attach them; pictures are
  attached as images.
- **Stays in the tray.** Closing the window hides it to the tray, so running turns and phone access keep going. Quit
  from the tray icon, or turn this off in **Settings → General**.
- **Quick ask.** **Ctrl+Alt+Space** from any app brings G-Creation to the front with a new chat in your last
  project. Change or turn off the shortcut in **Settings → General**.
- **Taskbar.** The taskbar button shows a moving bar while the agent works, and turns yellow and flashes when it waits
  for your approval.
- **Open in VS Code or a terminal.** Buttons in the file panel open the file in VS Code (click a line number to jump
  to that line) or a terminal in the project. Right-click a file for the same options.
- **Next steps.** When the agent finishes, it suggests a few follow-up tasks as checkboxes. Tick any number of them
  and press **Done**: they go back to the agent as one message, and it starts on them.
- **Skills.** Reusable instructions the agent loads when the work matches. About 175 skills come built in (see
  below). Add your own in `.g-creation/skills/<name>/SKILL.md` or `.claude/skills/` in your project. Turn any skill
  off in **Settings → Skills**.
- **MCP servers.** Connect Model Context Protocol servers to give the agent more tools. Presets include
  21st.dev Magic for UI components.
- **Themes.** Dark, light, and cream with an orange accent, or follow Windows. **Settings → Appearance**.
- **Mods.** Make the app look like anything, even 3D. See [Mods](#mods) below.
- **GitHub.** Sign in, clone repositories, pull and push.
- **Images.** Paste, drop or attach screenshots for models that can see.

| Cream theme | Built-in skills |
| --- | --- |
| ![Cream theme with orange accent](docs/screenshots/workspace-cream.png) | ![Settings, Skills page](docs/screenshots/settings-skills.png) |
| **Trusted folders** | **Appearance** |
| ![Settings, General page with a trusted folder](docs/screenshots/settings-trusted-folders.png) | ![Settings, Appearance page](docs/screenshots/settings-appearance-cream.png) |

## Mods

A mod changes how G-Creation looks. It is a folder in `%APPDATA%\G-Creation\mods` with a `mod.json` and up to two
parts:

- `theme.css` restyles the whole app.
- `background.html` is a live scene behind the app: canvas, WebGL, three.js. It runs sandboxed, with no access to
  the app, your files or commands, and gets the theme, the accent, the pointer and whether the agent is working.

You don't have to write one yourself. In **Settings → Mods**, describe the look you want and press **Build with the
agent**: it uses the built-in `g-creation-mods` skill and writes the mod into your mods folder. Turn mods on and off
on the same page. Edits show up live while a mod is on. To use someone else's mod, press **Install from zip…** or
paste a link to a `.zip` or a GitHub repository; it stays off until you turn it on. The app ships one example, **Nebula**: glass panels over a 3D
galaxy that turns toward your pointer and speeds up while the agent works.

| Nebula mod | Settings → Mods |
| --- | --- |
| ![Glass panels over a 3D galaxy](docs/screenshots/workspace-nebula.png) | ![Settings, Mods page](docs/screenshots/settings-mods.png) |

A mod's styles can restyle anything, including the approval buttons, so only turn on mods you trust.

## Built-in skills

G-Creation ships with its own `g-creation-mods` skill and with skills from these open-source collections. Each skill folder keeps its license file, and
`THIRD_PARTY_NOTICES.md` in the app's `resources\skills` folder lists every source. The exact commits are pinned
in [`skills/sources.json`](skills/sources.json).

| Source | License | Skills |
| --- | --- | --- |
| [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | MIT | Engineering workflow: specs, planning, TDD, review, shipping |
| [anthropics/skills](https://github.com/anthropics/skills) | Apache-2.0 | pdf, webapp-testing, mcp-builder, canvas-design, theme-factory |
| [anthropics/knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins) | Apache-2.0 | Design critique, research, handoff, UX copy |
| [obra/superpowers](https://github.com/obra/superpowers) | MIT | systematic-debugging, using-superpowers |
| [Owl-Listener/designer-skills](https://github.com/Owl-Listener/designer-skills) | MIT | UX research, design systems, interaction and visual design |
| [ehmo/platform-design-skills](https://github.com/ehmo/platform-design-skills) | MIT | iOS, Android, macOS, web and other platform guidelines |
| [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | MIT | ui-ux-pro-max |
| [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) | MIT | taste-skill (design-taste-frontend) |
| [emilkowalski/skills](https://github.com/emilkowalski/skills) | MIT | animate, apple-design |
| [vercel-labs/skills](https://github.com/vercel-labs/skills) | MIT | find-skills |
| [zarazhangrui/frontend-slides](https://github.com/zarazhangrui/frontend-slides) | MIT | frontend-slides |
| [ConardLi/garden-skills](https://github.com/ConardLi/garden-skills) | MIT | web-design-engineer |
| [MengTo/Skills](https://github.com/MengTo/Skills) | MIT | build-awwwards-quality-sites |
| [supabase/agent-skills](https://github.com/supabase/agent-skills) | MIT | supabase-postgres-best-practices |
| [conorluddy/ios-simulator-skill](https://github.com/conorluddy/ios-simulator-skill) | MIT | ios-simulator-skill |
| [sanjay3290/ai-skills](https://github.com/sanjay3290/ai-skills) | Apache-2.0 | deep-research |
| [ugurozpinar/agent-ready](https://github.com/ugurozpinar/agent-ready) | MIT | agent-ready |
| [trailofbits/skills](https://github.com/trailofbits/skills) | CC-BY-SA-4.0 | modern-python |
| [getsentry/skills](https://github.com/getsentry/skills) | Apache-2.0 | find-bugs |
| [cloudflare/skills](https://github.com/cloudflare/skills) | Apache-2.0 | agents-sdk |
| [phone-harness/phone-harness](https://github.com/phone-harness/phone-harness) | MIT | phone-harness |

Not included, because their license does not allow it or they are not skills: vercel-labs web-design-guidelines,
NanoBanana-PPT-Skills and better-auth (no license), loki-mode (Business Source License), and ibelick/ui-skills
(a website). 21st.dev is an MCP server, so it is a preset in **Settings → MCP servers** instead.

The agent sees each skill's name and a one-line description, and loads the full instructions only when it uses one.
With all skills on, that list adds about 8,000 tokens to each request. Turn off the ones you don't need to save tokens.

## Use it from your phone

There is no app to install from a store: your PC serves a phone page, and you add it to your home screen.

1. Install [Tailscale](https://tailscale.com/download) on the PC and on the phone, signed in to the same account.
2. In G-Creation, open **Settings → Remote access** and turn on **Phone & remote access**.
3. On the phone, open the address shown there (or scan the QR code) and enter the pairing code once.
4. Add it to your home screen:
   - **Android (Chrome):** menu **⋮ → Add to Home screen**.
   - **iPhone (Safari):** **Share → Add to Home Screen**.

A paired phone can do everything the desktop app can, including running commands on your PC. By default the
phone page is only reachable over Tailscale, which encrypts the traffic. **Also allow the local network** makes it
reachable on your Wi-Fi without encryption, so only use that on a network you trust. A paired phone stays paired
when the app restarts, until it goes unused for 30 days. **New code** replaces the pairing code and unpairs every
phone.

## Build from source

You need Windows, Git and Node.js 22 or newer.

```powershell
npm ci
npm run skills     # download the built-in skills into bundled-skills/
npm start          # build the interface, then open the app
npm test           # run the tests
npm run package    # fetch skills, build, and make the installer and portable app in release/
```

The built-in skills are not stored in this repository. `npm run skills` downloads them from the commits pinned in
`skills/sources.json`, about 50 MB. `npm run dev` shows the interface alone in a browser, with a simulated agent and
demo data.

## Releasing

1. Raise `version` in `package.json` and commit.
2. Push a tag with the same version, for example `git tag v1.0.2` and `git push origin v1.0.2`.
3. GitHub Actions builds the installer and the portable app and puts them in a draft release.
4. Publish the draft. Installed copies only see published releases.

## Where your data is kept

Everything stays on your PC, in `%APPDATA%\G-Creation`:

- `g-creation.json`: settings, projects and paired phones (a hash of each phone's key, never the key itself)
- `sessions\`: one file per conversation
- `images\`: pasted images, stored once each
- `checkpoints\`: the file copies that **Undo changes** uses
- `mods\`: your mods
