import AppKit
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
guard CommandLine.arguments.count == 3, let seconds = Int(CommandLine.arguments[1]),
      let screen = NSScreen.main else { exit(1) }
let dialogWindow = NSPanel(contentRect:NSRect(x:0,y:0,width:450,height:150),styleMask:[.nonactivatingPanel,.titled],backing:.buffered,defer:false)
dialogWindow.title = "OpenCode Computer Use"
dialogWindow.level = .floating
dialogWindow.hidesOnDeactivate = false
dialogWindow.collectionBehavior = [.canJoinAllSpaces,.fullScreenAuxiliary]
let label = NSTextField(wrappingLabelWithString:CommandLine.arguments[2])
label.frame = NSRect(x:20,y:60,width:410,height:76)
dialogWindow.contentView!.addSubview(label)
class Actions:NSObject {
    @objc func cancel(){exit(1)}
    @objc func accept(){if dialogWindow.isVisible && dialogWindow.occlusionState.contains(.visible) && !escape() {exit(0)}}
}
func escape()->Bool { CGEventSource.keyState(.combinedSessionState,key:53) }
let actions = Actions()
let allow = NSButton(title:"Allow",target:actions,action:#selector(Actions.accept))
let cancel = NSButton(title:"Cancel (Esc)",target:actions,action:#selector(Actions.cancel))
allow.isEnabled = false
for (i,b) in [cancel,allow].enumerated(){
 b.frame = NSRect(x:20+i*205,y:14,width:196,height:36)
 dialogWindow.contentView!.addSubview(b)
}
dialogWindow.center()
dialogWindow.orderFrontRegardless()
let start = ProcessInfo.processInfo.systemUptime
var visible:Double?
Timer.scheduledTimer(withTimeInterval:0.025,repeats:true){_ in
 let now = ProcessInfo.processInfo.systemUptime
 if escape() || now-start > 45 {exit(1)}
 if !dialogWindow.occlusionState.contains(.visible){visible=nil;allow.isEnabled=false;return}
 if visible == nil { visible=now }
 let remaining = Int(ceil(Double(seconds)-(now-visible!)))
 allow.isEnabled = remaining <= 0
 allow.title = remaining > 0 ? "Allow in \(remaining) s" : "Allow once"
}
app.run()
