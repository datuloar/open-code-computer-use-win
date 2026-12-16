# Install OpenCode Computer Use

Install the plugin from a Git clone or release ZIP and keep that folder on disk. The installer
registers local files in OpenCode; there is no package registry step.

## Requirements

| Requirement | Details |
|---|---|
| Windows | Unlocked interactive desktop, primary monitor |
| Windows PowerShell | Version 5.1, launched as `powershell`; PowerShell 7 does not replace the backend host |
| Node.js | Version 18 or newer; Node 24.19.0 was used for the recorded tests |
| OpenCode | Installed and available in your terminal; integration tested with 1.18.25 |
| Model | Any configured provider that supports tool calls; image input is needed for direct screenshot interpretation |
| Git | Needed only for cloning and updates through Git |

Use native Windows tools outside WSL. No administrator session is required for ordinary apps.

## Get the repository

On the GitHub repository page, use **Code > Download ZIP** or clone its URL. GitHub's automatic
source ZIP and the attached release ZIP both contain the runtime and installer. Extract the
whole folder before running anything. A permanent location such as
`$env:LOCALAPPDATA\OpenCode\opencode-computer-use` avoids broken paths after Downloads cleanup.

The examples below use that location. Adjust it if you chose another folder.

```powershell
Set-Location "$env:LOCALAPPDATA\OpenCode\opencode-computer-use"
node --version
opencode --version
node src/verify.js
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-opencode.ps1
```

The execution policy option applies to that PowerShell process. It does not change the machine's
stored execution policy. Close and restart OpenCode after installation.

## Add or remove shared tabs

