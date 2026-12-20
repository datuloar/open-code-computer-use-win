# Connect a local MCP client

Use OpenCode Computer Use on **Windows or macOS** with a client that can start a
local process over standard input and output (stdio). OpenCode is optional. This setup
does not modify OpenCode, start a web server or require a model key in the MCP server.

[Codex](#codex) · [Claude Code](#claude-code) · [Cursor](#cursor) · [VS Code](#vs-code) ·
[Other clients](#other-clients) · [First check](#first-check)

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

## Sessions and stopping

The native OpenCode integration supplies instructions and cleans up control when a
chat goes idle. Standalone clients must **explicitly stop control** before changing
targets and when a task ends. Keep one server process per independent client. Never
copy owner or routing variables from another session.

- On Windows, use one active target per standalone server. The [parallel browser pool](BACKGROUND.md#parallel-browsers)
  and its capacity recommendations require the OpenCode plugin. Physical Esc stops input.
- On macOS, the default server supports [separate browser sessions](MAC_TEAM.md).
  Pass each `session` token only to its own calls, stop it and close it after use.
  Hold Esc to pause and choose Continue or Stop. [macOS controls](MAC.md#session-controls)

Only a person may resume after a stop. For more details, see the
[Windows safety guide](SAFETY.md) and [macOS permissions](MAC.md).
To disconnect, stop control, remove just this server entry in your client and reload it.
