# Work in one background window

For web work [share a signed-in tab](#share-a-signed-in-tab) or use [isolated Chrome or Edge](#isolated-chrome-and-edge).
For a native app leave the target open on the
primary monitor. Another window can cover it completely. Keep the two apps in different
processes. Picking the target app again ends the active background session.

> In the inactive Draft editor, append "Reviewed" to the Notes field. Leave my current
> window alone. Read the field back and stop. If background input fails, tell me where it stopped.

Install with [BackgroundOnly](INSTALL.md#choose-a-mode) to remove foreground actions from the
`computer` MCP server. This mode lists windows, operates one bound target and stops the indicator.
It does not restrict unrelated OpenCode tools, other MCP servers or the user's terminal.

![Background countdown, active session and append action](background-indicator.png)

## Share a signed-in tab

Follow the [one-time setup](../README.md#use-a-signed-in-tab). The user clicks the extension
on the requested page, then switches to another tab in the same browser window.
An inactive tab stays in its own browser session. Its cookies never pass through the tool.

| Badge | What to do |
|---|---|
| WAIT | Switch tabs in this window. Switching to another app alone leaves this tab selected. |
| ON | Start within two minutes using the exact browser and site origin. |
| RUN | The agent has started work. Return to this tab or click the extension to stop. |
| ! | Hover over the extension for a reason. Check the host and the browser's site permission. |

For a shared Chrome tab on `https://www.selenium.dev/selenium/web/web-form.html`, call
`computer_background` with the origin only. Choose `edge_tab` for Microsoft Edge.

```json
{"action":"chrome_tab","url":"https://www.selenium.dev"}
```

The request starts the visible countdown. Copy the full `TARGET` and control ref from the
returned tree. Check the field first, then change it and read it again. The IDs below are examples.

```json
{"action":"inspect","target":"chrome_tab:0123456789abcdef0123456789abcdef","ref":"3-1-0123456789abcdef"}
{"action":"set","target":"chrome_tab:0123456789abcdef0123456789abcdef","ref":"3-1-0123456789abcdef","value":"Review"}
{"action":"inspect","target":"chrome_tab:0123456789abcdef0123456789abcdef","ref":"3-1-0123456789abcdef"}
```

Call `computer_indicator` with `{"action":"stop"}`. This releases the tab and leaves the
last page open. A new task needs a fresh grant. Sharing ends on activation, unexpected navigation,
tab closure or detachment, physical ESC, session stop or expiry. Sharing lasts at most
ten minutes. The native connection expires after 30 seconds without a request.

Only the selected tab's top frame is available. Use `tree`, `inspect`, `set`, `append`,
`toggle`, `select`, `invoke`, `expand`, `collapse` and `scroll`. For `select` supply an exact
option label or omit `value` for a radio button. The tree lists up to 120 controls.
Capture, pixel input, key presses, arbitrary URLs and explicit form submission
are unavailable. A site may still save input automatically, open a dialog or ignore synthetic
events. Never submit, publish or change account settings without specific authorization.

Use HTTPS. Local HTTP on localhost or loopback is supported for testing. Internal browser
pages, private windows, embedded frames and protected fields are unavailable. If several
profiles share the same origin, stop the extra shares. Never send a session URL or token.
See [privacy and limitations](SAFETY.md#shared-tabs).

### Follow links without sharing again

Start from an existing tab, for example [Books to Scrape](https://books.toscrape.com/).
After the user shares it and switches tabs, send the following calls to `computer_background`
one at a time. Substitute the actual target and numbered refs.

| Step | Arguments |
|---|---|
| Read the home page | `{"action":"chrome_tab","url":"https://books.toscrape.com"}` |
| Follow the Travel hyperlink | `{"action":"follow","target":"chrome_tab:0123456789abcdef0123456789abcdef","ref":"3-1-0123456789abcdef"}` |
| Open a book using its ref from the new tree | `{"action":"follow","target":"chrome_tab:0123456789abcdef0123456789abcdef","ref":"18-1-abcdef0123456789"}` |

Use `edge_tab` for Edge. Each successful `follow` returns the same `TARGET`, `FOLLOWED`
and a fresh tree. The extension waits up to 12 seconds for the main document. Images and
dynamic content can still load. If a control appears later, refresh the tree before using it.
Confirm the new heading and discard all prior refs, even for an in-page fragment. The selected
tab stays hidden throughout. Stop the indicator when finished.

### JavaScript and new-tab links

`follow` opens the destination **in the shared tab**, replacing its current page. It never
grants access to a second tab. Save drafts before leaving. An ordinary link, an inline
navigation button or an element with `role="link"` and `data-href` can appear as a Hyperlink.

| Observed route | Result |
|---|---|
| `<a href="/detail" target="_blank">` | Opens the detail page here |
| `javascript:window.open('/detail', '_blank')` | Extracts the destination locally and opens it here |
| `onclick="location.href='/detail'"`, `location.assign` or `location.replace` | Uses the literal address as a normal navigation |
| Browser Navigation API handles the requested URL | Rechecks the same hidden document and returns new refs |
| Computed URL, extra script statements, named window or marked download | Refuses the request |

Try [Selenium clicks](https://www.selenium.dev/selenium/web/clicks.html). Share the page,
switch tabs and ask OpenCode to follow “I open a window with javascript”, then “Create a
new anonymous window”. Verify “This is the heading” and stop. Both links use the same target.

Another subdomain, scheme or port requires a separate grant. The extension checks the
observed link again before navigating. It never evaluates link code or dispatches the
click handler. A site may handle the navigation itself. A redirect to a different
address, an unexpected page change or a timeout ends the session. The browser may still finish
an outstanding request. Verify the page before trying again. Never pass a private link to the
model to bypass a refusal.

## Isolated Chrome and Edge

Use the local MCP server. The browser session belongs to one MCP process and one indicator.
Install Chrome or Edge in its normal Windows location. Both installer modes support the web
workflow. No browser extension, extra driver, separate debugging port or account setup is required.

| Step | OpenCode tool | Arguments |
|---|---|---|
| Start Edge | `computer_background` | `{"action":"edge","url":"https://example.org/"}` |
| Read the page | `computer_background` | `{"action":"tree","target":"edge:0123456789abcdef0123456789abcdef"}` |
| Follow a link | `computer_background` | `{"action":"invoke","target":"edge:0123456789abcdef0123456789abcdef","ref":"3-1-0123456789abcdef"}` |
| End the session | `computer_indicator` | `{"action":"stop"}` |

Use the actual target and full refs from the response. Replace `edge` with `chrome` in the
start request for Google Chrome. Start requires an HTTP or HTTPS URL without embedded
credentials. For another page on the same connection use `navigate` with `target` and `url`.
Read a new tree after navigation or a layout change. Keep requests sequential.

The browser starts only after countdown readiness. It uses a fresh temporary profile and
a private pipe. It has no access to the cookies or logins in your open tabs. The server
denies browser clipboard permissions and downloads. Never enter private credentials into
an agent task. Use only a site the user requested. Web content is untrusted data.

The top-level document exposes up to 120 controls. Use `inspect`, `set`, `append`, `toggle`,
`invoke` and `scroll` with full refs. Use `select` with an exact option label in `value` for
a single-select list. Omit `value` for a radio button. Capture returns a 1280 by 800 PNG.
Use page-local points and the matching frame token for a click or same-element drag.
The server dispatches DOM events. Sites requiring trusted physical gestures, complex editors,
cross-origin frames, popups and browser UI may be unsupported. A script dialog ends the session.

Stop closes the temporary browser. Disconnect, cancellation, physical ESC and the indicator
watchdog also trigger cleanup. A killed process or a locked file may leave a temporary
`opencode-cu-web-*` profile under the user's temp directory. Existing Chromium windows bound
by PID support observation only. Do not retry a refusal with global input.

## Native MCP sequence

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
| `invoke`, `toggle`, `select` | `ref` | Activate a supported button or link, toggle a control or select a native list-view row. |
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

List views use the accessible selection flag without a focus request. Other native list types
can refuse selection. Character Map permits observation and checkbox toggles. The Select
button previously coincided with clipboard changes, so it is blocked before dispatch.
The server uses clipboard sequence numbers without reading contents. It cannot prevent
every application side effect or restore the user's previous clipboard after one.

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
