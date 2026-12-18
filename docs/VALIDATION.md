# OpenCode Validation

Version 1.8.0 uses the native OpenCode package entry, the `opencode-cu` CLI,
`OPENCODE_CU_*` settings and its own Windows state and backend protocol.
The OpenCode theme is the default for every entry point.

## Run the checks

```powershell
node src/verify.js
node test/run.mjs
node src/cli.js self-test
node test/background-desktop.mjs
node test/browser-desktop.mjs edge
node test/browser-desktop.mjs chrome
node test/parallel-browser.mjs
node test/opencode-parallel.mjs
node test/paint-pair.mjs
node test/browser-scale.mjs
node test/efficiency.mjs edge
node test/efficiency.mjs chrome
node test/opencode-smoke.mjs
node test/opencode-smoke.mjs --background-only
node test/opencode-smoke.mjs --background-only --browser
```

Static and unit checks do not inject input. The desktop suite uses only its dedicated fixture
and preserves a report with numeric timings and the tested source fingerprint. The smoke test
uses an isolated OpenCode configuration and a loopback model fixture. A live model task requires
authorized provider usage and a visible fixture window.

Physical ESC, elevated input, secure desktop and additional monitors are separate checks.
Source comparisons do not establish task win rates against other products.

If Windows denies foreground during setup, `node test/background-desktop.mjs --interactive`
allows up to a minute to select each test window's title bar. Once the second window
is active leave focus, clipboard and pointer unchanged. The same assertions apply.

## Browser latency and text volume

Run `test/efficiency.mjs` separately for Edge and Chrome on an idle Windows desktop.
The fixture serves 160 controls on loopback. It checks a filtered open, paging, a disabled
control, a field edit and exact readback. It times one cold start, then records the median
and range of 11 calls per operation after one warm-up. To use Chromium's own composition
policy, set `OPENCODE_CU_COMPOSITING=browser` in the test process. Compare with `software`.
The profile is disposable. The test uses no external model.

The printed temp directory contains `report.json` and, on success, synthetic text in
`samples.json`. Count each string separately with the same tokenizer. For a known-field task
sum `open`, `inspect`, `append`, `verified` and `stop`. The catalog, prompts, other actions,
images, model output and provider-specific caching are separate. Random refs change the
counts slightly. For a 1.7.0 baseline copy only this test into a disposable 1.7.0 checkout.

On one Windows machine, the median Edge screenshot in 1.8.0 took 1,566.6 ms using the
browser policy and 49.5 ms using software composition. Chrome measured 1,508.9 and 49.6 ms.
An Edge field read took 19.0 and 18.7 ms respectively. The five known-field responses
measured 3,536 tokens on 1.7.0 and 257 on 1.8.0 with `o200k_base`. These results describe
the fixture. They cannot predict model latency, total billed tokens or task success.

## Parallel browser checks

Run each desktop test separately on an idle interactive desktop. Keep the keyboard,
pointer, active window and clipboard unchanged. The two-session tests need Chrome and Edge.

- `parallel-browser.mjs` routes two plugin sessions through one MCP process. The HTTP fixture
  withholds both responses until both requests arrive. It checks private profiles, foreign
  targets, redacted status, countdown reuse, cancellation, individual cleanup, group stop,
  foreground stability and the clipboard sequence. It holds a Windows read lock on one
  status file for 350 ms and checks that the field receives exactly one append.
- `opencode-parallel.mjs` runs a password-protected loopback OpenCode server with a local
  model fixture. It creates two OpenCode sessions, makes independent edits, stops Edge and
  checks the Chrome field before stopping Chrome. No provider account is required.
- `paint-pair.mjs` checks paired drags and local preview acknowledgements, then compares
  the two final frames. Keep the report folder for the replay and test images.
- `browser-scale.mjs` opens as many browsers as current capacity permits. It compares
  12 navigations with 180 ms of server delay at different concurrency levels, then
  checks resource exclusion and cleanup. Startup is measured separately. Results apply
  only to this loopback workload. Run on a machine with room for at least two browsers.
- Check physical ESC separately during a second countdown and during simultaneous work.
  Both browsers must close. A subsequent start must stay blocked until the user resumes.

## Version 1.8.0 local checks on December 18, 2026

[Release checks](benchmarks/2026-12-18-v1.8.0-checks.json) cover 13 pool checks,
queue sizing, two OpenCode sessions, 12 navigations and the native setup failure.
The release passed 113 unit tests. The last scale run took 3,081 ms with one worker
and 688 ms with six after startup. The first six profiles took 8,122 ms to open.

