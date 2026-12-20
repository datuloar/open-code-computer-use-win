# macOS CLI and MCP compatibility

Build the [macOS helpers](MCP.md#macos) first. Both the CLI and [local stdio server](MCP.md)
run without an OpenCode installation. The `cli` argument selects the command-line path
in the `mac-opencode` launcher.

Run `./mac-opencode cli --help` or `node src/cli.js --help`. The macOS CLI uses the same server, tool schemas, target checks, countdown and stop logic as the OpenCode adapter. Each invocation closes its own sessions on exit. Use `tools` to print the schemas for the selected mode. Output is JSON except for setup diagnostics, help, interactive recovery and the MCP stream.

## Windowless checks

```sh
./mac-opencode --windowless cli browser sessions
./mac-opencode --windowless cli browser capacity --jobs 3
./mac-opencode --windowless --local-vision cli vision model_test
./mac-opencode --windowless cli tools
```

Windowless mode allows session open/close, browser capacity and session reports, the synthetic local vision test and indicator stop. Dispatch rejects other actions even if the caller ignores the advertised tool list.

## Background control

```sh
./mac-opencode cli windows
./mac-opencode cli background sessions
./mac-opencode cli background bind --pid 123 --depth 4
./mac-opencode cli call computer_browser '{"action":"capacity","jobs":2}'
./mac-opencode cli batch
```

Replace 123 with an inactive PID. For `batch`, enter one JSON object per line. The first error ends the batch. Close stdin when finished. Do not pipe untrusted output into this command.

```jsonl
{"name":"background","arguments":{"action":"chrome","url":"https://example.org/"}}
{"name":"browser","arguments":{"action":"read"}}
{"name":"indicator","arguments":{"action":"stop"}}
```

Actual browsing displays the countdown and indicator. Use `mcp` to serve JSON-RPC on stdin/stdout. The CLI also accepts `browser`, `input`, `vision`, `session` and `indicator` followed by an action and pairs of flags and values. `call` takes any enabled tool and its JSON argument object. `doctor`, `self-test` and interactive `resume` call the macOS helpers.

## Windows request formats

The macOS `computer_background` tool accepts `chrome`, `edge`, `chrome_tab`, `edge_tab`, `capacity` and `sessions`. Browser starts return a target scoped to the current session. Supply that exact target for browser operations such as tree, capture, inspect, navigate, follow, set, click and drag. Use `to_x` and `to_y` for drag. The native macOS `computer_browser` interface remains available with its own spelling. Use indicator stop or browser close before starting another browser. Shared tabs require an explicit grant and retain their restricted action set.

Native bind and tree support depth and offset. A response that exceeds the byte budget includes `nextOffset`. Partial snapshots are read-only. Narrow the query to get a complete result before writing. Native capture requires a unique window. Native click and drag require explicit `./mac-opencode --targeted`, a fresh frame, and one eligible inactive window. Native key input uses `computer_input` with a fresh frame because events address the process rather than a single AX control. Browser key commands still take a ref. The legacy restricted environment setting `OPENCODE_CU_BACKGROUND_ONLY=1` limits the macOS server to its original subset and excludes these additional routes.

## Interactive desktop

Only on a dedicated desktop, use `./mac-opencode cli --foreground COMMAND`. This can move the pointer, change focus and type into the active app. Supported forms include `display`, `wait-window TITLE [seconds]`, `tree --numbered`, `find TEXT`, `inspect TEXT`, `tap TEXT`, `invoke TEXT`, `highlight TEXT`, `wait-control TEXT --seconds 5`, `focus PID`, `move X Y`, `click X Y`, `drag X Y X2 Y2`, `wheel -120`, `type TEXT`, `key NAME`, `keys cmd+l`, `shot [NEW.png]`, `read` and `see QUESTION`. Use `--region X Y W H` for image regions. Without a file, screenshots are base64 PNGs in JSON. Existing files are never overwritten.

The macOS CLI has no privileged broker, global clipboard commands, cursor replacement, detached overlay, held-key phases or arbitrary process launcher. Use the supported tool list for this platform. Background operations never fall back to foreground input.
