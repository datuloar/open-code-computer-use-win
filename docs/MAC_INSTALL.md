# Optional macOS menu app for OpenCode

For another client, follow the [standalone MCP instructions](MCP.md#macos).
They use the same helpers without registering a plugin in OpenCode.

Use macOS 14.2 or newer. Install Node.js 18+ and OpenCode. The app expects Node in Homebrew or /usr/local/bin and looks for OpenCode there or in ~/.opencode/bin. Set up your provider in OpenCode. The menu app manages integration, while the actual tasks run inside OpenCode.

## From the macOS archive or a checkout

Download the `-macos.tar.gz` source archive from [Releases](https://github.com/datuloar/open-code-computer-use/releases/latest).
Extract it and open Terminal in the `opencode-computer-use` folder. The archive preserves
the executable permissions on the launchers. You can also use a Git checkout.

Install Xcode Command Line Tools. Run `./install-mac.sh` to build an ad hoc signed app in ~/Applications and connect the installed runtime. No windows are opened during installation. Restart OpenCode. Launch OpenCode Computer Use from Applications to use the OC menu without Terminal. Use Diagnostics or Self-test to inspect readiness. Quit closes only the menu app.

Quit the menu app and OpenCode before running `./uninstall-mac.sh`. This disconnects the integration and moves the installed app to a hidden recovery directory under ~/Applications. The script prints the directory. Remove it after confirming success. Separate tab registrations, permissions, model weights and backups are preserved. For a build installed by hand, use Disconnect in the menu before moving the app to Trash.

Changes target `$XDG_CONFIG_HOME/opencode/opencode.json` or ~/.config/opencode/opencode.json. A private backup is written beside existing JSON on install and removal. Disconnect preserves unrelated changes. An existing computer registration, custom OPENCODE_CONFIG or JSONC requires manual review. Use the process-local launcher instead. The installer refuses an existing application. If a config conflict occurs after the build, use Connect in the menu after resolving it.

## Diagnostics

Use `node src/mac-setup.js doctor` or `node src/mac-setup.js self-test`. Diagnostics are relative to the running copy. Optional checks may report false for browsers, permissions, host registration and model availability. Permission checks reflect the launching context. Use the installed app's menu to check the installed runtime. The self-test covers the background MCP surface, offline OCR and Unicode handling without desktop interaction. For standalone macOS privacy permissions follow [setup](MAC.md). Use one installation path. Do not mix the persistent integration with a launcher from another checkout.

## Distribution

Run `bash package-mac.sh` to create an architecture-specific local DMG in dist. Supply a new absolute .dmg path to change its location. The local build has an ad hoc app signature and is for development. It is not a trusted distribution build. The image contains the menu app with the exported runtime and compiled helpers. Copy the app to Applications before connecting. OpenCode and Node are separate prerequisites.

For release, configure a Developer ID Application identity in the keychain and set OCU_SIGN_IDENTITY. Set OCU_NOTARY_PROFILE only when explicitly authorizing submission to Apple. This uses a preconfigured notarytool keychain profile to submit the signed app archive and signed image, wait for processing and staple and validate each ticket. Keep credentials outside the checkout. Without that profile there is no submission. Verify Gatekeeper on a clean Mac before distributing.
