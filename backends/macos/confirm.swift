import AppKit
import Carbon.HIToolbox

let fm = FileManager.default
let directory = fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/OpenCodeComputerUse")
try fm.createDirectory(at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
let marker = directory.appendingPathComponent("human-stop")
let args = CommandLine.arguments
if args.dropFirst().first == "resume" {
    guard isatty(STDIN_FILENO) == 1, isatty(STDOUT_FILENO) == 1 else { exit(1) }
    print("Type RESUME to permit a new countdown.")
    guard readLine() == "RESUME" else { exit(1) }
    if fm.fileExists(atPath: marker.path) { try fm.removeItem(at: marker) }
    print("Ready for a new session.")
    exit(0)
}
guard args.count == 3, let seconds = Int(args[1]), (0...30).contains(seconds),
      let pid = Int32(args[2]), pid >= 0 else { exit(1) }
func locked() -> Bool { fm.fileExists(atPath: marker.path) }
func stopByUser() -> Never {
    let fd = open(marker.path, O_CREAT | O_EXCL | O_WRONLY, 0o600)
    if fd >= 0 { close(fd) }
    exit(42)
}
if locked() { exit(42) }
@Sendable func claim(_ name:String, _ mode:Int32) -> Bool {
    let fd = open(directory.appendingPathComponent(name).path, O_CREAT | O_RDWR | O_NOFOLLOW, 0o600)
    guard fd >= 0 else { return false }
    if flock(fd,mode | LOCK_NB) == 0 { return true }
    close(fd)
    return false
}
guard claim("owner",pid == 0 ? LOCK_SH : LOCK_EX),
      let slot = (0..<6).first(where:{ claim("panel-\($0)",LOCK_EX) }) else { exit(43) }
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
guard let screen = NSScreen.screens.first else {exit(1)}
let area = screen.visibleFrame
let panel = NSPanel(contentRect:NSRect(x:area.maxX-344,y:area.maxY-68-CGFloat(slot)*56,width:328,height:48),
    styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
panel.level = .floating
panel.isOpaque = false
panel.backgroundColor = .clear
panel.hasShadow = true
panel.hidesOnDeactivate = false
panel.collectionBehavior = [.canJoinAllSpaces,.fullScreenAuxiliary]
let view = panel.contentView!
view.wantsLayer = true
view.layer?.cornerRadius = 12
view.layer?.backgroundColor = NSColor(calibratedWhite:0.09,alpha:0.97).cgColor
func label(_ y:Int, _ size:CGFloat) -> NSTextField {
    let field = NSTextField(labelWithString:"")
    field.frame = NSRect(x:14,y:y,width:226,height:18)
    field.font = .systemFont(ofSize:size,weight:.medium)
    field.textColor = .white
    field.lineBreakMode = .byTruncatingMiddle
    view.addSubview(field)
    return field
}
let status = label(24,12)
let detail = label(5,12)
class Actions:NSObject { @objc func stop(){stopByUser()} }
let actions = Actions()
let button = NSButton(title:"Esc · Stop",target:actions,action:#selector(Actions.stop))
button.frame = NSRect(x:237,y:10,width:86,height:28)
button.bezelStyle = .rounded
view.addSubview(button)
let launch = ProcessInfo.processInfo.systemUptime
var visible:Double?
var pending = false
var announced = false
var last = launch
func escape() -> Bool { CGEventSource.keyState(.combinedSessionState,key:53) }
func validTarget() -> Bool {
    if pid == 0 {return true}
    guard let current = NSWorkspace.shared.frontmostApplication,
          let target = NSRunningApplication(processIdentifier:pid) else {return false}
    return current.processIdentifier != pid && !target.isTerminated
}
var hotkey: EventHotKeyRef?
var keyEvent = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
let events = GetApplicationEventTarget()
guard InstallEventHandler(events, { _, _, _ in stopByUser() }, 1, &keyEvent, nil, nil) == noErr else {exit(46)}
func ensureHotkey() {
    if hotkey != nil {return}
    if !claim("escape",LOCK_EX) {return}
    let id = EventHotKeyID(signature: 0x4f434355, id: 1)
    guard RegisterEventHotKey(UInt32(kVK_Escape), 0, id, events, 0, &hotkey) == noErr else {exit(46)}
}
ensureHotkey()
DispatchQueue.global().async {
    while let line = readLine() {
        DispatchQueue.main.async {
            detail.stringValue = String(line.prefix(150))
            last = ProcessInfo.processInfo.systemUptime
            pending = true
        }
    }
    exit(0)
}
panel.orderFrontRegardless()
Timer.scheduledTimer(withTimeInterval:0.02,repeats:true){_ in
    let now = ProcessInfo.processInfo.systemUptime
    ensureHotkey()
    if escape() {stopByUser()}
    if locked(){exit(42)}
    if !validTarget() || now-last > 90 {exit(44)}
    guard panel.occlusionState.contains(.visible) else {
        if announced || now-launch > 5 {exit(45)}
        visible = nil
        return
    }
    if visible == nil { visible = now }
    let remaining = Int(ceil(Double(seconds)-(now-visible!)))
    status.textColor = remaining > 0 ? .systemOrange : .systemGreen
    status.stringValue = remaining > 0 ? "OpenCode  ·  Starting in \(remaining) s" : "OpenCode  ·  Active"
    if remaining <= 0 && pending {
        announced = true
        pending = false
        print("READY")
        fflush(stdout)
    }
}
app.run()
