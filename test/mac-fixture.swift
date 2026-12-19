import AppKit

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let fixtureWindow = NSWindow(contentRect:NSRect(x:0,y:0,width:510,height:350),styleMask:[.titled,.closable],backing:.buffered,defer:false)
fixtureWindow.title = "OpenCode fixture"
fixtureWindow.isReleasedWhenClosed = false
fixtureWindow.center()
let title = NSTextField(labelWithString:"Window Test 472")
title.font = .boldSystemFont(ofSize:26)
title.frame = NSRect(x:32,y:275,width:425,height:40)
let field = NSTextField(frame:NSRect(x:32,y:207,width:335,height:35))
field.setAccessibilityIdentifier("TestField")
let check = NSButton(checkboxWithTitle:"Test checkbox",target:nil,action:nil)
check.frame = NSRect(x:32,y:160,width:240,height:30)
class Actions:NSObject {
    @objc func mark() { title.stringValue = "Button pressed" }
}
let actions = Actions()
let button = NSButton(title:"Test button",target:actions,action:#selector(Actions.mark))
button.frame = NSRect(x:32,y:100,width:175,height:38)
class Pad:NSView {
    override func mouseDown(with e:NSEvent) {}
    override func mouseDragged(with e:NSEvent) { title.stringValue = "Drag verified" }
    override func scrollWheel(with e:NSEvent) { title.stringValue = "Scroll verified" }
}
let pad = Pad(frame:NSRect(x:32,y:16,width:410,height:70))
pad.wantsLayer = true
pad.layer?.backgroundColor = NSColor.systemTeal.cgColor
for child in [title,field,check,button,pad] as [NSView] {fixtureWindow.contentView?.addSubview(child)}
class FixtureDelegate:NSObject, NSApplicationDelegate {
  func applicationDidFinishLaunching(_ notification:Notification) {
    let menu = NSMenu()
    let item = menu.addItem(withTitle:"Fixture",action:nil,keyEquivalent:"")
    item.submenu = NSMenu(title:"Fixture")
    NSApp.mainMenu = menu
    fixtureWindow.setAccessibilityElement(true)
    fixtureWindow.setAccessibilityRole(.window)
    fixtureWindow.setAccessibilityTitle("OpenCode fixture")
    fixtureWindow.makeKeyAndOrderFront(nil)
    NSApp.activate()
    DispatchQueue.main.asyncAfter(deadline:.now()+0.5) {
        if NSApp.isActive { NSApp.hide(nil); NSApp.unhideWithoutActivation() }
    }
    if CommandLine.arguments.count == 2 {
        let path = CommandLine.arguments[1]
        try? String(getpid()).write(toFile:path,atomically:true,encoding:.utf8)
        Timer.scheduledTimer(withTimeInterval:0.2,repeats:true){_ in
            if FileManager.default.fileExists(atPath:path+".close") {exit(0)}
        }
    }
}
}
let delegate=FixtureDelegate()
app.delegate=delegate
Timer.scheduledTimer(withTimeInterval:160,repeats:false){_ in exit(0)}
app.run()
