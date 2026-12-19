# OpenCode Computer Use on macOS

## Setup

Use macOS 14.2 or newer in a logged-in graphical session. Install Xcode Command Line Tools, Node.js 18 or newer and OpenCode. Install Chrome, Edge or Chromium in /Applications for isolated browsing. Use a stable path for this repository.

1. Run `bash backends/macos/build-tools.sh` to build the indicator, window capture and input helpers.
2. For native apps, run `bash backends/macos/build.sh`. Move `backends/macos/Mac Window Control.app` to /Applications and open it. In System Settings → Privacy & Security → Accessibility, enable **Mac Window Control**. Replacing the locally signed app may require removing the old entry and adding it again. Skip this step for browser-only use.
3. Run `./mac-opencode mcp list` and check for **computer connected**. Run `./mac-opencode` or double-click **OpenCode Mac.command**. Configure a model provider with tool calling using `/connect` if needed. The launcher uses process-local configuration. It leaves existing OpenCode and Codex settings intact.
4. Ask OpenCode to list running apps using computer_windows. For a browser check, ask it to open https://www.wikipedia.org/ in a disposable profile, read the title and close the browser.

## Session controls

The first input starts a visible countdown in the upper right corner. The default is five seconds. OPENCODE_CU_ANNOUNCE_SECONDS accepts integers from 0 to 30. The indicator stays visible for subsequent operations on the same target. The active session reserves the Esc shortcut. Esc or the Stop button ends active control and blocks new sessions across the current Mac user account. To enable a new countdown, double-click **Resume Mac.command** or run `./mac-opencode resume` in a terminal and type `RESUME`. This never replays a previous action. An already delivered click or request cannot be undone.

A native session ends when its target comes to the foreground. Stop with computer_indicator before changing targets. Close browser sessions with computer_browser close. Browser profiles are temporary. Native input is exclusive. Up to six browser sessions can share the screen subject to capacity checks. The indicator closes on session cleanup or after 90 seconds without an action. OpenCode hooks revoke the chat binding on idle, error or unrelated tool use. When using raw MCP without the plugin, dedicate a separate server to each client and end control explicitly.

The Accessibility helper may inspect multiple windows in the selected process. The window and query filters narrow the returned snapshot. A truncated snapshot is read-only. Text replacement verifies the AX value, not persistence on disk. UI content and page text may reach the chosen model provider. Use only trusted applications and authorized data.

See [browser controls](MAC_BROWSER.md) and [capture and OCR](MAC_VISION.md). Optional coordinate input is experimental. Use **Mac Permissions.command** in the same launching context to request Screen Recording and event posting. A grant to Terminal can apply to other programs it launches. These extra permissions are unnecessary for disposable browsing and AX text editing. Verify each action before retrying. Personal browser tabs, Windows CLI commands and shared-tab extensions are outside this macOS port.

## Validation

Run `node src/verify.js` and `TMPDIR="$(cd "$TMPDIR" && pwd -P)" node test/run.mjs`. Use `node test/mac-labels.mjs`, `node test/mac-hooks.mjs`, `node test/mac-smoke.mjs`, `node test/mac-cancel.mjs`, `node test/mac-indicator.mjs --gui`, `node test/mac-browser.mjs` and `node test/mac-web-flow.mjs` for focused checks. Run GUI tests sequentially. For live browser checks run `node test/mac-sites.mjs --live 5 6 7 8`. This visits Wikipedia, Selenium's public test form, Hacker News and The Internet. It submits test strings only. Tests use OpenCode with a scripted loopback model provider.

For a desktop test, prepare a disposable Finder folder named MacTest-123 containing alpha.txt and beta.txt. Open two disposable TextEdit documents named OpenCode-first.txt and OpenCode-summary.txt. The first must contain exactly the Russian greeting specified in test/mac-desktop.mjs, the second must be empty. Use a separate Calculator in its initial state. The current test expects Russian or English button labels. Replace the numeric PID placeholders below with the actual test process IDs. Keep test windows inactive. The last scenario reads Wikipedia and writes a prepared summary after checking article facts.

```sh
node test/mac-desktop.mjs 14239 TEXTEDIT_PID CALCULATOR_PID MacTest-123 OpenCode-first.txt OpenCode-summary.txt
```

Manually test physical Esc during countdown and active control. Check that the next write is refused until an interactive resume and that a new session counts down again.
