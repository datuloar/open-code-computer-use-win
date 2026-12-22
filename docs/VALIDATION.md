# Validate OpenCode Computer Use

## Windows and macOS

Run `node src/verify.js` and `node test/run.mjs` on either platform.
The package tests read the [client examples](MCP.md), launch the exported server over
stdio from a different working directory and verify the restricted tool list.
They do not install clients or send desktop input. To check a client, use its own
tool list and [request a window count](MCP.md#first-check).

On macOS, [build the helpers](MCP.md#macos) and run `node src/mac-setup.js self-test`
for MCP, offline OCR and Unicode. CI also builds and removes the OpenCode menu app in a
temporary home. The [team test](MAC_TEAM.md) uses synthetic sessions. Interactive
permissions, indicators and physical Esc require a logged-in desktop.

### Standalone browser teams

On an unlocked desktop with Chrome and Edge, run `node test/standalone-team.mjs`
and then `node test/standalone-team.mjs --separate`. The second test uses two
independent stdio connections and a temporary key. Both use local pages that reply
only after both browsers connect. They check the default countdown, distinct profiles,
resource conflicts, cross-session rejection, cancellation, independent edits and
disconnect cleanup. Run the tests separately from other desktop checks.

## Windows checks

```powershell
node src/cli.js self-test
node test/background-desktop.mjs
node test/background-desktop.mjs --windows --prepare-focus
node test/background-desktop.mjs --touch --prepare-focus
node test/background-desktop.mjs --windows --prepare-focus --routed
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

## Windows agents and Paint

Run each `--windows` check separately. The first uses two `--window-team` clients.
The second routes the same task through OpenCode session hooks. Both draw in two
fixture windows while a third window holds focus.

Add `--shared` to either window check to [share one window](MCP.md#share-one-window).
Two workers edit separate fields, then draw on separate controls. The test checks
the intersection of the actual mouse-down intervals, both pointer positions,
overlap refusals, local frame validity and revocation on resize. The report folder
contains the two cropped fixture images.

Run `node test/background-desktop.mjs --windows --prepare-focus --shared --real-apps`
with 7-Zip installed in Program Files. This opens a fresh archive dialog for a
temporary sample file. Two workers set and verify the archive name and volume size.
The test closes the dialog without submitting it. Append `--routed` to use OpenCode
session hooks. Leave focus and the mouse with the test fixture during each run.

Run `node test/background-desktop.mjs --touch --prepare-focus` separately to test
[paired touch](MCP.md#paired-touch-on-windows) on one native canvas. The fixture
counts Windows pointer IDs, movement while both are down and both releases. It
rejects overlapping paths before the countdown and checks that a stale frame
cannot send another pair.

For an app test, use one disposable document or two windows side by side.
Draw two straight strokes on white, separated by at least 12 pixels. For one
canvas, submit the same target and frame with both strokes. Capture each window before
and after the gesture. Run the following check once per stroke, replacing the
filenames and window-local endpoints with the ones from that test.

```powershell
node test/paint-native.mjs before.png after.png 260 494 770 494
```

When the strokes share a canvas, use the same two PNGs for both checks.
Each path must start on white and span at least 32 pixels along one axis.
At least 95% of its sampled pixels must show ink afterward.
Keep the captures local.

### Compare serial and concurrent reads

Run `node test/window-bench.mjs 1234 5678` with the process IDs of 2–6 authorized
visible applications. Each process must have one matching main window. The benchmark
opens a separate background-only MCP connection per process. It binds once and measures
six sequential and six parallel rounds of depth-10 tree reads in alternating order.
The report stores the source fingerprint, counts of element refs and timings in ms.
It omits window titles, text, PIDs and screenshots. Compare like-for-like counts and
window states. These timings measure observation only.

### Exercise two real applications

Run `node test/background-desktop.mjs --windows --prepare-focus --real-apps` on
an idle Windows desktop with 7-Zip File Manager installed under Program Files.
The test opens two instances in disposable directories and a typing fixture.
It checks each process and locates the address field by its exact contents.
Each edit can change the field's reference, so the test reads a fresh tree
before restoring the directory. It compares ten individual edit calls with four
batches. Timings include the same readback checks in both cases. It checks focus,
clipboard sequence and pointer position, and never submits the address. The test
stops on ambiguity or lost focus. After Esc, close any remaining test windows yourself.
Add `--routed` to use the OpenCode hooks. Keep reports local.

Run `node src/cli.js workspace --check` separately. It checks allocation, desktop
visibility, thread attachment and cleanup. Interactive launch, switching back and
running an app on that desktop need separate checks.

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

[Archived measurements and test reports](https://github.com/datuloar/open-code-computer-use/tree/v1.8.0/docs/benchmarks) are available with the release that recorded them.
