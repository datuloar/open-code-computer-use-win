# Parallel browser activity on macOS

For a common interface across Mac and Windows, use [`--team`](MCP.md#parallel-agents).
Use the optional private key when separate MCP processes need to coordinate resource
locks and capacity. The ordinary macOS server also supports multiple sessions.

In [standalone MCP clients](MCP.md#sessions-and-stopping), use `session` and `browser`
in the default Mac mode. Open a session for each task and include its token in every
related call. Close the browser, then close the session. OpenCode prefixes these tool
names with `computer_`.

Disposable browser sessions share a compact activity board in the upper right. Each row has a stable letter from A through F, a color, an independent countdown and an action label. The first active row owns the common header and Esc hint. Rows compact when sessions close. The board ignores mouse input and does not activate the browser.

The board consists of adjoining nonactivating panels. Each helper checks visibility for its own row and uses a separate lifetime lock and private pipe. Losing one helper cannot acknowledge another agent's countdown. Closing one browser releases its row. Esc pauses the group and requests a decision. A confirmed Stop blocks further control until manual recovery. A shared tab or native target instead requires exclusive ownership.

Call `computer_browser` with `{"action":"sessions"}` to see the current MCP process's browser count, session limit and `agents`. Each reported disposable browser has an agent letter, requested engine (including `auto`), action and phase. Phases include `countdown`, `busy`, `ready`, `paused` and `error`. The report excludes page titles, origins, references, entered text and control credentials. A failure that terminates the session also removes its row. The visual board may include sessions belonging to other processes.

Local previews animate the agent's virtual pointer from the previous preview position to the action point. Drags pass through the drag origin and show a line to the destination. The illustration uses preview coordinates and does not sample or move the system pointer. Set `OPENCODE_CU_PREVIEW=off` to omit previews. The activity board remains required.

Run `node test/mac-team.mjs` on macOS to test six simultaneous indicator processes, refusal of a seventh, error reporting, removal of the header owner and slot reuse. The test compiles a private copy without window presentation or keyboard monitoring and uses synthetic labels. It does not launch browsers or exercise actual window visibility. See [browser controls](MAC_BROWSER.md) for capacity and live checks.