[Timing and text samples](benchmarks/2026-12-18-v1.8.0-efficiency.json) include the
1.7 baseline, both 1.8 composition modes, repeat measurements and two scaling runs.
The final `releaseCandidate` runs include the queue-size recommendation. Five responses
for one field totaled 262 tokens in Edge and 261 in Chrome after this change.
Reading all 160 elements took five responses and 4,591 tokens in Edge or 4,578 in
Chrome. The first 120 were accessible in 1.7. No full traversal comparison is possible.

The first OpenCode pair run encountered a Windows file lock on the status update.
The new bounded retry stages the status once and retries the file operation only.
Two subsequent OpenCode pair runs passed. Chrome and Edge each passed nine isolated
browser checks and thirteen shared-tab checks. Both OpenCode modes passed the isolated
and shared-tab smoke checks. The two drawing sessions reached identical final frames
after 24 drags. No paid model or physical ESC test was used.

The native background fixture runs failed during setup. Windows did not grant
foreground to the first fixture even with the extended interactive wait.
No native two-window checks completed on this build.

## Version 1.7.0 local checks on December 18, 2026

[Parallel run details](benchmarks/2026-12-18-v1.7.0-parallel.json) cover six real browser
profiles through the plugin hooks, two sessions in OpenCode with a local model fixture,
and 24 drag operations on the shared web canvas. The pool test passed all 11 checks.
The installed Chrome and Edge also passed 13 shared-tab checks each. The two OpenCode
shared-tab smoke tests passed. These checks do not exercise physical ESC.

The six-browser start took 8.26 seconds including the five-second announcement. With
the browsers already open, 12 local navigations with 180 ms of server delay per page
took 3.06 seconds with one worker, 1.59 with two, 1.13 with three, 0.89 with four and
0.68 with six. These are individual runs on one Windows machine. Real sites, model
response times and service limits can change the best level of concurrency.

The native two-window check was interrupted by a pointer position change after 13
checks. A separate attempt could not establish foreground ownership. Both runs are
recorded as failed. Neither failure is counted as a pass.

## Version 1.6.0 on December 16, 2026