Both installer modes support the optional [Chrome and Edge extension](../README.md#use-a-signed-in-tab).
Run `install-tabs.ps1` only for a user who wants to share existing tabs. It registers
`win.opencode.computer_use` under the current user's Chrome and Edge NativeMessagingHosts
keys. The host manifest lives under `%LOCALAPPDATA%\OpenCodeCU\SharedTabs`.
It allows this extension ID only. No administrator account is required.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-tabs.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-tabs.ps1 -Check
```

Install the unpacked `src\extension` folder separately in each browser. Keep the installation
in place. After an update run the two commands again, use **Reload** on the extension card
in each browser and restart OpenCode. The check confirms Windows registration only.
If the extension shows **!**, verify that Node.js is on PATH and restart the browser after
changing PATH. Managed browsers may restrict unpacked extensions. Respect those settings.

To remove tab support, stop sharing, remove the extension in both browsers, then run
the following from the registered folder before deleting it. The main OpenCode uninstall
leaves this separate host registration in place.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-tabs.ps1 -Uninstall
```

## Choose a mode

Both modes include [isolated browser automation](BACKGROUND.md#isolated-chrome-and-edge)
through MCP. Install Google Chrome or Microsoft Edge in the usual system or user location if
you want web tasks. Other native actions have no browser dependency. The browser runs with
a new profile per session, so signing in to your desktop browser does not sign in the agent.

For work in an inactive app, run the installer with `-Mode BackgroundOnly` and restart OpenCode.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-opencode.ps1 -Mode BackgroundOnly
```

The `computer` server exposes `computer_windows`, `computer_background` and stop-only
`computer_indicator`. It rejects direct requests for hidden tools. The plugin also checks
the mode before a call and loads the [background instructions](../opencode/BACKGROUND.md).
See [background examples](BACKGROUND.md) for binding, editing and verification.

Use `-Mode Both` for foreground and background tools. Installing without `-Mode` keeps the
current setting and defaults to Both on a fresh install. This choice applies to the installed
MCP server. It does not sandbox OpenCode or change other tools.

For a standalone MCP client, register `node` and the absolute path to `opencode/mcp.js`
as a local stdio command. Set `OPENCODE_CU_BACKGROUND_ONLY` to the string `1` in the server
environment to restrict its tools. Leave it unset or use `0` for both modes. Standalone
clients use unprefixed tool names and must manage indicator cleanup themselves.

## Confirm the connection

From the permanent folder, run `node src/doctor.js`. For shared tabs add `--tabs`.
For a custom installation pass `--config-dir <folder> --config <file>`. The diagnostic
reads the configured MCP entry, plugin, mode, countdown, both installed skills and,
optionally, the Windows native host. It prints no tokens or configuration contents.
Exit code 0 means these static checks passed, 1 means a check failed and 2 means invalid
arguments. A `different` server may point to another copy. Find it before reinstalling.
Browser approval and the live MCP connection are separate checks.

```powershell
opencode mcp list
opencode debug skill
```

Expect a connected `computer` MCP server and both skills. Use `opencode-computer-use-setup`
to diagnose installation issues and `opencode-computer-use` to operate apps. Try this request.

```text
Load opencode-computer-use. List my open windows with computer_windows.
Do not focus, click or type anything. Report the window titles you observed.
```

This checks discovery and observation without taking over input. A successful model reply alone
does not prove that tools ran; inspect the tool calls in the OpenCode session.

## Configuration changes

The control countdown defaults to five seconds. Save another duration and restart OpenCode:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-opencode.ps1 -AnnounceSeconds 3
```

The range is 0 to 30 whole seconds. Zero skips the timed wait; the indicator and input safeguards
remain active. The installer stores this setting as a string in
`mcp.computer.environment.OPENCODE_CU_ANNOUNCE_SECONDS` and preserves it on subsequent installations.
Use `-AnnounceSeconds 5` to restore the default. For CLI or other MCP hosts, set
`OPENCODE_CU_ANNOUNCE_SECONDS`; an explicit `overlay --announce N` overrides it for that CLI session.
Agents should leave this user setting alone while performing desktop tasks.

By default the installer uses `~/.config/opencode/opencode.jsonc` if it exists, otherwise
`~/.config/opencode/opencode.json`. `XDG_CONFIG_HOME` changes the configuration base directory.
`OPENCODE_CONFIG` can select the config file. Custom paths are available explicitly:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-opencode.ps1 -ConfigDir 'D:\OpenCodeConfig'
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-opencode.ps1 -ConfigPath 'D:\OpenCodeConfig\opencode.json'
```

`-ConfigDir` selects where the skills and backups go. `-ConfigPath` selects the config file.
Combine the two when both locations are custom. Configure OpenCode to load the same location.
See the official [configuration guide](https://opencode.ai/docs/config/).

The installer adds a local plugin URL, a `computer` MCP entry with an absolute Node path, and
both skills. At startup the plugin adds desktop instructions and binds its own control identity.
These instructions tell OpenCode when to use desktop tools, how to choose a small observation,
when to load the detailed skill and how to verify the result. They load automatically in new
sessions. After setup, ask for your app task in ordinary language.
Providers, keys, permissions, existing model selection and unrelated servers are preserved.
An explicit `mcp.computer.enabled: false` and custom timeout are preserved too; restart does not
silently re-enable desktop tools. Change that setting to true yourself when you want to enable them.
JSONC comments remain in the backup; the updated file is normalized to JSON.

Backups are stored under `<config directory>\backups\computer-use\<timestamp>`. Repeating an
unchanged installation makes no new backup. Never upload this directory or your OpenCode config
to GitHub: either may contain credentials.

Installation does not select or purchase a model. If you explicitly want to change the default:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-opencode.ps1 -Model 'provider/model'
```

Replace `provider/model` with an available model you have configured. A text-only model can read
UIA and OCR; `computer_see` adds optional local vision after `install-vision.ps1` is installed.

## Update

Close OpenCode, update the same folder, then rerun the installer:

```powershell
git pull --ff-only
node src/verify.js
node test/run.mjs
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-opencode.ps1
```

For a downloaded ZIP, extract the new release separately, close OpenCode, uninstall from the old
folder, and install from the new permanent folder. Do the same before moving or renaming a clone.
This avoids two plugin URLs and a conflicting `computer` entry. Keep user edits or local commits
before replacing a folder.

## Remove

Run from the installed folder, with the same custom path flags if you used them:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-opencode.ps1 -Uninstall
```

Restart OpenCode. The installer removes its own plugin URL and MCP entry. It deletes each
skill only if the file still matches the distributed copy. Edited skills and backups remain.
Once uninstalled, the repository folder can be removed. Optional vision files are separate.

## Troubleshoot

| Symptom | Action |
|---|---|
| `node` or `opencode` is not found | Install that prerequisite, open a new PowerShell terminal, and check its version again |
| `computer` is already in use | Inspect the existing MCP entry. Uninstall the old copy if it is this plugin; preserve an unrelated server and resolve its name before installing |
| MCP will not connect | Keep the full repository on disk, rerun the installer from its current location, and check `node src/cli.js doctor` |
| Tools or skill do not appear | Restart OpenCode, check the selected configuration path, and inspect project configuration that may override global settings |
| The model returns 401 | Fix the provider in OpenCode or choose another configured model. The plugin does not supply provider credentials |
| Screenshot is unreadable to the model | Use UIA/OCR or a model with image input. A screenshot path does not provide sight to a text-only model |
| Input refuses after ESC | Wait for the indicator to close. When you want to resume, run `bin\opencode-cu.cmd resume` yourself and type `RESUME` |
| A ref is stale or a target changed | Inspect the window again. Use the complete ref from the new numbered tree. Check for partial input before retrying |
| Target is covered or ambiguous | Focus the intended window, read again, and choose an observed unique target |
| Cursor was hidden by an interrupted indicator | Press ESC, or use `bin\opencode-cu.cmd overlay --restore-cursor` for this tool's stranded cursor state |

Do not paste a full `opencode debug config` output into a public issue: resolved configuration
may include secrets. Share the failing command, error message, versions and redacted paths instead.

The integration uses OpenCode's [local MCP servers](https://opencode.ai/docs/mcp-servers/),
[plugin hooks](https://opencode.ai/docs/plugins/) and [agent skills](https://opencode.ai/docs/skills/).
