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

## Parallel agents

Use a current checkout of [main](https://github.com/datuloar/open-code-computer-use)
that contains `src/browser-team.js`. The 1.9.0 archives ignore `--team` and launch the
ordinary server. Check that the server identifies itself as `computer-team` and lists
only the three tools below before delegating.

For independent web tasks on Windows or macOS, register a second stdio server named
`browser_team`. Use the same Node command and absolute script path as above. Add
`--team` as a separate argument. This server exposes only `session`, `background` and
`indicator`. It controls disposable Chrome and Edge profiles. Native input and personal
tabs stay on the regular server and require exclusive access.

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