The Windows contract check and 105 tests passed. The catalog contains 18 MCP tools in
6,974 UTF-8 bytes. The smoke tests used OpenCode 1.18.25 and a local model fixture.
The [shared tab test commands](#shared-tab-tests) exercise the installed browsers
headless in disposable profiles, one browser at a time.

| Browser | Checks passed | Windows samples | Foreground changes | Clipboard changes |
|---|---:|---:|---:|---:|
| [Chrome 159.0.8154.59](https://github.com/datuloar/open-code-computer-use-win/blob/v1.6.0/docs/benchmarks/2026-12-16-v1.6.0-chrome.json) | 18 | 4,003 | 0 | 0 |
| [Edge 159.0.4402.55](https://github.com/datuloar/open-code-computer-use-win/blob/v1.6.0/docs/benchmarks/2026-12-16-v1.6.0-edge.json) | 18 | 4,138 | 0 | 0 |

An [earlier Chrome run](https://github.com/datuloar/open-code-computer-use-win/blob/v1.6.0/docs/benchmarks/2026-12-16-v1.6.0-chrome-interrupted.json)
failed the focus check. It recorded one Windows foreground change in 4,158 samples. Its
browser checks found no new or activated tab during the link actions. The monitor could
not attribute the window change to a process. A [second run](https://github.com/datuloar/open-code-computer-use-win/blob/v1.6.0/docs/benchmarks/2026-12-16-v1.6.0-chrome-interrupted-2.json)
and a [third run](https://github.com/datuloar/open-code-computer-use-win/blob/v1.6.0/docs/benchmarks/2026-12-16-v1.6.0-chrome-interrupted-3.json)
each recorded five switches, in 4,108 and 4,129 samples respectively. An independent
observer classified every recipient on those two runs as a process that predated the test.
The cause remains unknown. All three runs recorded zero clipboard changes. The final
Chrome check used both monitors while the user kept a single window active. Polling
can miss brief changes. No personal profiles or clipboard contents were read.

- [Selenium clicks](https://www.selenium.dev/selenium/web/clicks.html) opened the XHTML test
  page through `javascript:window.open` and then the iframe example through `target="_blank"`.
  Both transitions used the original tab and the same grant.
- [The Internet](https://the-internet.herokuapp.com/windows) opened “New Window” in the shared
  tab. The checkbox, Selenium form and [book catalog](https://books.toscrape.com/) checks
  also passed.
- A local test account exercised an inline location assignment, an intercepted Navigation API
  route, stale references and a stalled image. Computed and mixed scripts were refused.
  A separate regression test holds the owner's stop file open while the backend stops.
- OpenCode found both skills in [Both](https://github.com/datuloar/open-code-computer-use-win/blob/v1.6.0/docs/benchmarks/2026-12-16-v1.6.0-smoke.json)
  and [BackgroundOnly](https://github.com/datuloar/open-code-computer-use-win/blob/v1.6.0/docs/benchmarks/2026-12-16-v1.6.0-smoke-background.json).
  Each run followed a JavaScript link in Edge, edited and verified a field, then stopped.
  Setup tests covered read-only diagnosis, distinct backups, rollback and preserving edited files on removal.

## Version 1.5.0 on December 16, 2026

The Windows contract check and 100 unit tests passed. The full catalog contains 18 MCP tools
in 6,967 UTF-8 bytes. The new `follow` operation uses `computer_background`.

Run the [shared tab tests](#shared-tab-tests) below, one at a time. The installed browsers
ran headless in disposable profiles. The test harness invoked the extension toolbar action
once per site and switched to a separate tab. After that, each browser kept the same target
for every link on the site.

| Browser | Checks passed | Windows samples | Foreground changes | Clipboard changes |
|---|---:|---:|---:|---:|
| [Chrome 159.0.8154.59](https://github.com/datuloar/open-code-computer-use-win/blob/v1.5.0/docs/benchmarks/2026-12-16-v1.5.0-chrome.json) | 15 | 3,328 | 0 | 0 |
| [Edge 159.0.4402.55](https://github.com/datuloar/open-code-computer-use-win/blob/v1.5.0/docs/benchmarks/2026-12-16-v1.5.0-edge.json) | 15 | 3,341 | 0 | 0 |

The fixture watched for new and activated tabs and checked document visibility and focus
after transitions. A Windows monitor sampled the foreground handle and clipboard sequence
without reading the clipboard. Sampling can miss very short focus changes.

- [Selenium](https://www.selenium.dev/selenium/web/web-form.html) accepted a text edit and
  restoration, then opened its index through the Return to index link.
- On [The Internet](https://the-internet.herokuapp.com/) the agent followed Checkboxes and
  verified the checkbox before and after restoring its state.
- On [Books to Scrape](https://books.toscrape.com/) it opened the Travel category, followed
  a book link from that page's new tree and checked the product heading.
- A local test account required an HttpOnly session cookie across two page loads. The checks
  also covered a fragment, a changed link, stale refs, an unexpected redirect and returning
  to the tab during an unfinished response. Personal profiles and logins were not used.

OpenCode 1.18.25 with a local model fixture passed in [Both](https://github.com/datuloar/open-code-computer-use-win/blob/v1.5.0/docs/benchmarks/2026-12-16-v1.5.0-smoke.json)
and [BackgroundOnly](https://github.com/datuloar/open-code-computer-use-win/blob/v1.5.0/docs/benchmarks/2026-12-16-v1.5.0-smoke-background.json).
It followed a link in Edge, used a new ref to edit the destination field, read the exact
value back and released the tab before an unrelated tool. The destination stayed open.

An early test reused a stale hyperlink ref after the page layout changed. The fixture
now refreshes the tree first. An isolated Chrome check also found that a cancelled load
could return a generic navigation error. The browser now checks the cancellation signal
before reporting that error. A unit test verifies that the request runs only once.

One Chrome run lost the share on the Selenium index. The extension had waited for every
resource to finish loading. It now checks the main document as soon as the browser has
parsed it. A regression test holds an image response open until an edit on the new page
succeeds. The original cause of the Selenium interruption was not independently confirmed.

## Version 1.4.0 on December 16, 2026

The contract check and 96 unit tests passed on Windows. The full catalog contains 18 MCP
tools in 6,928 UTF-8 bytes. The browser extension uses the existing background tool.

### Shared tab tests

Run `install-tabs.ps1` from the copy being tested. Run the following tests one at a time.
Omit `--live` for local checks only. Restore the permanent registration after testing.

```powershell
node test/tab-desktop.mjs chrome --live
node test/tab-desktop.mjs edge --live
node test/opencode-smoke.mjs --shared-tab
node test/opencode-smoke.mjs --background-only --shared-tab
```

| Browser | Checks passed | Windows samples | Foreground changes | Clipboard changes |
|---|---:|---:|---:|---:|
| [Chrome 159.0.8154.59](https://github.com/datuloar/open-code-computer-use-win/blob/v1.4.0/docs/benchmarks/2026-12-16-v1.4.0-chrome.json) | 9 | 1,848 | 0 | 0 |
| [Edge 159.0.4402.55](https://github.com/datuloar/open-code-computer-use-win/blob/v1.4.0/docs/benchmarks/2026-12-16-v1.4.0-edge.json) | 9 | 1,834 | 0 | 0 |

Installed browsers ran headless in disposable profiles. The test protocol loaded the packaged
extension and invoked its toolbar action on an existing page. It switched to another tab before
MCP work. The test observed document visibility and focus, sampled the Windows foreground
handle and compared clipboard sequence numbers without reading contents. Sampling can miss
brief changes. These runs did not use personal profiles or credentials.

- A local server admitted a test account using an HttpOnly session cookie. The agent
  appended Unicode text to the open document, verified the field, refused sensitive
  controls and lost access on tab reactivation. A second grant was revoked during countdown.
- On the [Selenium form](https://www.selenium.dev/selenium/web/web-form.html) the agent
  filled a text field, read the result, restored the field and refused form submission.
- On [The Internet](https://the-internet.herokuapp.com/checkboxes) the agent toggled a
  checkbox, verified its state and restored it. Both public tabs stayed hidden during work.

OpenCode 1.18.25 used a local model fixture in [Both](https://github.com/datuloar/open-code-computer-use-win/blob/v1.4.0/docs/benchmarks/2026-12-16-v1.4.0-smoke.json)
and [BackgroundOnly](https://github.com/datuloar/open-code-computer-use-win/blob/v1.4.0/docs/benchmarks/2026-12-16-v1.4.0-smoke-background.json).
Both runs used an existing Edge tab, verified the exact edit and released it before another
tool ran. The original document stayed open. Live model evaluation requires a separate run.

## Version 1.3.0 on December 16, 2026

The contract check and 90 unit tests passed on Windows with Node.js 24.19.0.
The full MCP catalog has 18 tools in 6,894 UTF-8 bytes.

### Real applications

The [native app observations](https://github.com/datuloar/open-code-computer-use-win/blob/v1.3.0/docs/benchmarks/2026-12-16-v1.3.0-native.json)
cover separate test instances. In 7-Zip File Manager 26.06 the agent selected two rows in
a disposable ZIP and checked the selected state after each action. In a separate run it
replaced the address with Unicode text, appended text and restored the original address
without pressing Enter. Windows Character Map refused Select before dispatch. The test
confirmed the field was unchanged, toggled Advanced view twice and verified restoration.

Neither target received focus in 1,965 samples during MCP work. The foreground changed
five times among other windows. The clipboard sequence stayed unchanged through closure.
Launching native applications can take focus before the agent starts. This happened at
7-Zip startup in the address test and in an earlier, interrupted Character Map test.
The address test kept another editor focused for 101 simulated typing updates.

### Chrome and Edge

The browser tests use the installed Windows browsers with a local HTTP page and an MCP
connection. They request the clipboard permission states without reading or writing any
clipboard contents. An independent monitor samples the foreground window handle and clipboard
sequence number throughout each test. Sampling can miss a very brief focus change.

| Browser | Checks passed | Samples | Focus changes | Clipboard changes |
|---|---:|---:|---:|---:|
| [Microsoft Edge 159.0.4402.55](https://github.com/datuloar/open-code-computer-use-win/blob/v1.3.0/docs/benchmarks/2026-12-16-v1.3.0-edge.json) | 9 | 1,061 | 0 | 0 |
| [Google Chrome 159.0.8154.59](https://github.com/datuloar/open-code-computer-use-win/blob/v1.3.0/docs/benchmarks/2026-12-16-v1.3.0-chrome.json) | 9 | 974 | 0 | 0 |

Both browsers denied clipboard permissions. Checks covered Unicode text, button results,
pixel clicks, option selection, checkbox state, password protection, concurrent edits, stale
frames and refs, cancellation during navigation and temporary profile removal. An earlier
run recorded foreground changes and failed. The table shows the completed repeat runs.

### Desktop tests

The [two-window suite](https://github.com/datuloar/open-code-computer-use-win/blob/v1.3.0/docs/benchmarks/2026-12-16-v1.3.0-background.json)
passed 16 checks. The foreground editor completed 189 simulated typing updates with no
deactivation, pointer displacement or clipboard sequence change. The covered window
received two list selections. Its test Copy button was never invoked. An earlier interrupted
run failed and was retained locally.

The [foreground suite](https://github.com/datuloar/open-code-computer-use-win/blob/v1.3.0/docs/benchmarks/2026-12-16-v1.3.0-opencode.json)
passed 40 checks on its dedicated test window. It covered countdown, ownership, stale targets,
cancellation and cursor restoration. Physical ESC remains a separate human check.

### OpenCode integration

OpenCode 1.18.25 used a local model fixture in [Both](https://github.com/datuloar/open-code-computer-use-win/blob/v1.3.0/docs/benchmarks/2026-12-16-v1.3.0-smoke.json)
and [BackgroundOnly](https://github.com/datuloar/open-code-computer-use-win/blob/v1.3.0/docs/benchmarks/2026-12-16-v1.3.0-smoke-background.json).
The restricted run started Edge, appended text, verified the field and stopped before the
next tool. Both runs checked skill discovery and mode-specific instructions.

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
