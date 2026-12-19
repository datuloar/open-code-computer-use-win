import AppKit
import Carbon.HIToolbox

// A closed MCP pipe must not dismiss a pending Esc decision.
signal(SIGPIPE, SIG_IGN)
let fm = FileManager.default
let directory = fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/OpenCodeComputerUse")
try fm.createDirectory(at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
let marker = directory.appendingPathComponent("human-stop")
let pauseMarker = directory.appendingPathComponent("human-pause")
let proof = directory.appendingPathComponent("tab-\(getpid())")
atexit { unlink(proof.path) }
let args = CommandLine.arguments
if args.dropFirst().first == "resume" {
    guard isatty(STDIN_FILENO) == 1, isatty(STDOUT_FILENO) == 1 else { exit(1) }
    print("Type RESUME to permit a new countdown.")
    guard readLine() == "RESUME" else { exit(1) }
    if fm.fileExists(atPath: marker.path) { try fm.removeItem(at: marker) }
    if fm.fileExists(atPath: pauseMarker.path) { try fm.removeItem(at: pauseMarker) }
    print("Ready for a new session.")
    exit(0)
}
guard args.count == 3, let seconds = Int(args[1]), (0...30).contains(seconds),
      let pid = Int32(args[2]), pid >= -1 else { exit(1) }
func locked() -> Bool { fm.fileExists(atPath: marker.path) }
@Sendable func stopByUser() -> Never {
    let fd = open(marker.path, O_CREAT | O_EXCL | O_WRONLY, 0o600)
    if fd >= 0 { close(fd) }
    unlink(pauseMarker.path)
    exit(42)
}
if locked() { exit(42) }
if (CGSessionCopyCurrentDictionary() as? [String:Any])?["CGSSessionScreenIsLocked"] as? Bool == true {exit(47)}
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
let backgroundMode = pid != 1
panel.ignoresMouseEvents = backgroundMode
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
if backgroundMode {
    let hint = NSTextField(labelWithString:"Esc · Pause")
    hint.frame = button.frame
    hint.textColor = .white
    view.addSubview(hint)
} else {view.addSubview(button)}
let launch = ProcessInfo.processInfo.systemUptime
var visible:Double?
var pending = false
var announced = false
var last = launch
func escape() -> Bool { CGEventSource.keyState(.combinedSessionState,key:53) }
func validTarget() -> Bool {
    if pid <= 1 {return true}
    guard let current = NSWorkspace.shared.frontmostApplication,
          let target = NSRunningApplication(processIdentifier:pid) else {return false}
    return current.processIdentifier != pid && !target.isTerminated
}
// One non-activating prompt for all sessions. Losing the owner leaves
// the pause in place until explicit recovery. No timeout resumes input.
var paused = false
var disconnected = false
var prompt: NSPanel?
var lastEscape = -Double.infinity
var held = false
class Decision:NSObject {
    @objc func resumeControl() {
        guard !locked(), prompt != nil else {return}
        prompt?.orderOut(nil)
        prompt = nil
        last = ProcessInfo.processInfo.systemUptime
        unlink(pauseMarker.path)
    }
}
let decision = Decision()
@MainActor func pauseForEscape() {
    let now = ProcessInfo.processInfo.systemUptime
    guard now-lastEscape > 0.5 else {return}
    lastEscape = now
    let fd = open(pauseMarker.path, O_CREAT | O_EXCL | O_WRONLY, 0o600)
    guard fd >= 0 else {
        if errno != EEXIST {stopByUser()}
        return
    }
    close(fd)
    let display = NSScreen.screens.first(where:{$0.frame.contains(NSEvent.mouseLocation)})?.visibleFrame ?? area
    let y = NSEvent.mouseLocation.y >= display.midY ? display.minY+24 : display.maxY-195
    let p = NSPanel(contentRect:NSRect(x:display.midX-193,y:y,width:386,height:140),
        styleMask:[.titled,.nonactivatingPanel],backing:.buffered,defer:false)
    p.title = NSLocalizedString("OpenCode · Esc",comment:"")
    p.level = .statusBar
    p.hidesOnDeactivate = false
    p.isReleasedWhenClosed = false
    p.collectionBehavior = [.canJoinAllSpaces,.fullScreenAuxiliary]
    let ru = Locale.preferredLanguages.first?.hasPrefix("ru") == true
    let text = NSTextField(wrappingLabelWithString:ru ? "Управление приостановлено. Остановить все сессии OpenCode?" : "Control paused. Stop all OpenCode sessions?")
    text.frame = NSRect(x:22,y:66,width:340,height:49)
    text.font = .systemFont(ofSize:15,weight:.medium)
    let resume = NSButton(title:ru ? "Продолжить" : "Continue",target:decision,action:#selector(Decision.resumeControl))
    let stop = NSButton(title:ru ? "Остановить" : "Stop",target:actions,action:#selector(Actions.stop))
    resume.frame = NSRect(x:78,y:16,width:136,height:34)
    stop.frame = NSRect(x:218,y:16,width:146,height:34)
    for child in [text,resume,stop] {p.contentView?.addSubview(child)}
    prompt = p
    p.orderFrontRegardless()
}
var hotkey: EventHotKeyRef?
var keyEvent = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
let events = GetApplicationEventTarget()
guard InstallEventHandler(events, { _, _, _ in DispatchQueue.main.async { pauseForEscape() }; return noErr }, 1, &keyEvent, nil, nil) == noErr else {exit(46)}
func ensureHotkey() {
    if backgroundMode || hotkey != nil {return}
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
    DispatchQueue.main.async {
        if prompt == nil {exit(0)}
        disconnected = true
        unlink(proof.path)
        panel.orderOut(nil)
    }
}
panel.orderFrontRegardless()
Timer.scheduledTimer(withTimeInterval:backgroundMode ? 0.008 : 0.02,repeats:true){_ in
    let now = ProcessInfo.processInfo.systemUptime
    if disconnected {
        if prompt == nil || locked() || !fm.fileExists(atPath:pauseMarker.path) {exit(0)}
        return
    }
    ensureHotkey()
    let down = escape()
    if down && !held {MainActor.assumeIsolated {pauseForEscape()}}
    held = down
    if locked(){exit(42)}
    if fm.fileExists(atPath:pauseMarker.path) {
        if !paused {
            paused = true
            print("PAUSED")
            fflush(stdout)
        }
        status.stringValue = "OpenCode  ·  Paused"
        status.textColor = .systemOrange
        last = now
        if !announced {visible = nil}
        return
    }
    if paused {
        print("CONTINUED")
        fflush(stdout)
        paused = false
    }
    if !validTarget() || now-last > 90 {exit(44)}
    guard panel.occlusionState.contains(.visible) else {
        if (CGSessionCopyCurrentDictionary() as? [String:Any])?["CGSSessionScreenIsLocked"] as? Bool == true {exit(47)}
        if announced || now-launch > 5 {exit(45)}
        visible = nil
        return
    }
    if visible == nil { visible = now }
    let remaining = Int(ceil(Double(seconds)-(now-visible!)))
    status.textColor = remaining > 0 ? .systemOrange : .systemGreen
    let agent = pid == 0 ? "OpenCode " + String("ABCDEF".dropFirst(slot).prefix(1)) : "OpenCode"
    status.stringValue = remaining > 0 ? "\(agent)  ·  Starting in \(remaining) s" : "\(agent)  ·  Active"
    if remaining <= 0 && pending {
        announced = true
        pending = false
        if pid == -1 {
            guard detail.stringValue.hasPrefix("Shared tab") else {exit(45)}
            do {try String(getppid()).write(to:proof,atomically:true,encoding:.utf8)}
            catch {exit(45)}
        }
        print("SLOT \(slot)")
        print("READY")
        fflush(stdout)
    }
}
app.run()
