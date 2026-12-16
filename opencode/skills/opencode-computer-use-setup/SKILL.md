---
name: opencode-computer-use-setup
description: Install, update or troubleshoot OpenCode Computer Use on Windows, including missing computer tools, shared Chrome or Edge tabs and native host registration. For desktop tasks use opencode-computer-use.
---

# Set up OpenCode Computer Use

Work from the permanent installation of `datuloar/open-code-computer-use-win`. For a first
install use a verified GitHub release or checkout. Read `AGENTS.md` and `docs/AGENT_SETUP.md`
in that folder. Avoid configuring a second copy if the current one moved or the MCP name
belongs to another server.

## Diagnose first

Run `node src/doctor.js` there, adding `--tabs` for signed-in tabs. For custom paths pass
`--config-dir <folder> --config <file>`. This checks files and optional host registration.
Keep provider settings, tokens, private URLs, window titles and raw config out of the report.
A static check cannot establish a live connection or browser approval.

- If `server` is `different`, locate the configured installation before updating. Keep
  a disabled server disabled unless the user asks to enable it.
- For missing tools check `opencode mcp list` and `opencode debug skill`, filtering their
  output locally for `computer` and the two skill names. Check for project overrides
  and skill permissions. BackgroundOnly intentionally exposes three computer tools.
- For an update verify a clean checkout and the requested release. Keep the existing
  mode by omitting `-Mode`. Preserve providers, models, the countdown and unrelated tools.
- Run `node src/verify.js` and `node test/run.mjs` before installing. Use Windows
  PowerShell with `-NoProfile -ExecutionPolicy Bypass -File .\install-opencode.ps1`.
  Choose `-Mode BackgroundOnly` for background-only requests or `-Mode Both` for both.
  Pass custom paths through `-ConfigDir` and `-ConfigPath`. Record the backup location.

## Shared tabs

For a requested browser integration, run `install-tabs.ps1` from that same folder, then
`install-tabs.ps1 -Check`. Give the user the absolute `src\extension` folder to load
unpacked at `chrome://extensions` or `edge://extensions`. After updating, reload the card.
Never edit browser preferences, copy sessions or attach a debugger to a personal profile.

For “no matching share”, check the selected browser and exact HTTPS origin. Ask the user
to click the extension on one page, then switch tabs in that window. WAIT means switch,
ON means ready. Returning to the page revokes access. Use `follow` on a hyperlink ref
for same-origin links, including supported JavaScript and new-tab destinations. It replaces
the shared page. If the route is ambiguous, stop. Never run page code as a workaround.

## Verify

Repeat the diagnostic, restart OpenCode when needed and confirm the live server and both
skills. Use a read-only `computer_windows` call when verifying tools. Report which checks
ran, mode, backup location and any remaining browser step. Leave input testing to a
dedicated fixture. For removal use the original installers with `-Uninstall` only for
the components the user asked to remove.
