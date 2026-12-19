import AppKit

@MainActor final class Menu:NSObject,NSApplicationDelegate {
    private let item = NSStatusBar.system.statusItem(withLength:NSStatusItem.variableLength)
    private var running:Process?
    func applicationDidFinishLaunching(_ notification:Notification) {
        item.button?.title = "OC"
        item.button?.toolTip = "OpenCode Computer Use"
        let menu = NSMenu()
        for (title,key) in [("Connect to OpenCode","install"),("Diagnostics","doctor"),("Self-test","self-test"),("Disconnect","uninstall")] {
            let option = menu.addItem(withTitle:title,action:#selector(execute(_:)),keyEquivalent:"")
            option.target = self
            option.representedObject = key
        }
        menu.addItem(.separator())
        menu.addItem(withTitle:"Quit",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        item.menu = menu
    }
    func show(_ title:String,_ message:String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = message
        alert.runModal()
    }
    @objc func execute(_ sender:NSMenuItem) {
        guard running == nil, let operation = sender.representedObject as? String,
              let root = Bundle.main.resourceURL?.appendingPathComponent("opencode-computer-use") else {return}
        if operation=="install" || operation=="uninstall" {
            if operation=="install" && (root.path.hasPrefix("/Volumes/") || root.path.contains("/AppTranslocation/")) {
                show("Copy the app to Applications first","The installation needs a stable path.")
                return
            }
            let alert = NSAlert()
            alert.messageText = sender.title + "?"
            alert.informativeText = "This changes the computer integration in your OpenCode configuration. Existing JSON is backed up before each change."
            alert.addButton(withTitle:"Continue")
            alert.addButton(withTitle:"Cancel")
            guard alert.runModal() == .alertFirstButtonReturn else {return}
        }
        let p = Process()
        let pipe = Pipe()
        p.executableURL = URL(fileURLWithPath:"/usr/bin/env")
        p.arguments = ["node",root.appendingPathComponent("src/mac-setup.js").path,operation]
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:" + NSHomeDirectory() + "/.opencode/bin"
        p.environment = env
        p.standardOutput = pipe
        p.standardError = pipe
        p.standardInput = FileHandle.nullDevice
        p.terminationHandler = { process in
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            DispatchQueue.main.async {
                self.item.button?.title = "OC"
                self.running = nil
                self.show(process.terminationStatus==0 ? "OpenCode Computer Use" : "Check setup",String(decoding:data,as:UTF8.self))
            }
        }
        do {
            try p.run()
            running = p
            item.button?.title = "OC…"
        } catch {show("Cannot run Node",error.localizedDescription)}
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate = MainActor.assumeIsolated { Menu() }
app.delegate = delegate
app.run()
