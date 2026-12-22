# Connect a local MCP client

Use OpenCode Computer Use on **Windows or macOS** with a client that can start a
local process over standard input and output (stdio). OpenCode is optional. This setup
does not modify OpenCode, start a web server or require a model key in the MCP server.

[Codex](#codex) · [Claude Code](#claude-code) · [Cursor](#cursor) · [VS Code](#vs-code) ·
[Other clients](#other-clients) · [First check](#first-check) · [Parallel agents](#parallel-agents)

## Prepare the computer

Install Node.js 18+ and extract the [release](https://github.com/datuloar/open-code-computer-use/releases/latest)
for your OS into a permanent folder, or use a Git checkout. Keep the whole folder.
Run the client and server in the same logged-in desktop session. A server inside WSL,
a container or a remote workspace cannot control the local desktop through this setup.

### Windows

Use the Windows ZIP and native Windows PowerShell 5.1. Open PowerShell in the folder
containing `package.json`. No build or OpenCode installer is required.

```powershell
node -p "process.execPath"
(Resolve-Path -LiteralPath .\opencode\mcp.js).Path
```

### macOS

Use macOS 14.2+, the `-macos.tar.gz` archive and Xcode Command Line Tools.
Open Terminal in the extracted folder. Build the helpers and run a local check.

```sh
bash backends/macos/build-tools.sh
bash backends/macos/build.sh
node src/mac-setup.js self-test
node -p "process.execPath"
printf '%s\n' "$PWD/opencode/mcp.js"
```

The self-test checks MCP, OCR and Unicode without posting input. Follow the
[Accessibility instructions](MAC.md#setup) for native windows. Browser-only work can
skip the Accessibility grant. Rebuild the helpers after updating the sources.
`install-mac.sh` connects the menu app to OpenCode, so skip it for standalone MCP.

## Choose the tools

The examples below start with `OPENCODE_CU_BACKGROUND_ONLY` set to the string `1`.
The server publishes `windows`, `background` and stop-only `indicator`.

| Server setting | Windows | macOS |
|---|---|---|
| `OPENCODE_CU_BACKGROUND_ONLY=1` | Inactive apps, isolated Chrome or Edge, explicitly shared tabs | Inactive apps through Accessibility |
| Variable omitted, other flags at defaults | Also enables foreground input, desktop capture and OCR | Adds browser, session and vision tools. Global input stays off |

For [browsing on macOS](MAC_BROWSER.md), omit the variable from the example and
restart the server. Check the published tools before sending a task. Background mode
can still change data. It applies only to this server. Other tools in your client keep
their own permissions.

## Configure your client

Replace the sample path with the absolute path from the preparation step. Windows
accepts forward slashes in the examples. On macOS use a path such as
`/Users/alex/Tools/opencode-computer-use/opencode/mcp.js`. If your editor cannot find
`node`, use the absolute Node path printed above as the command.

Add the `computer` entry alongside existing servers. If the name is taken, choose a
different one. Only add it in a workspace you trust. Review tool approvals in the client.

### Codex

Add this to your [Codex configuration](https://developers.openai.com/codex/mcp/)
in `~/.codex/config.toml`. Start a fresh session. With the CLI, `codex mcp get computer`
checks registration. Use the [first check](#first-check) to confirm a live connection.

```toml
[mcp_servers.computer]
command = "node"
args = ["C:/Tools/opencode-computer-use/opencode/mcp.js"]

[mcp_servers.computer.env]
OPENCODE_CU_BACKGROUND_ONLY = "1"
```

### Claude Code

Run this command in your project to register a [local stdio server](https://code.claude.com/docs/en/mcp).
Check it with `claude mcp get computer` and use `/mcp` in Claude Code.

```text
claude mcp add --scope local --env OPENCODE_CU_BACKGROUND_ONLY=1 --transport stdio computer -- node "C:/Tools/opencode-computer-use/opencode/mcp.js"
```

### Cursor

Merge the entry into [`.cursor/mcp.json`](https://cursor.com/docs/context/mcp)
in your project. Check that the server is enabled in the editor.

```json
{
  "mcpServers": {
    "computer": {
      "command": "node",
      "args": ["C:/Tools/opencode-computer-use/opencode/mcp.js"],
      "env": { "OPENCODE_CU_BACKGROUND_ONLY": "1" }
    }
  }
}
```

### VS Code

Use the [VS Code MCP configuration](https://code.visualstudio.com/docs/copilot/reference/mcp-configuration)
in `.vscode/mcp.json`. Run **MCP: List Servers** and start `computer`.

```json
{
  "servers": {
    "computer": {
      "type": "stdio",
      "command": "node",
      "args": ["C:/Tools/opencode-computer-use/opencode/mcp.js"],
      "env": { "OPENCODE_CU_BACKGROUND_ONLY": "1" }
    }
  }
}
```

### Other clients

Choose **local stdio**, set the command to `node` and pass the absolute path to
`opencode/mcp.js` as one argument. Set the environment variable as above. The entry
selects the backend by OS. A client that accepts only a remote HTTP URL cannot launch
this server. If you are writing a script, the [CLI](../README.md#cli-reference)
also runs without a chat client.

## First check

Start a new chat and ask for a read-only check.

> Use the computer server to list windows. Tell me only how many you found.
> Do not click, type, take screenshots or switch apps.

The `windows` tool lists windows on Windows and running GUI apps on Mac. Titles and
other results can reach your model provider even if the reply contains only a count.
Close sensitive windows before testing. The client may prefix tool names. For example,
OpenCode displays `computer_windows` for the server tool `windows`.

For a first edit, use an inactive test app with a disposable document. Give the agent
these instructions if your client supports project rules.

> Use background control only. Bind the inactive app by its observed PID, inspect the
> field, make the requested change and read it back. If focus changes, a target is
> ambiguous or an action fails, stop and report what happened. Never retry with global
> input. Call indicator with {"action":"stop"} when finished or on error.

## Parallel windows

On Windows, start a separate local stdio server with
`node C:\path\to\opencode\mcp.js --window-team`. Replace the path with your checkout.
Verify that initialization reports `computer-window-team`. Older versions can ignore flags.
This mode exposes `windows`, `session`, `background` and `indicator`.

1. Use `windows` to identify the inactive windows on the primary display.
   Call `background` with `{"action":"capacity","jobs":2}`. Use at most `recommended`
   additional workers. Six is the display limit. The recommendation also considers
   free memory, logical processors and space for visible countdowns.
2. On one connection, call `session` with `{"action":"open"}` once per worker. Pass
   its returned `session` on every worker call. With one stdio process per worker,
   omit the token and use the default session. No shared key is needed.
3. Each worker calls `background` with `{"action":"bind","pid":1234}` and its own
   observed PID. Add `window` to disambiguate by title. Keep its target and refs private.
   Reads use UI Automation or a window-local capture. By default, the first write reserves
   the whole window across processes and starts a countdown. To share a window,
   [select a different control per worker](#share-one-window) before writing.
4. Send calls sequentially per worker. Use `set` with a current ref for supported fields.
   For a drag, pass the latest `capture` frame and both endpoints in its coordinate system.
   Verify the result before continuing. `sessions` shows this connection's workers.
5. Call `indicator` with `{"action":"stop"}` for each worker. Disconnecting releases
   that connection. Physical Esc stops all workers. Focus, minimization or closure
   revokes control of that app. A covered pointer hides until its target is visible.

In the Windows OpenCode plugin use `computer_background` with `parallel:true` on
`capacity`, `bind` and `sessions`. The plugin supplies session identity automatically.
Omit the flag for subsequent actions on a bound target. Each agent calls
`computer_indicator` with `{"action":"stop"}` when done.

A delivered message does not guarantee that an app drew a line. Inspect a fresh capture.
Never switch to global input on a background refusal.

### Share one window

Use Windows v1.12.0 or later for every worker. Check that the `background` action
list includes `area`. Each worker needs its own session. Both can bind the same PID and
window title. Keep that window visible and another application focused.

1. Give each worker a different task and pointer name. For example, in the 7-Zip
   archive dialog, one worker can edit the archive name and another the volume size.
   Do not submit the dialog while either worker is editing.
2. In each session, find the intended control in the returned tree. Call
   `background` with `{"action":"area","target":"<target>","ref":"<ref>"}` using
   that worker's values. Selection does not send input. The first write reserves
   the control and starts the visible countdown. A duplicate, an overlapping
   control or a whole-window writer will be refused.
3. For `AREA field`, use `set`, `append` or private text editing. All steps and checks
   in a batch must use the same ref. Read `tree` and `inspect` again to verify the result.
   A changed field can have a new ref. Tab, Enter and shared commands are unavailable.
4. For `AREA surface`, call `capture` again. The top left of this new image is
   `0,0`. Use its frame for `click`, `drag` or `stroke`. Inspect the result with a
   fresh capture. Another worker can draw in its own control without invalidating yours.
5. Stop each worker before moving the window, changing the layout or submitting the
   form. A moved or resized control invalidates its binding. To change areas, stop
   and bind again.

For a drawing surface without a ref, first capture the whole window and select
`{"action":"area","target":"<target>","frame":"<frame>","x":120,"y":80}` with
a point inside the surface. The server selects the native child at that point.
For a single drawing surface, [paired touch](#paired-touch-on-windows) can send
both strokes in the foreground. Use separate windows if workers need independent
tools, selections or undo histories.
The reservation coordinates input. The app can still change other fields in response.

### Window batches

Use v1.11.0 or later with a Windows window team or a parallel OpenCode binding.
The ordinary single-window mode and browser tools keep their own catalogs.
For a named pointer, add `"label":"Forest","color":"#84E8AB"` to `bind`. The label
can contain 1–12 letters, numbers, spaces, dots, underscores or dashes. Begin with
a letter or number. Choose a six-digit RGB colour. The slot letter stays visible.

Use `batch` to run 1–8 operations on the same bound window. Supply the actual target
and fresh refs. Include the session token when using a private standalone session.
This example copies a source field into a destination and appends a suffix.

```json
{
  "action": "batch",
  "target": "48210:1234:133900000000000000",
  "steps": [
    {"action": "copy", "ref": "1-6-3a4fd82300be34b1"},
    {"action": "paste", "ref": "2-6-d27ac23fe110ac01"},
    {"action": "append", "ref": "2-6-d27ac23fe110ac01", "value": " (reviewed)"}
  ]
}
```

All step arguments are checked before dispatch. Each ref is resolved again before
its action. A stale ref, an unexpected result or cancellation stops the sequence.
Earlier writes remain. Some apps change the field's accessible name after typing.
For example, after editing a 7-Zip address, request a fresh tree and identify the
field again before restoring its value. Never replay a batch after an error.
A step that can only confirm delivery must come last unless
you can check the result with `expect`. After an uncertain write, the worker requires
an explicit `tree`, `capture` or `inspect` before it accepts another edit.

- `expect` compares the whole text of the same field or a different `check_ref`
  after a step. An empty string checks for an empty field. The response omits the
  actual text on both success and mismatch. A plain `inspect` returns the field.
- `toggle`, `select`, `expand`, `collapse` and `scroll` check the resulting control
  state. Scroll verification checks the direction of movement. `DELIVERED` alone
  leaves the outcome open.
- `copy` reads a whole unprotected text field into this worker's memory. `paste`
  replaces a whole field. Text is limited to 2,000 UTF-16 units. Stop discards it.
  The Windows clipboard remains untouched.
- `type` inserts `value` at a private caret, initially at the end of the field.
  Use `key` with `Ctrl+A`, `Ctrl+Home`, `Ctrl+End`, `Shift+Left`, `Shift+Right`,
  `Ctrl+C`, `Ctrl+V`, `Delete` or `Backspace` for private selection and editing.
  This changes text through the existing verified field writer. It cannot trigger
  app shortcuts, preserve rich formatting or edit a canvas. A changed field can
  invalidate the selection. Never copy sensitive data.
- For a canvas use a separate `stroke` call with a fresh `frame` and a `value`
  such as `"110 140 160 90 200 140"`. Use 2–32 local points within one native
  control. Long paths may need splitting. The pointer receipt distinguishes a
  change near the path, a change elsewhere and no change. Inspect the new image
  before continuing. A nearby change alone cannot establish that the drawing is right.

## Separate Windows desktop

From an interactive terminal on your normal desktop, use `opencode-cu workspace --check`
to create and release a temporary Win32 desktop without switching. Run
`opencode-cu workspace` with no arguments to open the launcher. Keep it running.
The MCP server cannot start or switch desktops.

1. Stop other workers. Choose **Enter agent desktop**. The private desktop has a
   small toolbar and no Explorer shell.
2. Use **Open app** to pick a local .exe for a desktop MCP client and for the app
   you want to test. Prefer programs that start fresh processes. If an app reuses
   its window on your normal desktop, stop and choose another program.
3. Start the task inside the new desktop. Normal countdowns and Esc still apply.
   Stop the agents before using **Back to my desktop**. You can enter again.
4. Save your documents and close the apps there. Return and choose **Finish**.

The desktop has a separate set of windows and a single foreground. Only the visible
desktop accepts automated input. This feature provides neither a separate sign-in
nor a security boundary. It shares files, network and the Windows clipboard with
your main desktop. Use a disposable VM for untrusted apps.

## Paired touch on Windows

Use the full Windows server on an interactive desktop for an explicitly authorized
foreground task. This mode sends two simultaneous finger contacts. It can move focus
between the windows. The background-only catalog and the two team servers omit this tool.

1. Start with one disposable canvas (v1.12.0+) or two windows side by side on the
   primary display. Choose the brush and colour. Keep both paths visible. The shared
   window or one of the separate windows must be in front.
2. Assign one stroke to each worker. One coordinator owns the desktop session.
   It calls `background` with `action: "bind"`, PID and optional title once per
   window, omitting `parallel`. Read the full `TARGET` identifiers.
3. Use `background` with `action: "capture"` for each target. Each result includes
   a PNG and a fresh `FRAME` key. Measure in pixels relative to the top left of that
   window, including its borders. Pick points inside the canvas, away from edges.
   For one canvas, use the same target and frame twice. Keep both paths on the same
   native surface. Their bounding boxes must be separated by at least 12 pixels
   horizontally or vertically. Account for the brush width when choosing the gap.
4. The coordinator calls `touch_pair` (OpenCode `computer_touch_pair`) once with
   both strokes. Each argument is one space-separated string in the order
   `target frame x y x y ...`. Each path accepts 2–32 points. This example uses one
   canvas. Substitute your observed identifiers and coordinates.

```json
{
  "a": "48210:1234:133900000000000000 62dcf8efde0c25611b09e456 180 480 420 340 560 480",
  "b": "48210:1234:133900000000000000 62dcf8efde0c25611b09e456 610 530 895 530"
}
```

5. The first gesture starts the normal countdown. Use the default desktop indicator,
   without a single agent label or cursor replacement. Both A and B appear for the
   gesture. The two paths start and end together. The coordinator can change palette
   selections with separate PID-pinned clicks between pairs.
6. Read each path's pixel-change count. For example, `32/33 samples` means pixels
   changed within three pixels of 32 of the 33 sampled positions. An app can change
   pixels by zooming. Capture each window again, check the actual ink on both paths
   and use the fresh frame for the next pair. The server warns if either path has no
   observed pixel changes. Stop on missing evidence, partial input or lost focus.
   Never replay a pair whose outcome is unknown. Call `indicator` with `action: "stop"`
   when finished. Physical Esc stops input.

The CLI command `touch-pair` takes the tokens from both paths as individual arguments
with a visible default desktop indicator. The command refuses broker mode, stale
frames, Chromium bindings and paths crossing another input surface.
On one shared canvas the two pointers use the same brush, colour and undo history.
Windows sends both contacts together. Support depends on how the app handles touch.
Two Paint 11.2609.441.0 windows completed ten pairs of strokes with different
paths. The test checked each canvas after every pair and both saved PNGs. Other
apps may pan, zoom or ignore touch. LibreOffice Draw 26.8.3.1 left the test page
unchanged with two contacts. A separate mouse drag produced a line. Do not retry
an ignored pair automatically or switch input methods without inspecting the page.
In Snipping Tool 11.2610.26.0 the gesture moved and scaled the image instead of
leaving two strokes.

## Visible Windows turns

Use the full Windows server for a visible demonstration in a desktop app. Each worker needs
its own stdio connection or native OpenCode session. Assign one letter A through F to each
worker and reserve the desktop for one worker at a time. Other workers can plan their steps
while they wait. A label identifies the current turn on screen. It grants no permissions.

1. Find the intended window with `windows`. Start `indicator` with `{"action":"start","agent":"A"}`.
   Wait for the countdown. If another client owns the desktop, wait for that worker to stop.
2. Check the window again with `ui_tree`. Use `tap` by name with the default click method,
   or `click` and `drag` with fresh points. The labelled pointer moves to the target.
   Keyboard input and UI Automation invocations send no mouse click.
3. Verify what changed and call `indicator` with `{"action":"stop"}`, including on failure.
   The next worker starts with its own letter and observes the current state from scratch.
   A physical Esc cancels control. Stop the handoff until the user resumes.

The CLI equivalent is `opencode-cu overlay --agent A`. Use `opencode-cu overlay --stop`
when finished. [Cursor colors](BACKGROUND.md#see-where-each-agent-clicked) match the browser
team. The regular unlabelled mode keeps its current movement speed. Background-only clients
and the browser team server have no foreground start tool.

## Parallel agents

Use [v1.10.0](https://github.com/datuloar/open-code-computer-use/releases/tag/v1.10.0)
or later. Version 1.9.0 ignores `--team` and launches the ordinary server. Before
delegating, check that the server identifies itself as `computer-team` and lists
only the three tools below.

For independent web tasks on Windows or macOS, register a second stdio server named
`browser_team`. Use the same Node command and absolute script path as above. Add
`--team` as a separate argument. This server exposes only `session`, `background` and
`indicator`. It controls disposable Chrome and Edge profiles. Use [window teams](#parallel-windows) for native apps.
Foreground input and shared tabs require exclusive access on the regular server.

| How your client launches MCP | Configuration |
|---|---|
| All workers share a single server process | Use `--team` alone. Give each worker a private session. |
| Each chat or worker launches a new server process | Set the same private `OPENCODE_CU_TEAM_KEY` in each team server's environment. |

If unsure, use the second option. Generate a key once on your own machine.

```sh
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

Keep the 64 lowercase hex characters in private client settings. Keep the key out of
source control, prompts and tool arguments. Anyone with the key on this computer can
join the team and start their own isolated browser. Use the same checkout, countdown,
browser limit and preview settings for all members.

For Codex, add a separate entry in your user configuration.

```toml
[mcp_servers.browser_team]
command = "node"
args = ["C:/Tools/opencode-computer-use/opencode/mcp.js", "--team"]

[mcp_servers.browser_team.env]
OPENCODE_CU_TEAM_KEY = "REPLACE_WITH_YOUR_PRIVATE_KEY"
```

For a JSON client, place the following entry **inside** `mcpServers` or the VS Code
`servers` object in private settings. In VS Code include `"type": "stdio"` in the entry.
For Claude Code use the same command, arguments and environment in your local MCP configuration.

```json
{
  "browser_team": {
    "command": "node",
    "args": ["C:/Tools/opencode-computer-use/opencode/mcp.js", "--team"],
    "env": { "OPENCODE_CU_TEAM_KEY": "REPLACE_WITH_YOUR_PRIVATE_KEY" }
  }
}
```

On Mac, leave `OPENCODE_CU_BACKGROUND_ONLY` and `OPENCODE_CU_MAC_WINDOWLESS` unset for
this entry. Both settings restrict ordinary browser navigation on macOS.
The keyed mode starts a local coordinator on demand. It uses a Windows named pipe or
a Unix domain socket on Mac. It opens no TCP port and shuts down after the last client
disconnects. Without a key, the team stays inside one MCP process.

### Give each worker its own browser

1. The coordinator calls `background` with `{"action":"capacity","jobs":7}`.
   Assign up to `recommended` independent tasks, subject to the client's own limits.
   If zero are available, wait. Capacity is an estimate. The client creates the agents.
2. Each worker calls `session` with `{"action":"open"}`. Keep the returned `session`
   private to that worker. Opening a session does not reserve a browser.
3. Call `background` with `{"action":"edge","session":"TOKEN","url":"https://example.org/","resource":"draft-42"}`.
   Replace `TOKEN` with that worker's token. Choose `chrome` for Chrome. Use the same
   resource key for writes to the same document. Another worker cannot reserve it until release.
4. Reuse the exact returned target and the same session for every action, for example
   `{"action":"tree","session":"TOKEN","target":"TARGET"}`. Keep calls sequential
   within each session. Other workers may proceed in parallel.
5. Monitor with `background` and `{"action":"sessions"}`. Progress shows letters and
   actions without exposing targets, field contents or session tokens.
6. Verify each result. On completion or error, call `indicator` with
   `{"action":"stop","session":"TOKEN"}` or `session` with
   `{"action":"close","session":"TOKEN"}`. Both retire the token. After cancellation
   check for partial changes before retrying. Disconnect clears that connection's workers.

The first action in each browser has a visible three-second countdown by default.
Set `OPENCODE_CU_ANNOUNCE_SECONDS` to change it or `OPENCODE_CU_MAX_BROWSERS` to limit
the team to 1–6 profiles. Idle team sessions expire after 60 seconds. Start a new session
after expiry. Physical Esc applies to the group. Never resume on the user's behalf.

## Sessions and stopping

The native OpenCode integration supplies instructions and cleans up control when a
chat goes idle. Standalone clients must **explicitly stop control** before changing
targets and when a task ends. Keep one server process per independent client. Never
copy owner or routing variables from another session.

- On Windows, the ordinary standalone server handles one active target. Use
  [team mode](#parallel-agents) or the [native OpenCode pool](BACKGROUND.md#parallel-browsers)
  for multiple browsers. Physical Esc stops input.
- On macOS, the default server supports [separate browser sessions](MAC_TEAM.md).
  Pass each `session` token only to its own calls, stop it and close it after use.
  Hold Esc to pause and choose Continue or Stop. [macOS controls](MAC.md#session-controls)

Only a person may resume after a stop. For more details, see the
[Windows safety guide](SAFETY.md) and [macOS permissions](MAC.md).
To disconnect, stop control, remove just this server entry in your client and reload it.
