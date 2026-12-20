# Agent Instructions for OpenCode Computer Use

This repository provides a local stdio MCP server and CLI for Windows and macOS.
The native OpenCode plugin adds session cleanup and agent instructions.
For [other MCP clients](docs/MCP.md), configure the local command and stop control explicitly.
For OpenCode, choose the [Windows installer](docs/AGENT_SETUP.md) or [macOS setup](docs/MAC_INSTALL.md).
Read the runtime instructions for [Windows](opencode/SKILL.md) or [macOS](opencode/MAC.md).
For concurrent work, use [standalone browser teams](docs/MCP.md#parallel-agents),
the [Windows browser pool](docs/BACKGROUND.md#parallel-browsers)
or [macOS browser sessions](docs/MAC_TEAM.md). The [agent index](llms.txt) links the entry points.

## Project map

| Path | Purpose |
|---|---|
| `install-opencode.ps1`, `src/install-opencode.js` | Configuration merge, backup, rollback and removal |
| `opencode/plugin.js`, `src/opencode.js` | Native hooks and session cleanup |
| `opencode/mcp.js`, `src/mcp.js`, `src/macos.js` | Local stdio entry and Windows and macOS tool dispatch |
| `install-mac.sh`, `mac-opencode`, `src/mac-setup.js`, `src/mac-cli.js` | macOS menu app, OpenCode launcher, setup and CLI |
| `backends/macos/`, `src/mac-browser.js`, `src/mac-hooks.js` | Swift helpers, browser sessions and macOS plugin hooks |
| `src/commands.js`, `src/cli.js` | Single CLI command table, validation and entry point |
| `src/background.js`, `backends/csharp/Background*.cs`, `WindowMessages.cs` | Bound inactive windows, UIA actions and window-local input |
| `src/settings.js` | Countdown default and duration validation |
| `src/backend.js`, `src/host.js` | Process transport, state files and warm backend |
| `src/browser-session.js`, `src/chromium-pipe.js` | Isolated Chrome and Edge sessions and private pipe |
| `src/browser-pool.js`, `src/control-lease.js`, `src/browser-capacity.js` | Session routing, isolation, resource keys and browser admission |
| `src/browser-team.js`, `src/team-transport.js` | Browser-only MCP sessions, per-connection cleanup and optional local coordinator |
| `src/browser-preview.js`, `backends/csharp/BrowserPanel.cs`, `TeamBar.cs`, `BrowserPreview.cs`, `PreviewChannel.cs` | Shared bar, independent countdowns and local click previews |
| `src/extension/`, `src/tab-session.js`, `src/tab-host.js`, `src/tab-protocol.js` | User-shared tab, same-origin links, native messaging and document-bound controls |
| `install-tabs.ps1`, `bin/opencode-cu-tab.cmd` | Per-user Chrome and Edge host registration and launcher |
| `opencode/skills/opencode-computer-use-setup/SKILL.md`, `src/doctor.js` | Setup guidance and read-only installation checks |
| `backends/windows.ps1` | Windows dispatch, indicator and elevated broker |
| `backends/csharp/` | C# 5 input, UI Automation and indicator implementation |
| `src/control-wait.js`, `backends/csharp/ControlState.cs` | Bounded observations and cancellable named-control waits |
| `opencode/SKILL.md`, `opencode/INSTRUCTIONS.md` | Runtime agent guidance |
| `src/package-opencode.js`, `packaging/` | Reproducible GitHub export and English documentation |
| `test/`, `src/selftest.js` | Unit, integration and isolated desktop checks |

## Required rules

- Maintain this product in `datuloar/open-code-computer-use` and its own checkout. Use its own source, installation paths, settings and release pipeline.

- Do not add code comments in JS, C#, PowerShell or YAML. Put explanations in documentation.
- The package is `opencode-computer-use`, its native entry is `opencode/plugin.js`, the CLI is
  `opencode-cu`, the skill is `opencode-computer-use` and the MCP entry is `computer`.
- Distribute the repository and release ZIP without registry publication or runtime dependencies.
- `src/commands.js` is the single CLI command table. The package builder generates the README
  reference. Keep runtime guidance in `opencode/SKILL.md` and run `node src/verify.js`.
- Input must wait for the visible countdown and valid owner/readiness state. Do not bypass physical
  ESC, share another client's owner, or resume because a cancellation timer expired.
- Background writes require the bound inactive target. Never fall back to foreground input,
  clipboard, screen capture or focus. Recheck the target after countdown and verify changes.
  Run `node test/background-desktop.mjs` for the two-window fixture.
- The countdown defaults to three seconds. Preserve the user's `OPENCODE_CU_ANNOUNCE_SECONDS` setting
  on reinstall; explicit CLI `--announce` overrides it. Invalid settings must still allow cleanup.
- Releases must work after the gate closes. Never retry a broker request that was already taken.
  Partial input must be observed before a retry.
- Cursor replacement is opt-in. Preserve the cursor marker, all restore paths and the default
  ring around the real cursor. Do not repair a cursor hidden by another program.
- Validate all coordinates before input, including the destination before pressing for a drag.
  Keep input within the supported primary screen and Windows coordinate limits.
- Inspect values only after non-password metadata is confirmed; preserve whitespace, null states
  and truncation. Exact names precede enabled filtering. Conditional waits remain read-only,
  deadline bounded and cancellable; timeout or ambiguity must never become ready.
- Use `OPENCODE_CU_ARGV` JSON for backend arguments. Never turn typed text into PowerShell parameters.
- State reads race with cleanup. Treat missing or unreadable state as normal. Never stop a process
  by PID alone; preserve process type and start-time verification.
- Keep owner-bound stop requests, startup and lifetime mutexes, atomic broker files, backend
  timeouts and MCP cancellation cleanup. Stdout is reserved for JSON-RPC when serving MCP.
- The warm backend must not enter a blocking indicator/broker loop or call `exit` inside dispatch.
- C# must remain C# 5 and ASCII for the Windows .NET Framework compiler. Add one type per file;
  register it in the PowerShell source list. Shared `using` directives belong in `Interop.cs`.
- UIA references are `UIAutomationClient`, `UIAutomationTypes` and `WindowsBase`. Do not introduce
  conflicting `System.Windows` drawing types; qualify `System.Windows.Rect` explicitly.
- Keep visual constants in `Theme.cs`, use DPI scaling helpers and premultiplied alpha surfaces.
  Preserve four edge strips instead of a full-screen glow bitmap.
- `tap` must refuse ambiguous and covered controls. Keep Chromium accessibility warmup and the
  refusal to use minimized window coordinates. UIA is not a browser DOM.
- An observed role can disambiguate a container and its child; duplicates within the same role
  still fail. A popup is clickable only when its native hit surface belongs to the selected
  control's UIA ancestry. Sharing a process or owner alone does not prove visibility.
- Focusing a window preserves its current size and maximized state. Restore only minimized windows.
- For native background sessions, refuse known focus and clipboard actions before dispatch.
  Keep Chromium PID bindings read-only. Do not retry with global input or restore clipboard data.
- Isolated browser sessions use a fresh temporary profile and private pipes after countdown readiness.
  Only these sessions may share the indicator. Keep the capacity checks, private targets,
  per-session stop and global physical ESC. Reserve exclusive modes before starting control.
  Keep clipboard access and downloads denied. Never attach to a personal profile or pass
  arbitrary scripts to the browser. Clean up the owned session on stop or cancellation.
- A user-shared tab uses only the explicit extension action, activeTab, native messaging and
  fixed isolated-world controls. Preserve document ID, origin, inactive state, countdown,
  owner checks and revocation when the tab becomes active. Do not add persistent site
  permissions, read cookies or use personal debugging endpoints. Stop leaves the tab open.
- Shared-tab `follow` accepts a hyperlink ref only. Check the original document, resolved
  address, target, visibility and exact origin before dispatch. Replace the document binding
  only after the expected page loads in the inactive tab. Discard old refs even on fragments.
  Leave redirects, unrelated navigation and interrupted loads revoked. Never replay a link.
  Resolve literal routes locally. Never evaluate page code, open another tab or dispatch
  an arbitrary click handler to resolve a JavaScript link.
- Configuration changes preserve unrelated settings and create backups. Do not print or package
  user configs, credentials, machine paths, screenshots of user apps or optional vision weights.
- The package builder copies only its allowlist, rejects symlinks, and refuses an existing output
  directory. Do not replace it with a recursive copy of the workspace or Git history.

## Verification

Run `node src/verify.js` and `node test/run.mjs` after relevant changes. The unit runner imports
tests in process. The [validation guide](docs/VALIDATION.md) covers standalone MCP and macOS.
The interactive fixtures below use Windows.

Run `node test/background-desktop.mjs` for two covered windows. Run
`node test/browser-desktop.mjs edge` and `node test/browser-desktop.mjs chrome` separately
with installed browsers. Use `node test/opencode-smoke.mjs --background-only --browser`
for an isolated web task through OpenCode. These tests need exclusive use of the indicator.
Run `node test/parallel-browser.mjs` and `node test/opencode-parallel.mjs` separately
for two isolated browsers and two real OpenCode sessions with a local model fixture.
Run `node test/browser-scale.mjs` and `node test/paint-pair.mjs` separately to test capacity
and synchronized drawing. Never preview a personal tab or fall back to a desktop capture.
Run `node test/standalone-team.mjs` and `node test/standalone-team.mjs --separate`
separately for one and two standalone MCP processes.

For shared tabs, register the local test checkout with `install-tabs.ps1`. Run
`node test/tab-desktop.mjs chrome` and `node test/tab-desktop.mjs edge` in separate runs.
Add `--live` only for authorized public site checks. Use `node test/opencode-smoke.mjs --shared-tab`
with and without `--background-only`. Restore the permanent host registration after testing.
Only disposable test profiles use the extension testing protocol.

Desktop self-test controls only `test/desktop-fixture.ps1`. Never inject test input into the
user's current app, replace the clipboard, or kill editors by process name. An unavailable or
interrupted desktop is a failed run. Preserve failed and unfinished `report.json` files.

Use `test/opencode-smoke.mjs` for an actual OpenCode integration check with an isolated local
model fixture. Live model tests need authorized model usage. Physical ESC is a separate human test.
Do not claim general superiority over UI-TARS from source comparisons or our own regression count.
