# Unity Bridge for macOS

The package runs only in Unity Editor 6. It uses a per-project mailbox under Temp/OpenCodeBridge, with a new session identifier after each managed domain reload. No network listener, injected input, shell command or general C# evaluator is provided. The mailbox assumes a trusted project and local account. Anyone able to write to the project can issue these actions. Keep shared or untrusted checkouts outside this integration.

## Setup

Open the intended project and use Window → Package Manager → + → Install package from disk. Select `backends/unity/package.json` in this checkout. Unity records a local package dependency in the project's package files. Keep this checkout at a stable path. To undo, remove OpenCode Unity Bridge via Package Manager. No installation is needed in an exported player. Standalone players are unsupported.

Wait for compilation to finish. Pass the absolute project directory as `project` and a single `action` value. Use `status` first to check the Editor PID and scene. Native Accessibility is not required for this bridge. The first mutation starts the visible countdown. An active graphical Editor or busy Editor refuses mutations. Opening a scene or entering Play Mode may execute project code and Unity can change window focus.

| Action | Result |
| --- | --- |
| status | Editor PID, Unity version, active scene, foreground flag, compilation or transition flag, playing, paused and frame |
| hierarchy | Snapshot of loaded scene object paths with a truncation flag, capped at 500 entries, depth 24 and 128 characters per object name |
| play | Enter Play Mode from Edit Mode |
| pause | Pause the running game |
| step | Advance a paused game and check the frame counter |
| resume | Resume a paused game |
| stop | Return to Edit Mode |

Writes require a fresh status check before reporting success. If an editor reload, timeout or cancellation interrupts a call, inspect status before another action. A request already claimed may finish. A stalled Editor can leave temporary files until the project closes. Hierarchy paths are untrusted display strings, never selectors.

## Tests

Run `node test/mac-unity.mjs` for validation tests. Append an absolute project directory for read-only integration checks. Only for a disposable empty batch Editor, append `--disposable-batch` after the path to exercise all transitions. Never use that mode on a working project.

For an OpenCode integration test, launch an empty Unity 6 project named `unity-test` with `-batchmode -nographics -projectPath ABSOLUTE_PATH -logFile LOG_PATH` and the package installed. Set `UNITY_DISPOSABLE_PROJECT` to that absolute path. Run `node test/mac-sites.mjs --live unity` on a logged-in Mac. This verifies the process, status and hierarchy, then exercises play, pause, single-frame step, resume and stop with an OpenCode loopback provider. The fixture refuses nonempty Assets folders and interactive Editors.
