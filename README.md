# OpenCode Computer Use for macOS

Local macOS fork of [OpenCode Computer Use for Windows](https://github.com/datuloar/open-code-computer-use-win). The Windows instructions below apply only to Windows.

## Mac quick start

On the configured Mac, open **OpenCode Mac.command** or run `./mac-opencode` in your working directory using the absolute path to the launcher. It uses the adjacent OpenCode installation or an existing opencode on PATH and adds the computer MCP server for that invocation. It does not edit global settings. A model provider is needed for real prompts. Tool results including window contents can be sent to that provider.

For a fresh Git checkout on another Mac, install Node 18+, OpenCode and Swift. On macOS 14.2 or newer build the three helpers with `bash backends/macos/build-tools.sh`. If Mac Window Control is missing, run `bash backends/macos/build.sh`, copy the resulting app into /Applications and enable it in Accessibility. Replacing a signed build can invalidate existing approvals. Do not rebuild the app on a configured machine unless necessary.

Use `./mac-opencode mcp list` to check the connection. For native plugin loading, use opencode/plugin.js with Node on PATH instead of the wrapper. See [Mac tools](opencode/MAC.md). A separate panel requires approval after a five-second countdown for every write. Cancel with the button or Esc. Timeout is 45 seconds. Check the outcome after every action. Buttons without titles are intentionally unavailable. Use [window capture and Apple Vision](docs/MAC_VISION.md), [disposable browser sessions](docs/MAC_BROWSER.md) and [Unity Bridge](docs/MAC_UNITY.md) through the same MCP server. Open **Mac Permissions.command** in the same launching context to request optional screen recording and event posting rights. Granting these to a terminal also grants access to other processes it launches. Neither is needed for the browser or Unity Bridge. Verify permissions with the vision and input status actions.

Experimental input supports click, drag and selected keys on a single visible inactive window. AppKit or the target can ignore an event, activate the application or direct a key to its focused control. Verify after each attempt. The helper never switches to global mouse or keyboard injection. Do not use it on sensitive windows. Desktop writes and active browser steps require a local approval. Use session open to create up to six additional logical sessions per server, and session close when finished. Sessions isolate references, browser profiles and cancellation, but share the local user account and one approval panel. Locks apply within one server process.

Run `node test/mac-smoke.mjs` with a local model fixture and `node test/mac-web-flow.mjs` for a local search and navigation scenario. For native applications, open a disposable document in a separate inactive test process. Run `node test/mac-check.mjs PID` and `node test/mac-parallel.mjs PID` with its numeric PID. The Accessibility backend reads every exposed window of that process. A verified edit checks the field value only. Check disk persistence separately. On macOS run the upstream suite with a canonical temporary path using `TMPDIR="$(cd "$TMPDIR" && pwd -P)" node test/run.mjs`.

---

# OpenCode Computer Use for Windows

[![Windows checks](https://github.com/datuloar/open-code-computer-use-win/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/datuloar/open-code-computer-use-win/actions/workflows/ci.yml)
[![GitHub release](https://img.shields.io/github/v/release/datuloar/open-code-computer-use-win?label=release)](https://github.com/datuloar/open-code-computer-use-win/releases/latest)
[![MIT license](https://img.shields.io/badge/license-MIT-555555)](LICENSE)

A Windows MCP server, native OpenCode plugin and CLI for desktop automation.
**Keep typing in one app while OpenCode works in another.** The agent can inspect a covered
window, edit fields, activate controls and verify the result without sending global input.
For web tasks you can [share one signed-in Chrome or Edge tab](#use-a-signed-in-tab)
or [open an isolated browser](#browse-without-taking-the-desktop).

[Download the latest release](https://github.com/datuloar/open-code-computer-use-win/releases/latest) ·
[Russian guide](https://github.com/datuloar/open-code-computer-use-win/blob/main/docs/README.ru.md) ·
[Agent setup](docs/AGENT_SETUP.md) · [Diagnostics](docs/INSTALL.md#confirm-the-connection) · [MCP examples](docs/BACKGROUND.md) · [llms.txt](llms.txt)

![Two moving cursors labelled A in Edge and B in Chrome paint a sunset together on one canvas.](docs/browser-paint.gif)

**Two agents paint together.** This animation follows 24 recorded strokes from two
scripted browser sessions. [Run the demo](#two-agents-on-one-canvas) ·
[See six sessions on one bar](#run-independent-web-tasks-together)

> **Try this in OpenCode**
> In the inactive Draft editor, append “Reviewed” to the Notes field. Keep my current
> window focused. Read the field back and stop. If background input fails, tell me.

For native apps, keep the target open on the primary monitor. It can be completely covered.
Work in another process. Minimized windows, games and elevated apps may be unavailable.
An app can still open a dialog or request focus.

## Install

Use native Windows PowerShell 5.1, Node.js 18+ and OpenCode with a tool-capable model.
No npm install, driver, administrator account or .NET SDK is required for ordinary apps.

**Choose how much control to give OpenCode.**

| Installer option | What the agent gets |
|---|---|
| `-Mode BackgroundOnly` | Three MCP tools. List windows, operate background targets and stop control. |
| `-Mode Both` | Background tools plus foreground control, OCR, screenshots, pointing and keyboard input. Default for new installs. |

Extract the versioned ZIP from [Releases](https://github.com/datuloar/open-code-computer-use-win/releases/latest)
into a permanent folder and open PowerShell there. For a Git checkout, start with these two lines.

```powershell
git clone https://github.com/datuloar/open-code-computer-use-win.git
Set-Location open-code-computer-use-win
```

Run the installer from that folder. This example keeps the mouse and keyboard available to you.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-opencode.ps1 -Mode BackgroundOnly
node src/doctor.js
opencode mcp list
opencode debug skill
```

Restart OpenCode. Look for the connected `computer` server. The installer provides two skills.

| What you need | Skill | Example request |
|---|---|---|
| Verify or repair your setup | [opencode-computer-use-setup](opencode/skills/opencode-computer-use-setup/SKILL.md) | Check the computer server and Edge tab support. Report missing steps without changing settings. |
| Work in an app | [opencode-computer-use](opencode/SKILL.md) | List windows without clicking or typing. |

For signed-in tabs run `node src/doctor.js --tabs` from this folder. It checks the optional
Windows host registration. [Browser activation](#use-a-signed-in-tab) is a separate step.

The installer backs up changes, preserves your model and other MCP servers, and uses the files
in this folder. Rerun it with `-Mode Both` to enable foreground tools. Omitting `-Mode` preserves
an existing choice. See [update, removal and troubleshooting](docs/INSTALL.md).

<details>
<summary><strong>Give the installation to a coding agent</strong></summary>

```text
Install https://github.com/datuloar/open-code-computer-use-win on Windows for OpenCode.
Read AGENTS.md and docs/AGENT_SETUP.md. Use a permanent folder and -Mode BackgroundOnly.
Preserve my model, providers and other MCP servers. Run node src/doctor.js and check the
computer connection and both skills. Verify with a window list only. Do not send desktop input.
```

For other MCP clients, use `node` with the absolute path to `opencode/mcp.js` over stdio.
Set `OPENCODE_CU_BACKGROUND_ONLY=1` in the server environment to publish only background tools.
The native OpenCode plugin adds session cleanup and guidance. Standalone clients must stop
the indicator explicitly.

</details>

## Use a signed-in tab

The optional extension lets OpenCode work on the page you already have open. Your login
stays in Chrome or Edge. It works in both installer modes.

1. In the permanent installation folder, register the local tab host once.

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\install-tabs.ps1
   ```

2. Open `chrome://extensions` or `edge://extensions`. Turn on **Developer mode**, choose
   **Load unpacked** and select the `src\extension` folder printed by the script.
   Pin **OpenCode Computer Use**. Repeat this step in each browser you use.
3. Click the extension on the page you want to share. Switch to a different tab in that
   window. When the badge says **ON**, give OpenCode the site origin and the task.

> In my shared Chrome tab on https://books.toscrape.com, follow Travel, then open
> It's Only the Himalayas. Read the heading, verify it and stop.

OpenCode can follow several links on one grant. Links marked `target="_blank"` and supported
JavaScript links **replace the page in the shared tab**. There is no new tab to activate.
Save unfinished work first. The scheme, hostname and port must stay the same. If the
destination requires running a custom handler, OpenCode stops. [Examples and limits](docs/BACKGROUND.md#follow-links-without-sharing-again)
If you updated the extension, click **Reload** on its browser card before trying this.

Return to the shared tab or click the extension again to stop. The last page stays open.
OpenCode sees page labels and requested field values. Share only a page you trust with
your model provider. [Shared tab actions and limits](docs/BACKGROUND.md#share-a-signed-in-tab)

## Browse without taking the desktop

> Open https://example.org/ in isolated Edge. Read the heading, verify it and stop.
> Leave my tabs and clipboard alone.

Use the installed Chrome or Edge with the MCP server in either mode. This example starts a
headless browser after the visible countdown.

```json
{"action":"edge","url":"https://example.org/"}
```

Send that request to `computer_background`. Choose `chrome` for Google Chrome. The response
includes the target token and numbered page elements. Reuse the token to inspect controls,
fill fields, select options, click and verify changes. Stop with `computer_indicator` and
`{"action":"stop"}`. Stopping closes the browser and removes its temporary profile.

Know the field name? Add `"query":"Project note"` to the opening request. This filters
labels before the agent sees the list. Use `inspect` on a returned ref to read its value.
For long lists, repeat `tree` with the same filter and the returned `offset`.

The isolated browser has no existing logins. Clipboard permissions and downloads are denied.
Chromium windows bound by PID remain read-only. See [browser calls and limitations](docs/BACKGROUND.md#isolated-chrome-and-edge).

### Run independent web tasks together

![Six sessions on the OpenCode bar. Agent A clicks Save draft in Edge and agent B activates Run tests in Chrome.](docs/browser-work.png)

The two previews from this local test sit side by side here. On your desktop
they appear in opposite bottom corners.

One OpenCode server supports up to six isolated Chrome or Edge sessions. A single
bar shows agent labels, countdowns and actions. Use `computer_background` with
`{"action":"capacity","jobs":7}` before delegating seven independent jobs. Use
`recommended` for the number of new sessions and `{"action":"sessions"}` for progress.
Reserve a resource key for each write job. Stop closes your own browser.
Physical ESC stops all of them. [Setup and examples](docs/BACKGROUND.md#parallel-browsers)

[Set cursor colors and control local previews](docs/BACKGROUND.md#see-where-each-agent-clicked).

### Two agents on one canvas

Agent A paints the sky and mountains in Edge. Agent B adds the lake and sailboat in Chrome.
Each browser draws 12 strokes. The canvas combines the two layers after each pair of strokes.
Your Windows pointer stays free.

Run `node test/paint-pair.mjs --watch --english` with Edge and Chrome installed,
then open the local address printed in the terminal. [How the demo works](docs/BACKGROUND.md#try-the-shared-painting-fixture).

## Work in a background Windows app

![Three states of the OpenCode background indicator showing the app, countdown and ESC stop](docs/background-indicator.png)

1. `computer_windows` finds the app. `computer_background` with `action: "bind"` and its PID
   returns a window token and a numbered tree of controls.
2. The agent inspects a control, then uses its reference to append text, invoke a button,
   toggle a checkbox or select an item. If needed, `capture` requests just that window.
3. The first write starts a five-second countdown by default. The agent verifies the change
   and calls `computer_indicator` with `{"action":"stop"}`. Returning to the target app
   closes the active background session.

**Physical ESC stops input.** Only you can resume it. Run `.\bin\opencode-cu.cmd resume`
in an interactive terminal and type `RESUME`. A visible indicator remains required even if
you [change the countdown](docs/INSTALL.md#configuration-changes).

Native list selection uses Windows accessibility without requesting keyboard focus. Clipboard
commands and actions known to affect the clipboard in Character Map are restricted.
In the [two-window test](docs/VALIDATION.md), the covered editor received Unicode text,
a button invocation and a drag while a second process continued updating its focused editor.
The test checks focus losses, pointer position and the clipboard sequence number.
See the [action reference and compatibility limits](docs/BACKGROUND.md).

## Use the foreground tools

Choose `Both` when the task needs the real desktop. Foreground input moves the pointer
or types into the focused control. Leave the keyboard and mouse to the agent during those steps.

| Task | OpenCode tools |
|---|---|
| Locate a control or read its state | `computer_ui_tree`, `computer_find` with `details: true`, `computer_wait` |
| Show a target without clicking | `computer_highlight` with a name or numbered reference |
| Activate a visible control | `computer_tap` by name and role or full ref, optional `method: "invoke"` |
| Read pixels | `computer_read_text` for Windows OCR, `computer_screenshot` for images, `computer_see` for optional local vision |
| Type or click | `computer_type`, `computer_press`, `computer_click` with an observed PID |

Window titles, control values and images may reach your configured model provider.
`BackgroundOnly` limits this MCP server. Other tools and permissions in OpenCode remain
independent. Review [privacy, targeting and stop behavior](docs/SAFETY.md) before granting access.

## For developers and agents

- [Installation procedure](docs/AGENT_SETUP.md) and [runtime skill](opencode/SKILL.md)
- [Repository map and contribution rules](AGENTS.md) and [agent index](llms.txt)
- [Test guide](docs/VALIDATION.md) and [release process](docs/PUBLISHING.md)
- [Report an issue](https://github.com/datuloar/open-code-computer-use-win/issues). Include the version and action. Remove private window titles, screenshots and secrets.

```powershell
node src/verify.js
node test/run.mjs
```

These checks send no desktop input. The [validation guide](docs/VALIDATION.md) covers the
isolated Windows fixtures and OpenCode integration tests.

## CLI reference

<details>
<summary>Show all commands</summary>

Use `.\bin\opencode-cu.cmd <command>` or `node src/cli.js <command>`.
The release builder generates this list from `src/commands.js`.

```text
opencode-cu background <action> [--pid N] [--window <title>] [--target <id>] [--ref <ref>] [--value <text>] [--depth N] [--frame <id> --x N --y N [--to-x N --to-y N]]
opencode-cu see <question> [--region <x> <y> <w> <h>]
opencode-cu shot [file.png] [--region <x> <y> <w> <h>]
opencode-cu read [--region <x> <y> <w> <h>] [--lang <tag>] [--json]
opencode-cu tree [--pid N | --title <text>] [--depth N] [--all | --numbered] [--json]
opencode-cu find <text> [--pid N | --title <text>] [--role <role>] [--json]
opencode-cu tap (<text> [--role <role>] | --ref <ref>) [--pid N | --title <text>]
opencode-cu invoke (<text> [--role <role>] | --ref <ref>) [--pid N | --title <text>]
opencode-cu highlight (<text> [--role <role>] | --ref <ref>) [--pid N | --title <text>]
opencode-cu inspect <text> [--pid N | --title <text>] [--role <role>] [--max-chars N]
opencode-cu wait-control <text> [--pid N | --title <text>] [--role <role>] [--seconds N] [--state exists|enabled]
opencode-cu move <x> <y>
opencode-cu click <x> <y> [left|right|middle|double|triple]
opencode-cu drag <x> <y> <to-x> <to-y>
opencode-cu wheel <delta> [<x> <y>] [--horizontal]
opencode-cu type <text>
opencode-cu key <name> [down|up]
opencode-cu keys <combo>
opencode-cu clipboard [get|set <text>|clear]
opencode-cu pos
opencode-cu windows [--json]
opencode-cu focus <pid> | --title <text>
opencode-cu wait-window <text> [seconds]
opencode-cu run <command line>
opencode-cu broker [start|stop|status]
opencode-cu overlay [--announce N] [--background <target> | --quiet | --hide-cursor]
opencode-cu resume
opencode-cu overlay-state
opencode-cu display
opencode-cu mcp
opencode-cu doctor
opencode-cu self-test
```

</details>

## License

[MIT](LICENSE)
