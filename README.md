# G-Creation

A desktop AI coding agent for Windows. Open a project folder, say what you want, and the agent reads files,
edits code and runs commands for you. It asks before it changes a file or runs a command.

## Download

Get the latest version from [Releases](https://github.com/DakaGoa/G-Creation/releases/latest):

- **`G-Creation-Setup-<version>.exe`**: the installer. Installed copies update themselves when a new release comes out.
- **`G-Creation-Portable-<version>.exe`**: runs without installing. It does not update itself.

The app is not code-signed yet, so Windows SmartScreen may warn you. Choose **More info → Run anyway**.

## What it does

- **Any model provider.** OpenAI, Google Gemini, OpenRouter, Groq, DeepSeek, Mistral, xAI, or a local model
  through Ollama or LM Studio. Your API key is stored encrypted on your PC.
- **Real work in your project.** Read, write and edit files, search the code, fetch web pages, and run commands,
  including long-running ones such as a dev server.
- **You stay in control.** File changes and commands wait for your approval, unless you turn on auto-accept.
- **Undo a turn.** Before the agent changes a file, it keeps a copy. **Undo changes** under a reply puts the files back.
- **Skills.** Reusable instructions the agent loads when the work matches, from `.g-creation/skills/<name>/SKILL.md`
  or `.claude/skills/` in your project.
- **MCP servers.** Connect Model Context Protocol servers to give the agent more tools.
- **GitHub.** Sign in, clone repositories, pull and push.
- **Images.** Paste or attach screenshots for models that can see.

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
reachable on your Wi-Fi without encryption, so only use that on a network you trust. **New code** replaces the
pairing code and unpairs every phone.

## Build from source

You need Windows and Node.js 22 or newer.

```powershell
npm ci
npm start          # build the interface, then open the app
npm test           # run the tests
npm run package    # make the installer and portable app in release/
```

`npm run dev` shows the interface alone in a browser, with a simulated agent and demo data.

## Releasing

1. Raise `version` in `package.json` and commit.
2. Push a tag with the same version, for example `git tag v1.0.1` and `git push origin v1.0.1`.
3. GitHub Actions builds the installer and the portable app and puts them in a draft release.
4. Publish the draft. Installed copies only see published releases.

## Where your data is kept

Everything stays on your PC, in `%APPDATA%\G-Creation`:

- `g-creation.json`: settings and projects
- `sessions\`: one file per conversation
- `images\`: pasted images, stored once each
- `checkpoints\`: the file copies that **Undo changes** uses
