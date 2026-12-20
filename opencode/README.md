# OpenCode plugin and local MCP server

[`mcp.js`](mcp.js) starts the Windows or macOS backend over stdio. Clients such as
Codex, Claude Code, Cursor and VS Code can [launch it directly](../docs/MCP.md).
Keep the full project folder on disk so the entry point can load its backend.

[`plugin.js`](plugin.js) adds OpenCode instructions and session cleanup.
Install the plugin for your operating system and restart OpenCode.

| Platform | Install | Runtime | Browser sessions |
|---|---|---|---|
| Windows | [PowerShell installer](../docs/INSTALL.md) | [Runtime skill](SKILL.md) and [background instructions](BACKGROUND.md) | [Browser pool](../docs/BACKGROUND.md#parallel-browsers) |
| macOS | [Menu app](../docs/MAC_INSTALL.md) or [launcher](../docs/MAC.md) | [macOS instructions](MAC.md) | [Browser sessions](../docs/MAC_TEAM.md) |

[Agent setup](../docs/AGENT_SETUP.md) · [Validation](../docs/VALIDATION.md) · [Publishing](../docs/PUBLISHING.md)
