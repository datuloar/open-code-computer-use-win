# OpenCode Computer Use on macOS

For [Codex, Claude Code, Cursor, VS Code or other local MCP clients](MCP.md#macos),
build the helpers and register `opencode/mcp.js` directly. The [CLI](MAC_CLI.md) also
works without OpenCode. The launcher and menu app below are for OpenCode users.

## Choose a launch mode

See the [menu app and installation guide](MAC_INSTALL.md) for a persistent connection, or use the process-local launcher below. Run `./mac-opencode doctor` and `./mac-opencode self-test` to check the current installation.

- `./mac-opencode --windowless` restricts the computer adapter to session management, capacity, browser status, a synthetic vision test and stop. No desktop control or normal browser navigation is available. Other plugins and the OpenCode shell have their own permissions.
- `./mac-opencode` supports isolated browsing and native Accessibility. Actual writes have a visible indicator. Apps can react to an accessibility action by showing their own windows.
- `./mac-opencode --targeted` additionally permits experimental process-directed input. Use only on a dedicated test desktop.
- `./mac-opencode --local-vision` can be combined with these modes. It checks installed model weights, starts llama-server on a private Unix socket for one request and unloads it afterward. This requires a recent llama.cpp with Unix socket support. Use `./mac-opencode --windowless --local-vision cli vision model_test` for a synthetic check.
- [CLI and MCP compatibility](MAC_CLI.md) lists the available commands.

## Setup

Use macOS 14.2 or newer in a logged-in graphical session. Install Xcode Command Line Tools, Node.js 18 or newer and OpenCode. Install Chrome, Edge or Chromium in /Applications for isolated browsing. Use a stable path for this repository.

1. Run `bash backends/macos/build-tools.sh` to build the indicator, browser preview, foreground, capture and input helpers.
2. For native apps, run `bash backends/macos/build.sh`. When the launcher already has Accessibility access, the local build runs directly. Otherwise copy `backends/macos/Mac Window Control.app` to /Applications and open it. In System Settings → Privacy & Security → Accessibility, enable **Mac Window Control**. Replacing the locally signed app may require removing the old entry and adding it again. Skip this step for browser-only use.
3. Run `./mac-opencode mcp list` and check for **computer connected**. Run `./mac-opencode` or double-click **OpenCode Mac.command**. Configure a model provider with tool calling using `/connect` if needed. The launcher uses process-local configuration. It leaves existing OpenCode and Codex settings intact.
4. Ask OpenCode to list running apps using computer_windows. For a browser check, ask it to open https://www.wikipedia.org/ in a disposable profile, read the title and close the browser.

## Session controls

The first input starts a visible countdown in the upper right corner. The default is three seconds. OPENCODE_CU_ANNOUNCE_SECONDS accepts integers from 0 to 30. The indicator stays visible for subsequent operations on the same target. In background mode the indicator ignores clicks and samples the state of Esc without reserving the shortcut. Esc also reaches the active application. Hold it until the confirmation appears. Only explicit foreground control reserves the shortcut and shows an immediate Stop button. Esc pauses new input across the account and opens one confirmation panel. Continue clears the pause. Choosing Stop ends control and blocks new sessions. Interrupted requests can be partially delivered and an in-flight browser may close. Inspect the result before deciding what to do next. A lost panel or timeout never grants consent. To enable a new countdown, double-click **Resume Mac.command** or run `./mac-opencode resume` in a terminal and type `RESUME`. This never replays a previous action. An already delivered click or request cannot be undone.

A native session ends when its target comes to the foreground. Stop with computer_indicator before changing targets. Close browser sessions with computer_browser close. Browser profiles are temporary. Native input is exclusive. Up to six browser sessions can share the screen subject to capacity checks. The indicator closes on session cleanup or after 90 seconds without an action. OpenCode hooks revoke the chat binding on idle, error or unrelated tool use. When using raw MCP without the plugin, dedicate a separate server to each client and end control explicitly.

The Accessibility helper may inspect multiple windows in the selected process. The window and query filters narrow the returned snapshot. A truncated snapshot is read-only. Text replacement verifies the AX value, not persistence on disk. UI content and page text may reach the chosen model provider. Use only trusted applications and authorized data.

See [browser controls](MAC_BROWSER.md) and [capture and OCR](MAC_VISION.md). Optional coordinate input is experimental. Use **Mac Permissions.command** in the same launching context to request Screen Recording and event posting. A grant to Terminal can apply to other programs it launches. These extra permissions are unnecessary for disposable browsing and AX text editing. Verify each action before retrying. The foreground tools use the launching application's permissions. A shared tab requires explicit per-tab user consent. The Windows CLI and elevated Windows broker remain platform specific.

## Foreground mode

The normal launcher leaves global mouse, keyboard, focus and screen tools out of the MCP tool list. To opt in for a dedicated interactive session, launch `./mac-opencode --foreground`. Close that process and use the normal launcher to return to background mode. This switch controls this MCP adapter only. OpenCode can have other tools. Only use foreground mode when the user requests it. Moving the real cursor, focusing windows and typing can interrupt their work. Keep the active PID pinned. A foreground session excludes background writes and browsers. Use `computer_indicator` with action `stop` before switching modes.

- Inspect the active window with `computer_ui_tree`, `computer_find`, `computer_highlight` and `computer_wait`. Use AX role names. Set details on find for a single value. Check truncation.
- Use `computer_focus` with a PID or unique title. Use `computer_tap` with a fresh ref or a unique name. `computer_click`, `computer_move`, `computer_drag` and `computer_scroll` use main-display points measured from the top left. Drag uses to_x and to_y. Prefer a small region and recheck after changes.
- `computer_press` accepts chords such as cmd+l. `computer_type` emits Unicode text and maps newlines to Enter. Esc is reserved. A posted event is not proof of success.
- `computer_screenshot` returns a PNG. `computer_read_text` uses local Apple Vision OCR. These tools and `computer_see` can read a region of the primary display including overlapping windows. Screen contents or extracted text can reach the model provider.
- Optional local image questions use llama.cpp. Install llama-server, run `bash install-vision-mac.sh install` for the multi-GB pinned Qwen model, then `bash install-vision-mac.sh serve` in a dedicated terminal. The installer verifies the same hashes as the Windows installer. The tool sends the region only to the configured loopback service on port 19472. For background browsing, use computer_browser with action see and a question. It uses only a disposable browser viewport and requires no Screen Recording permission. Stop that server with Ctrl+C.

## Inactive apps

Use `computer_background` for AX checkbox toggles, row or radio selection, expansion and collapse, and vertical scrolling by increments on a writable scroll bar. Read a new tree after each mutation. Native support depends on the target control. If unavailable, stop and report the limitation. Never silently switch to foreground input.

## Validation

Run `node src/verify.js` and `TMPDIR="$(cd "$TMPDIR" && pwd -P)" node test/run.mjs`. Use `node test/mac-labels.mjs`, `node test/mac-hooks.mjs`, `node test/mac-smoke.mjs`, `node test/mac-cancel.mjs`, `node test/mac-indicator.mjs --gui`, `node test/mac-browser.mjs` and `node test/mac-web-flow.mjs` for focused checks. Run GUI tests sequentially. For live browser checks run `node test/mac-sites.mjs --live 5 6 7 8`. This visits Wikipedia, Selenium's public test form, Hacker News and The Internet. It submits test strings only. Tests use OpenCode with a scripted loopback model provider.

For a desktop test, prepare a disposable Finder folder named MacTest-123 containing alpha.txt and beta.txt. Open two disposable TextEdit documents named OpenCode-first.txt and OpenCode-summary.txt. The first must contain exactly the Russian greeting specified in test/mac-desktop.mjs, the second must be empty. Use a separate Calculator in its initial state. The current test expects Russian or English button labels. Replace the numeric PID placeholders below with the actual test process IDs. Keep test windows inactive. The last scenario reads Wikipedia and writes a prepared summary after checking article facts.

```sh
node test/mac-desktop.mjs 14239 TEXTEDIT_PID CALCULATOR_PID MacTest-123 OpenCode-first.txt OpenCode-summary.txt
```

Use `node test/mac-sites.mjs --live preview permissions tab` for a loopback Canvas preview test, a permission check and a real native messaging host with a simulated extension. Use `node test/mac-sites.mjs --live extension model` for the isolated extension and local vision checks after [setup](MAC_BROWSER.md). Run `node test/mac-sites.mjs --live safety` for a headless tool-list check. Use `node test/mac-sites.mjs --live --allow-foreground native foreground` only on a dedicated test desktop. This opens temporary AppKit windows and exercises real mouse and keyboard input. Use `node test/mac-pause.mjs --headless` to simulate Esc with private markers and no visible panels. Use `--gui` for the isolated dialog test.

Manually test physical Esc during countdown and active control. Check Continue and then repeat with Stop. Check that the next write is refused until an interactive resume and that a new session counts down again.
