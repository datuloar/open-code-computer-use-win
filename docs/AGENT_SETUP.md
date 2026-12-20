# Set Up OpenCode Computer Use as an Agent

Identify the client and the computer that will run the server before changing settings.

| Target | Setup and verification |
|---|---|
| Codex, Claude Code, Cursor, VS Code or another local MCP client | Follow [standalone MCP setup](MCP.md) on Windows or macOS. Leave OpenCode configuration alone. |
| OpenCode on macOS | Use the [menu app](MAC_INSTALL.md) or [process-local launcher](MAC.md). Follow [macOS runtime instructions](../opencode/MAC.md). |
| OpenCode on Windows | Follow the procedure below. See the [setup skill](../opencode/skills/opencode-computer-use-setup/SKILL.md) for diagnosis and [runtime skill](../opencode/SKILL.md) for desktop operation. |

## Windows installation procedure for OpenCode

1. Read the repository's [AGENTS.md](../AGENTS.md) and [installation guide](INSTALL.md).
2. Confirm that you are on Windows outside WSL. Locate the permanent repository folder,
   `node.exe`, Windows PowerShell 5.1 and OpenCode. Record versions without printing credentials.
3. Run `node src/verify.js` and `node test/run.mjs` from the repository root. Stop on failure.
4. Choose the requested scope. For background work while the user keeps the desktop, run
   the following command. Use `-Mode Both` for explicitly requested foreground and background
   control. Omit the mode on a routine update to preserve the installed choice.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-opencode.ps1 -Mode BackgroundOnly
```

5. Run `node src/doctor.js`. Add `--tabs` when shared tabs are installed. For other config
   locations use `--config-dir <folder> --config <file>`. A different server may point at
   another checkout. Locate the active copy before making changes.
   Ask the user to restart OpenCode when the running instance cannot reload its configuration.
   Then run `opencode mcp list` and `opencode debug skill`.
6. Confirm `computer` is connected and both `opencode-computer-use` and
   `opencode-computer-use-setup` are discoverable. In a new OpenCode
   session, call `computer_windows`. Report success only when the actual tool returned windows.
   In BackgroundOnly, confirm the computer tools are windows, background and indicator (stop).
   See [the background workflow](BACKGROUND.md) before operating an inactive app.
   For isolated web tasks, use the installed Chrome or Edge with action `chrome` or `edge`
   and a user-requested URL. No extension, browser profile edit or remote debugging port
   is needed. Never attach to a personal profile to get around a missing login.

### Optional access to a signed-in tab

When the user asks for existing Chrome or Edge tabs, run `install-tabs.ps1` from the
permanent installation and verify it with `install-tabs.ps1 -Check`. This registers a local
host for the current Windows user. Browser approval is separate. Give the user the exact
`src\extension` folder and [browser steps](../README.md#use-a-signed-in-tab).
Do not edit browser preferences, enable remote debugging on a personal profile or copy cookies.
Ask the user to click the extension on the chosen page and switch tabs. When the badge says
ON, use `computer_background` with `chrome_tab` or `edge_tab` and only the site origin as
`url`. Use `follow` with the full hyperlink ref and target to move to a page on that exact
origin. Continue with the new tree. Stop on failure. [Examples](BACKGROUND.md#follow-links-without-sharing-again)
Links marked _blank and supported JavaScript destinations replace the shared page. Save
drafts first. After updating, ask the user to reload the extension in each browser.
The host registration alone cannot refresh an already running extension.

Use `-ConfigDir` and `-ConfigPath` when the user has a custom configuration. Do not overwrite the
whole config or register only the MCP server: the native plugin supplies instructions and lifecycle
cleanup. Keep the repository folder on disk because the configuration contains absolute local paths.

The normal installer preserves the user's model and providers. Do not change them to make a test
pass. If a provider returns 401 or a model is unavailable, explain the provider issue and let the
user select or repair a configured provider. Never ask them to send a secret in chat.

## Verification scope

Static checks, discovery and window observation do not need input injection. A real input test
requires an unlocked desktop and a dedicated fixture. Run `node src/cli.js self-test` only when
desktop testing is within the user's requested work. It operates its own window and saves a report.
Do not inject test input into the user's active editor or replace their clipboard.

`node test/opencode-smoke.mjs <path-to-opencode.exe>` uses a local model fixture and an isolated
OpenCode configuration. It tests actual plugin loading, tools, countdown and cleanup without an
external model request or mouse/keyboard input. First-run OpenCode dependency resolution may
still use the network. The separate `test/opencode-live.mjs` uses a real provider and must be
within the user's authorized model usage and desktop testing scope.

Physical ESC represents the user's decision to stop. Never clear its cancellation state, hide
the indicator, remove a gate, or invoke shell input to get around it. An unavailable desktop is
a failed test, not a reason to weaken a check.

## Completion report

Report the repository location, config file path, whether a backup was created, tool connection
and skill discovery results, OpenCode and Node versions, and any restart still needed. Do not
print config values or credentials. Distinguish static validation, actual MCP connection, desktop
input tests and a model completing a task.

For updates, stay in the existing installation folder and rerun its installer.
To relocate it, uninstall from the current folder and
install from the new one. Do not overwrite an unrelated computer server. Preserve user edits and other
MCP servers. Use the same installer with `-Uninstall` for removal.

## A prompt users can give a setup agent

```text
Install https://github.com/datuloar/open-code-computer-use for OpenCode on Windows.
Read AGENTS.md and docs/AGENT_SETUP.md. Keep the repository in a permanent folder. Use
install-opencode.ps1 -Mode BackgroundOnly. Preserve my models, providers and other MCP servers.
Run node src/doctor.js. Verify the contract, unit tests, computer MCP connection and both skills.
Use only window observation for the first check; do not click or type in my applications.
Tell me whether I must restart OpenCode and where the configuration backup is stored.
```
