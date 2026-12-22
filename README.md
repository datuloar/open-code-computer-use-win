# OpenCode Computer Use for Windows and macOS

[![Windows and macOS checks](https://github.com/datuloar/open-code-computer-use/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/datuloar/open-code-computer-use/actions/workflows/ci.yml)
[![GitHub release](https://img.shields.io/github/v/release/datuloar/open-code-computer-use?label=release)](https://github.com/datuloar/open-code-computer-use/releases/latest)
[![MIT license](https://img.shields.io/badge/license-MIT-555555)](LICENSE)

**Keep typing while your agent works in another app.** On Windows and macOS, an agent can
read controls in an inactive window, edit a field and check the result. For web tasks, it
can open an isolated browser or work in one Chrome or Edge tab you explicitly share.

Connect the local **MCP server** to [Codex](docs/MCP.md#codex), [Claude Code](docs/MCP.md#claude-code),
[Cursor](docs/MCP.md#cursor), [VS Code](docs/MCP.md#vs-code) or another client that runs
stdio servers. **OpenCode is optional.** Its native plugin adds instructions and automatic
session cleanup. You can also run the [CLI](#cli-reference) directly.

[Download](https://github.com/datuloar/open-code-computer-use/releases/latest) ·
[MCP setup](docs/MCP.md) · [OpenCode on Windows](#windows) · [OpenCode on macOS](#macos) ·
[Russian guide](https://github.com/datuloar/open-code-computer-use/blob/main/docs/README.ru.md) · [llms.txt](llms.txt)

![Two moving cursors labelled A in Edge and B in Chrome paint a sunset together on one canvas.](docs/browser-paint.gif)

**Two agents paint together.** This Windows demo replays 24 recorded strokes from two
scripted browser sessions. [Run the demo](#two-agents-on-one-canvas) ·
[See six sessions on one bar](#run-independent-web-tasks-together)

On Windows, agents can also [work in separate apps](#run-agents-in-separate-windows-apps)
or [draw together on one canvas](#draw-together-on-one-canvas).

> **Try this with your agent**
> In the inactive Draft editor, append “Reviewed” to the Notes field. Keep my current
> window focused. Read the field back and stop. If background input fails, tell me.

Background actions depend on the controls an app exposes. Keep the target open and
inactive. An app can still open a dialog or request focus. Window titles, field values
and images may reach your model provider.

## Install

Download the Windows ZIP or macOS source archive from [Releases](https://github.com/datuloar/open-code-computer-use/releases/latest).
Both use Node.js 18+ and run in your local desktop session. Choose one connection method.

| Connection | Windows | macOS 14.2+ |
|---|---|---|
| Local MCP client | [Point the client at `opencode/mcp.js`](docs/MCP.md#windows) | [Build the Swift helpers first](docs/MCP.md#macos) |
| Native OpenCode plugin | [Run `install-opencode.ps1`](#windows) | [Build the menu app or use the launcher](#macos) |
| Terminal or scripts | [Windows commands](#cli-reference) | [macOS commands and batches](docs/MAC_CLI.md) |

### Working with other MCP clients

The client launches `node` with the absolute path to `opencode/mcp.js` as its only argument.
Start with `OPENCODE_CU_BACKGROUND_ONLY=1` and ask for a window list. The server exposes
`windows`, `background` and `indicator` in this mode. On macOS this setting limits work to
native apps. For browser tools on Mac, use the [default macOS mode](docs/MCP.md#choose-the-tools).
End each task with `indicator` and `{"action":"stop"}`.

[Client configurations and a first check](docs/MCP.md) cover paths, permissions,
tool names and session limits. Skip the OpenCode installers for this setup.

**Running several agents?** Start the [browser team server](docs/MCP.md#parallel-agents)
with `node /absolute/path/to/opencode/mcp.js --team`. It gives workers separate
profiles, a common activity bar and individual stop controls. If your client starts
one MCP process per chat, configure the same private team key for those processes.

### macOS

For **OpenCode**, install Xcode Command Line Tools and open Terminal in the extracted
`opencode-computer-use` folder. Run `./install-mac.sh` to build the menu app in
`~/Applications` and connect it to OpenCode. Then restart OpenCode. For a single launch, follow
[the launcher instructions](docs/MAC.md#setup).

The default mode uses Accessibility for inactive apps. Grant **Mac Window Control**
access for native apps. An isolated Chrome, Edge or Chromium profile can run without
that permission. Each browser gets a letter on the activity board. Hold Esc to pause,
then choose Continue or Stop. [Permissions and session controls](docs/MAC.md#session-controls)

[Browser and shared tabs](docs/MAC_BROWSER.md) · [Parallel sessions](docs/MAC_TEAM.md) ·
[Capture and OCR](docs/MAC_VISION.md) · [Menu app and removal](docs/MAC_INSTALL.md)

### Windows

For **OpenCode**, use Windows PowerShell 5.1 and a model that supports tool calls.
No npm install, driver, administrator account or .NET SDK is required for ordinary apps.

**Choose how much control to give OpenCode.**

| Installer option | What the agent gets |
|---|---|
| `-Mode BackgroundOnly` | Three MCP tools. List windows, operate background targets and stop control. |
| `-Mode Both` | Background tools plus foreground control, OCR, screenshots, pointing and keyboard input. Default for new installs. |

Extract the versioned ZIP from [Releases](https://github.com/datuloar/open-code-computer-use/releases/latest)
into a permanent folder and open PowerShell there. For a Git checkout, start with these two lines.

```powershell
git clone https://github.com/datuloar/open-code-computer-use.git
Set-Location open-code-computer-use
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
Install https://github.com/datuloar/open-code-computer-use on Windows for OpenCode.
Read AGENTS.md and docs/AGENT_SETUP.md. Use a permanent folder and -Mode BackgroundOnly.
Preserve my model, providers and other MCP servers. Run node src/doctor.js and check the
computer connection and both skills. Verify with a window list only. Do not send desktop input.
```

</details>

## Use a signed-in tab

The following examples use OpenCode tool names on **Windows**. For a different client,
see the [MCP tool names](docs/MCP.md#first-check). On Mac, follow the
[macOS browser guide](docs/MAC_BROWSER.md).

The optional extension lets your agent work on a page you already have open. Your login
stays in Chrome or Edge. It works in both Windows installer modes.

1. In the permanent installation folder, register the local tab host once.

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\install-tabs.ps1
   ```

2. Open `chrome://extensions` or `edge://extensions`. Turn on **Developer mode**, choose
   **Load unpacked** and select the `src\extension` folder printed by the script.
   Pin **OpenCode Computer Use**. Repeat this step in each browser you use.
3. Click the extension on the page you want to share. Switch to a different tab in that
   window. When the badge says **ON**, give your agent the site origin and the task.

> In my shared Chrome tab on https://books.toscrape.com, follow Travel, then open
> It's Only the Himalayas. Read the heading, verify it and stop.

Your agent can follow several links on one grant. Links marked `target="_blank"` and supported
JavaScript links **replace the page in the shared tab**. There is no new tab to activate.
Save unfinished work first. The scheme, hostname and port must stay the same. If the
destination requires running a custom handler, the agent stops. [Examples and limits](docs/BACKGROUND.md#follow-links-without-sharing-again)
If you updated the extension, click **Reload** on its browser card before trying this.

Return to the shared tab or click the extension again to stop. The last page stays open.
The agent sees page labels and requested field values. Share only a page you trust with
your model provider. [Shared tab actions and limits](docs/BACKGROUND.md#share-a-signed-in-tab)

## Browse without taking the desktop

> Open https://example.org/ in isolated Edge. Read the heading, verify it and stop.
> Leave my tabs and clipboard alone.

On Windows, both modes support an installed Chrome or Edge. This example starts a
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

Use up to six isolated browsers with the Windows OpenCode plugin or
[standalone team mode on Windows and Mac](docs/MCP.md#parallel-agents).
For the native Mac integration, see [parallel browser sessions](docs/MAC_TEAM.md).

In OpenCode on Windows, a single
bar shows agent labels, countdowns and actions. Use `computer_background` with
`{"action":"capacity","jobs":7}` before delegating seven independent jobs. Use
`recommended` for the number of new sessions and `{"action":"sessions"}` for progress.
Reserve a resource key for each write job. Stop closes your own browser.
Physical ESC stops all of them. [Setup and examples](docs/BACKGROUND.md#parallel-browsers)

For visible work in Windows apps, [give each agent a turn with the desktop pointer](docs/MCP.md#visible-windows-turns).

[Set cursor colors and control local previews](docs/BACKGROUND.md#see-where-each-agent-clicked).

### Two agents on one canvas

Agent A paints the sky and mountains in Edge. Agent B adds the lake and sailboat in Chrome.
Each browser draws 12 strokes. The canvas combines the two layers after each pair of strokes.
Your Windows pointer stays free.

Run `node test/paint-pair.mjs --watch --english` with Edge and Chrome installed,
then open the local address printed in the terminal. [How the demo works](docs/BACKGROUND.md#try-the-shared-painting-fixture).

## Run agents in separate Windows apps

For independent apps, give each OpenCode worker a different inactive window. Ask it to call
`computer_background` with `{"action":"bind","pid":1234,"parallel":true}` using the
observed PID. Writes run concurrently. Each agent has a countdown, a coloured pointer
and a letter from A to F. Add `"label":"Forest","color":"#84E8AB"` to the bind
request to name a pointer. Keep the windows side by side to see both pointers.

**Two agents in one window.** With v1.12.0 or later on Windows, workers can
[choose separate fields or canvases](docs/MCP.md#share-one-window) in the same inactive
window. Each agent calls `area` before writing. Run
`node test/background-desktop.mjs --windows --prepare-focus --shared` for a live demo.
Background editing needs separate native controls. For a single drawing surface,
[use paired touch](#draw-together-on-one-canvas).

With v1.11.0 or later, [window batches](docs/MCP.md#window-batches) run up to eight actions
in one MCP call. Each worker can copy text between supported fields in its own
window without using your system clipboard.

[Other MCP clients](docs/MCP.md#parallel-windows) can use `--window-team`.
The agents use window messages and accessibility controls. The hardware mouse stays
with you. Paint brush strokes require visible desktop input. For the background test, run
`node test/background-desktop.mjs --windows --prepare-focus` from the repository.
It creates two test canvases and a typing window, checks overlap and closes all three.

### Separate desktop for tasks that need focus

Run `opencode-cu workspace --check` to test desktop creation on Windows. The interactive
`opencode-cu workspace` command opens a launcher. Choose **Enter agent desktop**, then
**Open app** to start a fresh desktop client and your target app there. Choose **Back
to my desktop** to return. Save and close guest apps before **Finish**.

Only the visible desktop accepts input. This separates windows within your Windows
account. Files, permissions, clipboard and sign-in stay shared. Some single-instance
apps reuse an existing window. [Limits and checks](docs/MCP.md#separate-windows-desktop)

## Draw together on one canvas

With v1.12.0 or later on Windows, two agents can draw on the **same visible canvas**.
Each agent plans a stroke. One coordinator sends both contacts simultaneously with
`computer_touch_pair`. The app needs to support drawing with two fingers.

> Open a blank canvas. Have one agent draw mountains on the left and another draw
> a sailboat on the right. Use the same target and frame for both paths. Send them
> together and check both sets of marks after each gesture.

Use full desktop mode, keep the canvas in front and leave the mouse free.
Keep the bounding boxes at least 12 pixels apart. Both contacts share the current
brush and colour. Test a short pair on a disposable document first. Stop if the
app zooms, pans or draws only one line.

![The saved Paint drawing shows mountains and trees on the left and a sailboat on the right.](docs/shared-canvas.png)

We verified eight pairs on a single Paint 11.2609.441.0 canvas and inspected the
saved PNG. The input code uses Windows touch and checks the target under each
path. [How to coordinate the agents](docs/MCP.md#paired-touch-on-windows)

## Draw in two visible Paint windows

In full Windows mode, `computer_touch_pair` sends two simultaneous touch strokes.
One coordinator combines paths from two agents into one Windows input stream. Each
agent has a coloured pointer, A or B. The paths can have different shapes and up to
32 points each. Paint needs no extension or MCP server.

> Draw mountains in the left Paint and a sailboat in the right Paint. Use a separate
> agent to plan each drawing. Keep both windows visible. Pair the strokes with
> computer_touch_pair and verify both canvases after each pair.

This uses the foreground and can change focus. Keep both windows side by side and
leave the mouse free. Apps can interpret touch as scrolling or ignore it. Test a
short pair in disposable documents first. [Setup and gesture format](docs/MCP.md#paired-touch-on-windows).

## Work in a background Windows app

![Three states of the OpenCode background indicator showing the app, countdown and ESC stop](docs/background-indicator.png)

Keep the target on the primary monitor, in a different process from your active app.
Another window can cover it. Minimized windows, games and elevated apps may be unavailable.

1. `computer_windows` finds the app. `computer_background` with `action: "bind"` and its PID
   returns a window token and a numbered tree of controls.
2. The agent inspects a control, then uses its reference to append text, invoke a button,
   toggle a checkbox or select an item. If needed, `capture` requests just that window.
3. The first write starts a three-second countdown by default. The agent verifies the change
   and calls `computer_indicator` with `{"action":"stop"}`. Returning to the target app
   closes the active background session.

**Physical ESC stops input.** Only you can resume it. Run `.\bin\opencode-cu.cmd resume`
in an interactive terminal and type `RESUME`. If the terminal and the agent disagree,
run `.\bin\opencode-cu.cmd doctor` in each environment. Compare `Esc stop` and `Esc file`.
Use the terminal that shows `BLOCKED`. The next input still requires a visible
[countdown](docs/INSTALL.md#configuration-changes).

Native list selection uses Windows accessibility without requesting keyboard focus. Clipboard
commands and actions known to affect the clipboard in Character Map are restricted.
In the [two-window test](docs/VALIDATION.md), the covered editor received Unicode text,
a button invocation and a drag while a second process continued updating its focused editor.
The test checks focus losses, pointer position and the clipboard sequence number.
See the [action reference and compatibility limits](docs/BACKGROUND.md).

## Use the foreground tools

On Windows, choose `Both` when the task needs the real desktop. Foreground input moves the pointer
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

- [MCP clients](docs/MCP.md), [OpenCode setup](docs/AGENT_SETUP.md) and runtime instructions for [Windows](opencode/SKILL.md) and [macOS](opencode/MAC.md)
- [Repository map and contribution rules](AGENTS.md) and [agent index](llms.txt)
- [Test guide](docs/VALIDATION.md) and [release process](docs/PUBLISHING.md)
- [Report an issue](https://github.com/datuloar/open-code-computer-use/issues). Include the version and action. Remove private window titles, screenshots and secrets.

```powershell
node src/verify.js
node test/run.mjs
```

These checks send no desktop input. The [validation guide](docs/VALIDATION.md) covers the
isolated Windows fixtures and OpenCode integration tests.

## CLI reference

Run `node src/cli.js --help` on either platform. The CLI works independently of OpenCode.
See [macOS commands and batch input](docs/MAC_CLI.md) for the Mac syntax.

<details>
<summary>Show Windows commands</summary>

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
opencode-cu touch-pair <target frame x y x y ...> <target frame x y x y ...>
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
opencode-cu overlay [--announce N] [--background <target> | --quiet | [--agent A-F] [--hide-cursor]]
opencode-cu workspace [--check]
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
