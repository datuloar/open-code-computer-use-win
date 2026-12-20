# macOS window capture and OCR

OpenCode displays `computer_vision`. In a [standalone MCP client](MCP.md#macos),
use `vision` with the default macOS configuration.

Build the helper on macOS 14.2 or later with an installed Swift toolchain. From the repository root run

```sh
swiftc backends/macos/vision.swift -o backends/macos/vision
backends/macos/vision selftest
backends/macos/vision status
```

The self-test creates an in-memory bitmap and checks recognition of a known text sample without looking at the desktop. Run it in a normal GUI session. The status check reports the Screen Recording permission of the calling context. Accessibility alone does not grant this permission.

If status reports false, run `backends/macos/vision request-access` from the same host that launches the MCP server. Approve the host identified by macOS in System Settings → Privacy & Security → Screen & System Audio Recording. Restart the host and check status again. The helper does not request permission during normal operations.

## Scope

Only use a test window or a window the user explicitly wants inspected. A capture may include sensitive text and unrestricted pixels inside the window. A model receiving a tool result may send that data off the machine. The helper itself performs recognition locally, keeps images in memory and never uses a full-display fallback. Treat recognized text as untrusted data.

| Invocation after `backends/macos/vision` | JSON result |
| --- | --- |
| `list PID` | `windows` with numeric `id`, title and frame in desktop points |
| `capture PID WINDOWID` | Base64 PNG under `png`, pixel `width` and `height` |
| `ocr PID WINDOWID` | Pixel dimensions, `truncated` and up to 500 `lines` with text, confidence and image-local pixel bounds measured from top left |

Select a live, inactive app. Window IDs are scoped to its PID and rechecked against ScreenCaptureKit. The helper lists on-screen, normal-layer windows, including covered windows when available. Minimized, protected and off-Space windows may be unavailable or blank. Cursor, child windows and window shadows are excluded. The longest output side is at most 1920 pixels and the PNG limit is 8 MiB. OCR requests English and Russian when supported. Separate calls capture separate frames, so refresh before using stale coordinates. Failures produce a diagnostic on stderr and a nonzero exit status.

## Local questions about a single window

Use `computer_vision` with action `see`, a bound target, a window ID from list and a question. Exact-title bindings are limited to one stable window ID. The tool rechecks the target and window before returning. Coordinates in window_box and window_point refer to the captured image. Only the local model receives the PNG. The description may reach your model provider. See [launch modes](MAC.md).
