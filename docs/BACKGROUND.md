# Work in one background window

Ask OpenCode to change a specific app while you use another. Leave the target open on the
primary monitor. Another window can cover it completely. Keep the two apps in different
processes. Picking the target app again ends the active background session.

> In the inactive Draft editor, append "Reviewed" to the Notes field. Leave my current
> window alone. Read the field back and stop. If background input fails, tell me where it stopped.

Install with [BackgroundOnly](INSTALL.md#choose-a-mode) to remove foreground actions from the
`computer` MCP server. This mode lists windows, operates one bound target and stops the indicator.
It does not restrict unrelated OpenCode tools, other MCP servers or the user's terminal.

![Background countdown, active session and append action](background-indicator.png)

## MCP sequence

OpenCode prefixes the tool names with `computer_`. Standalone MCP clients use `windows`,
`background` and `indicator`. These examples use invented identifiers. Copy the full tokens
from your own results, including the number and depth in a ref.

| Step | OpenCode tool | Arguments |
|---|---|---|
| Find the process | `computer_windows` | `{}` |
| Bind one window | `computer_background` | `{"action":"bind","pid":1234,"window":"Draft"}` |
| Read the field | `computer_background` | `{"action":"inspect","target":"48210:1234:133900000000000000","ref":"12-6-94bdcb72878d2613"}` |
| Add text | `computer_background` | `{"action":"append","target":"48210:1234:133900000000000000","ref":"12-6-94bdcb72878d2613","value":"Reviewed"}` |
| Verify | `computer_background` | Repeat `inspect`. Check the full value, `valueStatus` and `truncated`. |
| Release | `computer_indicator` | `{"action":"stop"}` |

`bind` needs an observed PID. Add a title substring to choose between windows in the same process.
It returns `TARGET` and a numbered UI Automation tree. Keep the target token intact. It ties the
window handle to its PID and process start time. Every later action requires `target`.

| Action | Additional fields | Result or requirement |
|---|---|---|
| `tree` | optional `depth` from 1 to 20, default 6 | Refresh refs after a layout change. Up to 120 controls. |
| `inspect` | `ref` | Read state and up to 2,000 characters with password protection. |
| `set`, `append` | `ref`, `value` | Replace the whole field or add text at the end. Use an empty string with `set` to clear it. |
| `invoke`, `toggle`, `select` | `ref` | Activate a supported button or link, toggle a control or select an item. |
| `expand`, `collapse` | `ref` | Change a supported branch or list. |
| `scroll` | `ref`, `value` | Scroll a UIA container one page `up` or `down`. |
| `key` | `ref`, `value` | Send one key to a native child with known non-password status. |
| `capture` | none | Request a PNG of the bound window and its `FRAME` token. |
| `click` | `frame`, `x`, `y` | Send a left click inside the captured client area. |
| `drag` | `frame`, `x`, `y`, `to_x`, `to_y` | Drag within one native control. |

Supported keys are `Enter`, `Tab`, `Space`, `Escape`, `PageUp`, `PageDown`, `End`, `Home`,
`Left`, `Up`, `Right` and `Down`. A targeted Escape message has no effect on the physical ESC stop.

## What to verify

- The first MCP write starts the visible countdown. A session accepts one target. Keep calls
  sequential. Stop before changing apps, switching modes, using other tools or responding.
- `VERIFIED` means the field returned the exact new text. Both existing and resulting text must
  fit 2,000 UTF-16 code units. A change during the countdown cancels the write. Check that the
  application saved the result separately if saving was part of the task.
- `DELIVERED` means the action reached the provider or window procedure. Check actual app state.
  A timeout, dialog or focus change can follow a partial action. Observe again before any retry.
- Prefer refs. For pixel input, use **window-local** coordinates from a fresh capture. The origin
  is the top left of the entire image, including the title bar. Title bars and borders cannot
  receive pointer input. Some standard controls require refs because pointer input can take focus.
  The tool recaptures and compares the frame before acting. A blinking or animated window may
  change too often. Avoid pixel input in that case.

## Compatibility and privacy

This runs on your current Windows desktop. It sends UI Automation operations or messages addressed
to the selected window. It does not call global mouse or keyboard injection for background actions,
move your pointer, swap the clipboard or request foreground activation. The app can still raise a
dialog, request focus or change shared data on its own. Stop if that happens. Separate windows of
the same process cannot serve as the user's foreground app and the agent's target.

The [two-window test](VALIDATION.md) covers Windows Forms. Custom controls, browsers with separate
renderer processes, GPU surfaces, games, elevated apps and minimized windows may be inaccessible.
Use a normal, unlocked desktop. Never fall back to foreground automation without a new user decision.

Window titles, control names, values and captures can reach the configured model provider.
`capture` asks Windows to render the selected window with PrintWindow. It never substitutes a
desktop screenshot. Empty or oversized responses can fail, and an app may render an incomplete
frame. Check the image before using it. Avoid windows containing secrets.

## CLI

Run from the repository root in PowerShell. Use the actual observed PID, target and ref.
The CLI requires an explicit indicator before writes. The MCP server starts it automatically.

```powershell
.\bin\opencode-cu.cmd windows
.\bin\opencode-cu.cmd background bind --pid 1234 --window Draft
$target = '48210:1234:133900000000000000'
$ref = '12-6-94bdcb72878d2613'
.\bin\opencode-cu.cmd background inspect --target $target --ref $ref
.\bin\opencode-cu.cmd overlay --background $target
try {
    .\bin\opencode-cu.cmd background append --target $target --ref $ref --value 'Reviewed'
    .\bin\opencode-cu.cmd background inspect --target $target --ref $ref
} finally {
    .\bin\opencode-cu.cmd overlay --stop
}
```

CLI capture writes a PNG to the normal screenshot directory. Remove sensitive captures after use.
Physical ESC stops control until the user runs `.\bin\opencode-cu.cmd resume` and types `RESUME`.
