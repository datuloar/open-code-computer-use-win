# OpenCode Validation

Version 1.2.0 uses the native OpenCode package entry, the `opencode-cu` CLI,
`OPENCODE_CU_*` settings and its own Windows state and backend protocol.
The OpenCode theme is the default for every entry point.

## Run the checks

```powershell
node src/verify.js
node test/run.mjs
node src/cli.js self-test
node test/background-desktop.mjs
node test/opencode-smoke.mjs
node test/opencode-smoke.mjs --background-only
```

Static and unit checks do not inject input. The desktop suite uses only its dedicated fixture
and preserves a report with numeric timings and the tested source fingerprint. The smoke test
uses an isolated OpenCode configuration and a loopback model fixture. A live model task requires
authorized provider usage and a visible fixture window.

Physical ESC, elevated input, secure desktop and additional monitors are separate checks.
Source comparisons do not establish task win rates against other products.

## Version 1.2.0 on December 16, 2026

The Windows machine ran Node.js 24.19.0 and OpenCode 1.18.25. The contract check and
86 unit tests passed. The full catalog contains 18 MCP tools in 6,818 UTF-8 bytes.
BackgroundOnly publishes three tools and limits indicator actions to stop.

| Report | What the check covers |
|---|---|
| [Two-window test](https://github.com/datuloar/open-code-computer-use-win/blob/v1.2.0/docs/benchmarks/2026-12-16-v1.2.0-background.json) | 14 checks on two Windows Forms processes, one completely covering the other |
| [Foreground test](https://github.com/datuloar/open-code-computer-use-win/blob/v1.2.0/docs/benchmarks/2026-12-16-v1.2.0-opencode.json) | 40 checks on the primary 2560 by 1440 display, including countdown, ownership, cancellation and cursor restoration |
| [OpenCode with both modes](https://github.com/datuloar/open-code-computer-use-win/blob/v1.2.0/docs/benchmarks/2026-12-16-v1.2.0-smoke.json) | Plugin loading, window listing, background schema, foreground countdown and cleanup before another tool |
| [OpenCode with BackgroundOnly](https://github.com/datuloar/open-code-computer-use-win/blob/v1.2.0/docs/benchmarks/2026-12-16-v1.2.0-smoke-background.json) | Restricted catalog and instructions, skill discovery, window listing and stop |

During the background test, a timer appended characters to the focused foreground editor.
The test counted deactivations, compared its exact text, sampled the pointer position and
checked the clipboard sequence number before and after the background actions. The other
process received edits, a checkbox change, a button activation, a key, a click and a drag.
A concurrent field change during countdown prevented replacement. Switching to the target
closed the gate. The fixture saved the window capture locally. It is excluded from the repository.

Earlier runs found a missing native edit notification and focus changes with default Windows
Forms providers. Native edit and button handling now use targeted messages. The foreground
suite also exposed a test call without its session owner. The completed runs verify both
same-owner countdown enforcement and the rejection of anonymous input into an owned session.

The editor simulation does not reproduce physical keyboard use. The loopback tests call
the real OpenCode binary with a deterministic local provider. They do not measure model
quality, physical ESC, browser compatibility, game input or behavior in arbitrary applications.

## Version 1.1.0 on December 16, 2026

The Windows run used Node.js 24.19.0 and OpenCode 1.18.25. The contract check and 82 unit
tests passed. The serialized MCP tool list measured 6,494 UTF-8 bytes for 17 tools.

The [desktop report](https://github.com/datuloar/open-code-computer-use-win/blob/v1.1.0/docs/benchmarks/2026-12-16-v1.1.0-opencode.json)
records 40 passing checks on a 2560 by 1440 primary display. The fixture selected the second
duplicate, rejected stale references, detected a field change during typing and refused a
changed click target after countdown. A native button invocation left the cursor in place.
The fixture sampled the visible guide while retaining keyboard focus. Earlier runs exposed a
drag validation order issue and a focus change during preview. One run also stopped after the
pointer moved. The final count covers the completed run only.

The [OpenCode report](https://github.com/datuloar/open-code-computer-use-win/blob/v1.1.0/docs/benchmarks/2026-12-16-v1.1.0-smoke.json)
records the four loopback actions and confirms that OpenCode received the new tool schemas
and guidance. After an initial timeout, the test isolated data and state directories and
disabled automatic updates and model fetching. It uses no paid model.

The ESC persistence test uses an isolated marker. Physical ESC, elevated input, third-party
application behavior and live model decisions remain outside these results.

## Paint regression results: October 24, 2026

The [Paint task report](https://github.com/datuloar/open-code-computer-use-win/blob/main/docs/benchmarks/2026-10-24-paint.md)
records a saved colored rabbit, 130 MCP calls and the observed output overhead. The supervising
assistant used the real MCP server; the two OpenCode free-provider attempts returned HTTP 403
before any model step. Provider tokens and task cost remain unmeasured.

- Role selection, popup visibility and window-focus fixes: 79 unit checks and 32 isolated
  desktop checks passed, with a source fingerprint in the
  [desktop report](https://github.com/datuloar/open-code-computer-use-win/blob/main/docs/benchmarks/2026-10-24-v1.0.0-opencode.json).
- Shorter MCP reminders and dialog/canvas guidance: 79 unit checks passed. The
  [OpenCode integration report](https://github.com/datuloar/open-code-computer-use-win/blob/main/docs/benchmarks/2026-10-24-v1.0.0-smoke.json)
  confirms four completed tool steps, seven loaded guidance checks and cleanup before file access.

Popup checks retain refusal for covered targets, including another window owned by the same app.
Failed development attempts remain in local test folders. The final suite passed after fixing
the fixture and selecting the verified native popup ancestry rule. The reports describe these
specific checks; physical ESC and provider decision quality still require separate validation.

## Initial release results: October 19, 2026

- Static native package, skill and CLI contract: passed.
- Unit checks: 77 passed, zero failures.
- Isolated Windows desktop checks: 30 passed, zero failures.
- Actual OpenCode loopback integration: all four tool steps completed, automatic instructions
  loaded, all seven guidance checks passed, and control stopped before the ordinary file read.
- Installed `computer` MCP entry: connected; `opencode-computer-use` skill: installed.

The [desktop report](https://github.com/datuloar/open-code-computer-use-win/blob/main/docs/benchmarks/2026-10-19-v1.0.0-opencode.json)
records source SHA256 `b6826b8a7999ded3725050d7aad76d9c1a70ab92be2509b75c7fe15356ef0b6b`.
The [OpenCode integration report](https://github.com/datuloar/open-code-computer-use-win/blob/main/docs/benchmarks/2026-10-19-v1.0.0-smoke.json)
contains the tool and guidance outcomes without the local artifact path.

Two initial desktop attempts stopped because the pointer moved during the read-only wait check.
Their failed reports remain in the test temp directories. The uninterrupted repeat passed without
source changes or weakened assertions. The loopback fixture verifies tool integration and guidance;
it does not measure a provider model's success rate on arbitrary desktop tasks.
