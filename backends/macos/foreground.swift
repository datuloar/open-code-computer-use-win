import AppKit
import ApplicationServices
import ScreenCaptureKit
import Vision
import CryptoKit
import Carbon.HIToolbox

typealias JSON = [String:Any]
struct Failure: Error, CustomStringConvertible {
    let description:String
    init(_ message:String) { description = message }
}

let stopFile = FileManager.default.homeDirectoryForCurrentUser
    .appendingPathComponent("Library/Application Support/OpenCodeComputerUse/human-stop")
// Abort between event pairs so a cancelled drag always posts mouse-up.
nonisolated(unsafe) var cancelled:sig_atomic_t = 0
func checkStop() throws {
    if cancelled != 0 {throw Failure("Cancelled")}
    if FileManager.default.fileExists(atPath:stopFile.path) { throw Failure("Stopped by user") }
    if FileManager.default.fileExists(atPath:stopFile.deletingLastPathComponent().appendingPathComponent("human-pause").path) {throw Failure("Paused by user")}
}

func read(_ e:AXUIElement, _ key:String) -> Any? {
    var value:CFTypeRef?
    guard AXUIElementCopyAttributeValue(e,key as CFString,&value) == .success else {return nil}
    return value
}
func label(_ e:AXUIElement,_ key:String) -> String {
    String(((read(e,key) as? String) ?? "").prefix(300))
}
func frame(_ e:AXUIElement) -> CGRect? {
    guard let p = read(e,"AXPosition"), let s = read(e,"AXSize"),
          CFGetTypeID(p as CFTypeRef) == AXValueGetTypeID(),
          CFGetTypeID(s as CFTypeRef) == AXValueGetTypeID() else { return nil }
    var point = CGPoint.zero, size = CGSize.zero
    guard AXValueGetValue(p as! AXValue,.cgPoint,&point),
          AXValueGetValue(s as! AXValue,.cgSize,&size),size.width>0,size.height>0 else { return nil }
    return CGRect(origin:point,size:size)
}
func front() -> pid_t { NSWorkspace.shared.frontmostApplication?.processIdentifier ?? -1 }
func guardPID(_ pid:pid_t) throws {
    try checkStop()
    guard pid>1,front()==pid else {throw Failure("Foreground app changed")}
}
func hit(_ p:CGPoint,_ pid:pid_t,_ expected:AXUIElement? = nil) throws {
    guard CGDisplayBounds(CGMainDisplayID()).contains(p) else {throw Failure("Outside main screen")}
    try guardPID(pid)
    var item:AXUIElement?
    var owner:pid_t = 0
    guard AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(),Float(p.x),Float(p.y),&item) == .success,
          let item, AXUIElementGetPid(item,&owner) == .success, owner==pid else {
        throw Failure("Point does not belong to foreground app")
    }
    if let expected {
        var current = item
        for _ in 0..<32 {
            if CFEqual(current,expected) {return}
            guard let parent = read(current,"AXParent"),CFGetTypeID(parent as CFTypeRef)==AXUIElementGetTypeID() else {break}
            current = parent as! AXUIElement
        }
        throw Failure("Control is covered")
    }
}
func mouse(_ type:CGEventType,_ p:CGPoint,_ button:CGMouseButton = .left,_ count:Int = 1) throws -> CGEvent {
    guard let event = CGEvent(mouseEventSource:nil,mouseType:type,mouseCursorPosition:p,mouseButton:button)
        else {throw Failure("Cannot create mouse event")}
    event.setIntegerValueField(.mouseEventClickState,value:Int64(count))
    return event
}
func click(_ p:CGPoint,_ pid:pid_t,_ kind:String) throws {
    let button:CGMouseButton = kind=="right" ? .right : kind=="middle" ? .center : .left
    for n in 1...(kind=="double" ? 2 : kind=="triple" ? 3 : 1) {
        let down = try mouse(button == .left ? .leftMouseDown : button == .right ? .rightMouseDown : .otherMouseDown,p,button,n)
        let up = try mouse(button == .left ? .leftMouseUp : button == .right ? .rightMouseUp : .otherMouseUp,p,button,n)
        try hit(p,pid)
        down.post(tap:.cghidEventTap)
        up.post(tap:.cghidEventTap)
    }
}
func chord(_ input:String) throws -> (CGKeyCode,CGEventFlags) {
    let keys:[String:CGKeyCode] = [
        "a":0,"s":1,"d":2,"f":3,"h":4,"g":5,"z":6,"x":7,"c":8,"v":9,"b":11,
        "q":12,"w":13,"e":14,"r":15,"y":16,"t":17,"1":18,"2":19,"3":20,"4":21,
        "6":22,"5":23,"=":24,"9":25,"7":26,"-":27,"8":28,"0":29,"]":30,"o":31,
        "u":32,"[":33,"i":34,"p":35,"return":36,"enter":36,"l":37,"j":38,"'":39,
        "k":40,";":41,"\\":42,",":43,"/":44,"n":45,"m":46,".":47,"tab":48,
        "space":49,"`":50,"backspace":51,"delete":117,"home":115,"end":119,
        "pageup":116,"pagedown":121,"left":123,"right":124,"down":125,"up":126,
        "f1":122,"f2":120,"f3":99,"f4":118,"f5":96,"f6":97,"f7":98,"f8":100,
        "f9":101,"f10":109,"f11":103,"f12":111
    ]
    var parts = input.lowercased().components(separatedBy:"+")
    guard let name = parts.popLast(), let code = keys[name] else {throw Failure("Unsupported key")}
    var flags:CGEventFlags = []
    for part in parts {
        switch part {
        case "cmd","command","meta":flags.insert(.maskCommand)
        case "ctrl","control":flags.insert(.maskControl)
        case "alt","option":flags.insert(.maskAlternate)
        case "shift":flags.insert(.maskShift)
        default:throw Failure("Unknown modifier")
        }
    }
    return (code,flags)
}
func key(_ code:CGKeyCode,_ flags:CGEventFlags,_ pid:pid_t,_ string:String? = nil) throws {
    guard let down = CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:true),
          let up = CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:false) else {throw Failure("Cannot create key")}
    for event in [down,up] {
        event.flags = flags
        if let string {
            let units = Array(string.utf16)
            guard units.count<=20 else {throw Failure("Character too long")}
            event.keyboardSetUnicodeString(stringLength:units.count,unicodeString:units)
        }
    }
    try guardPID(pid)
    guard !IsSecureEventInputEnabled() else {throw Failure("Secure input active")}
    down.post(tap:.cghidEventTap)
    up.post(tap:.cghidEventTap)
}
// Preserve composed characters. Each nil represents one Return event.
func typingChunks(_ text:String) throws -> [String?] {
    var chunks:[String?] = []
    var chunk = ""
    for c in text {
        guard c.utf16.count<=20 else {throw Failure("Character too long")}
        if c.isNewline || chunk.utf16.count+c.utf16.count>16 {
            if !chunk.isEmpty {chunks.append(chunk)}
            chunk = ""
        }
        if c.isNewline {chunks.append(nil)}
        else {chunk.append(c)}
    }
    if !chunk.isEmpty {chunks.append(chunk)}
    return chunks
}

func input(_ name:String,_ args:JSON,_ pid:pid_t) throws -> JSON {
    guard CGPreflightPostEventAccess() else {throw Failure("Allow Accessibility for the launcher")}
    let p = CGPoint(x:args["x"] as? Int ?? 0,y:args["y"] as? Int ?? 0)
    switch name {
    case "type":
        guard let text = args["text"] as? String, text.utf16.count<=2000 else {throw Failure("Invalid text")}
        for chunk in try typingChunks(text) {
            if let chunk {try key(0,[],pid,chunk)}
            else {try key(36,[],pid)}
            usleep(18000)
        }
    case "press":
        let (code,flags) = try chord(args["keys"] as? String ?? "")
        try key(code,flags,pid)
    case "click":try click(p,pid,args["button"] as? String ?? "left")
    case "move":
        try hit(p,pid)
        try mouse(.mouseMoved,p).post(tap:.cghidEventTap)
    case "drag":
        let end = CGPoint(x:args["to_x"] as? Int ?? 0,y:args["to_y"] as? Int ?? 0)
        try hit(end,pid)
        try hit(p,pid)
        var current = p
        let release = try mouse(.leftMouseUp,p)
        defer { release.location = current; release.post(tap:.cghidEventTap) }
        try mouse(.leftMouseDown,p).post(tap:.cghidEventTap)
        for step in 1...20 {
            usleep(10000)
            try guardPID(pid)
            let ratio = CGFloat(step)/20
            current = CGPoint(x:p.x+(end.x-p.x)*ratio,y:p.y+(end.y-p.y)*ratio)
            try mouse(.leftMouseDragged,current).post(tap:.cghidEventTap)
        }
    case "scroll":
        let h = args["horizontal"] as? Bool == true
        guard let n = args["notches"] as? Int32, n >= -100, n<=100, n != 0,
              let event = CGEvent(scrollWheelEvent2Source:nil,units:.line,wheelCount:2,
                                  wheel1:h ? 0 : n,wheel2:h ? n : 0,wheel3:0) else {throw Failure("Invalid scroll")}
        if args["x"] != nil {event.location = p}
        try hit(event.location,pid)
        event.post(tap:.cghidEventTap)
    default:throw Failure("Unsupported input")
    }
    return ["posted":true,"pid":pid]
}

private final class HighlightPanel:NSPanel {
    override var canBecomeKey:Bool { false }
    override var canBecomeMain:Bool { false }
}

@MainActor func highlight(_ rect:CGRect,_ pid:pid_t) throws -> JSON {
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    let box = CGRect(x:rect.minX,y:CGDisplayBounds(CGMainDisplayID()).height-rect.maxY,
                     width:rect.width,height:rect.height)
    let panel = HighlightPanel(contentRect:box,styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
    panel.isOpaque = false
    panel.backgroundColor = .clear
    panel.ignoresMouseEvents = true
    panel.hidesOnDeactivate = false
    panel.level = .floating
    panel.contentView?.wantsLayer = true
    panel.contentView?.layer?.borderWidth = 3
    panel.contentView?.layer?.borderColor = NSColor.systemOrange.cgColor
    panel.orderFrontRegardless()
    defer {panel.orderOut(nil)}
    let end = Date().addingTimeInterval(2)
    while Date()<end {
        try guardPID(pid)
        RunLoop.current.run(until:Date().addingTimeInterval(0.05))
    }
    return ["highlighted":true]
}

@MainActor func controls(_ name:String,_ args:JSON,_ pid:pid_t) throws -> JSON {
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app,0.4)
    guard let raw = read(app,"AXFocusedWindow"),CFGetTypeID(raw as CFTypeRef)==AXUIElementGetTypeID() else {
        throw Failure("Focused window unavailable")
    }
    let root = raw as! AXUIElement
    if let title = args["window"] as? String,!label(root,"AXTitle").localizedCaseInsensitiveContains(title) {
        throw Failure("Active title differs")
    }
    let depth = args["depth"] as? Int ?? (name=="ui_tree" ? 6 : 20)
    let text = args["text"] as? String
    let role = args["role"] as? String
    let ref = args["ref"] as? String
    let deadline = Date().addingTimeInterval(4)
    let details = args["details"] as? Bool == true
    var rows:[JSON] = [], visited = 0, truncated = false
    var match:AXUIElement?
    func walk(_ node:AXUIElement,_ path:String,_ level:Int) throws {
        if level>depth {return}
        if rows.count>=300 || visited>=1500 || Date()>deadline {truncated = true;return}
        try checkStop()
        visited += 1
        let kind = label(node,"AXRole")
        if kind.isEmpty || kind=="AXSecureTextField" || label(node,"AXSubrole")=="AXSecureTextField" ||
            read(node,"AXHidden") as? Bool == true {return}
        let fields = [label(node,"AXTitle"),label(node,"AXIdentifier"),label(node,"AXDescription")]
        let box = frame(node)
        let identity = [String(pid),path,kind,String(describing:box),label(root,"AXTitle")] + fields
        let digest = SHA256.hash(data:try JSONSerialization.data(withJSONObject:identity))
        let id = digest.prefix(16).map {String(format:"%02x",$0)}.joined()
        let matches = text.map {query in fields.contains {$0.localizedCaseInsensitiveContains(query)}} ?? true
        if matches && (role==nil || role==kind) && (ref==nil || ref==id) {
            var row:JSON = ["role":kind,"title":fields[0],"identifier":fields[1],"description":fields[2],
                            "ref":id,"depth":level,"enabled":read(node,"AXEnabled") as? Bool ?? false]
            if args["numbered"] as? Bool == true {row["index"] = rows.count+1}
            if let box {
                row["x"] = Int(box.midX); row["y"] = Int(box.midY)
                row["width"] = box.width; row["height"] = box.height
            }
            if kind=="AXStaticText",let value = read(node,"AXValue") as? String {
                row["value"] = String(value.prefix(args["max_chars"] as? Int ?? 300))
            }
            rows.append(row)
            match = node
        }
        if level<depth {
            for (i,child) in (read(node,"AXChildren") as? [AXUIElement] ?? []).enumerated() {
                if truncated {break}
                try walk(child,path+"."+String(i),level+1)
            }
        }
    }
    try walk(root,"0",0)
    try guardPID(pid)
    if details && !truncated && rows.count==1,let match {
        let limit = args["max_chars"] as? Int ?? 300
        if let value = read(match,"AXValue") as? String {
            rows[0]["value"] = String(value.prefix(limit))
            rows[0]["truncated"] = value.count > limit
            rows[0]["valueStatus"] = "available"
        } else { rows[0]["valueStatus"] = "unavailable" }
    }
    if name=="ui_tree" || name=="find" {
        return ["pid":pid,"elements":rows,"truncated":truncated]
    }
    guard !truncated,rows.count==1,let match,let box = frame(match),
          let current = read(app,"AXFocusedWindow"), CFEqual(root,current as CFTypeRef) else {
        throw Failure("Need one visible control in the same window. Refresh the tree")
    }
    let point = CGPoint(x:box.midX,y:box.midY)
    try hit(point,pid,match)
    if name=="highlight" {return try highlight(box,pid)}
    guard read(match,"AXEnabled") as? Bool == true else {throw Failure("Disabled control")}
    if args["method"] as? String == "invoke" {
        try guardPID(pid)
        guard AXUIElementPerformAction(match,"AXPress" as CFString) == .success else {throw Failure("AXPress failed")}
    } else {
        guard CGPreflightPostEventAccess() else {throw Failure("Event permission required")}
        try click(point,pid,"left")
    }
    return ["posted":true,"pid":pid]
}

@MainActor func focus(_ args:JSON) async throws -> JSON {
    let title = args["window"] as? String
    var chosen = args["pid"] as? pid_t
    var target:AXUIElement?
    if let title {
        for app in NSWorkspace.shared.runningApplications where app.activationPolicy == .regular {
            let ax = AXUIElementCreateApplication(app.processIdentifier)
            AXUIElementSetMessagingTimeout(ax,0.2)
            for window in read(ax,"AXWindows") as? [AXUIElement] ?? [] {
                if label(window,"AXTitle").localizedCaseInsensitiveContains(title) {
                    guard chosen==nil else {throw Failure("Ambiguous title")}
                    target = window
                    chosen = app.processIdentifier
                }
            }
        }
    }
    guard let pid = chosen,pid>1,let app = NSRunningApplication(processIdentifier:pid),
          app.activationPolicy == .regular else {throw Failure("No matching app")}
    try checkStop()
    if front() != pid {
        let ax = AXUIElementCreateApplication(pid)
        if AXUIElementSetAttributeValue(ax,kAXFrontmostAttribute as CFString,kCFBooleanTrue) != .success {
            _ = app.activate(options:[])
        }
    }
    if let target {
        try checkStop()
        guard AXUIElementPerformAction(target,"AXRaise" as CFString) == .success else {throw Failure("Cannot raise window")}
    }
    // Activation is asynchronous, particularly when moving between Spaces.
    for _ in 0..<40 {
        try checkStop()
        if front() == pid {break}
        try await Task.sleep(for:.milliseconds(50))
    }
    try guardPID(pid)
    if let target {
        guard let current = read(AXUIElementCreateApplication(pid),"AXFocusedWindow"),
              CFEqual(target,current as CFTypeRef) else {throw Failure("Window changed")}
    }
    return ["focused":true,"pid":pid]
}

func capture(_ name:String,_ args:JSON) async throws -> JSON {
    guard CGPreflightScreenCaptureAccess() else {throw Failure("Screen Recording permission required for launcher")}
    let content = try await SCShareableContent.excludingDesktopWindows(false,onScreenWindowsOnly:true)
    guard let screen = content.displays.first(where:{$0.displayID==CGMainDisplayID()}) else {throw Failure("No display")}
    let rect = CGRect(x:args["x"] as? Int ?? 0,y:args["y"] as? Int ?? 0,
                      width:args["width"] as? Int ?? screen.width,height:args["height"] as? Int ?? screen.height)
    guard !rect.isEmpty,screen.frame.contains(rect) else {throw Failure("Region outside main display")}
    let config = SCStreamConfiguration()
    config.sourceRect = rect
    config.width = Int(rect.width)
    config.height = Int(rect.height)
    config.showsCursor = false
    let filter = SCContentFilter(display:screen,excludingWindows:[])
    if let pid=args["pid"] as? pid_t {try guardPID(pid)}
    try checkStop()
    let image = try await SCScreenshotManager.captureImage(contentFilter:filter,configuration:config)
    if let pid=args["pid"] as? pid_t {try guardPID(pid)}
    var result:JSON = ["x":rect.minX,"y":rect.minY,"width":image.width,"height":image.height]
    if name=="read_text" {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        if let lang = args["lang"] as? String {
            guard let supported = try request.supportedRecognitionLanguages().first(where:{$0==lang || $0.hasPrefix(lang+"-")})
                else {throw Failure("Unsupported OCR language")}
            request.recognitionLanguages = [supported]
        } else {request.automaticallyDetectsLanguage = true}
        try VNImageRequestHandler(cgImage:image).perform([request])
        let lines:[JSON] = (request.results ?? []).prefix(500).compactMap { row in
            guard let first = row.topCandidates(1).first else {return nil}
            let box = row.boundingBox
            return ["text":first.string,"x":Int(rect.minX+rect.width*box.midX),"y":Int(rect.minY+rect.height*(1-box.midY))]
        }
        result["lines"] = lines
    } else {
        guard let png = NSBitmapImageRep(cgImage:image).representation(using:.png,properties:[:]),
              png.count<=8*1024*1024 else {throw Failure("Crop to a smaller region")}
        result["png"] = png.base64EncodedString()
    }
    return result
}

@MainActor func run(_ name:String,_ args:JSON) async throws -> JSON {
    try checkStop()
    if ["screenshot","read_text"].contains(name) {return try await capture(name,args)}
    if name=="display" {
        let id = CGMainDisplayID()
        let rect = CGDisplayBounds(id)
        return ["width":rect.width,"height":rect.height,"pixelWidth":CGDisplayPixelsWide(id),"pixelHeight":CGDisplayPixelsHigh(id)]
    }
    if name=="wait_window" {
        guard let title = args["window"] as? String, !title.isEmpty, CGPreflightScreenCaptureAccess(),
              let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [JSON]
              else {throw Failure("Expected a visible title and screen recording permission")}
        let matches = windows.filter { ($0[kCGWindowLayer as String] as? Int)==0 && ($0[kCGWindowName as String] as? String)==title }
        guard matches.count <= 1 else {throw Failure("Ambiguous window title")}
        guard let match = matches.first,let pid = match[kCGWindowOwnerPID as String] as? Int else {return ["found":false]}
        return ["found":true,"pid":pid,"window":title]
    }
    if name=="activePID" {return ["pid":front()]}
    guard AXIsProcessTrusted() else {throw Failure("Accessibility permission required for launcher")}
    if name=="focus" {return try await focus(args)}
    let pid = args["pid"] as? pid_t ?? front()
    try guardPID(pid)
    if ["ui_tree","find","tap","highlight"].contains(name) {return try controls(name,args,pid)}
    return try input(name,args,pid)
}
// Initialize the WindowServer connection before querying AX or capturing pixels.
if CommandLine.arguments.dropFirst().elementsEqual(["--test-text"]) {
    for sample in ["OpenCode проверка 472","123456789012345👩🏽‍💻x","a\r\nb\n","e\u{301}",String(repeating:"я",count:2000)] {
        let parts = try typingChunks(sample)
        precondition(parts.allSatisfy { ($0?.utf16.count ?? 0) <= 20 })
        let joined = parts.map { $0 ?? "\n" }.joined()
        precondition(joined == sample.replacingOccurrences(of:"\r\n",with:"\n"))
    }
    print("PASS Unicode text chunks without posting input")
    exit(0)
}
NSApplication.shared.setActivationPolicy(.accessory)
do {
    guard CommandLine.arguments.count==2,
          let args = try JSONSerialization.jsonObject(with:FileHandle.standardInput.readDataToEndOfFile()) as? JSON
        else {throw Failure("Expected one JSON object")}
    if ["click","drag","type","press","tap"].contains(CommandLine.arguments[1]) {
        signal(SIGTERM) { _ in cancelled = 1 }
    }
    let output = try await run(CommandLine.arguments[1],args)
    try checkStop()
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:output))
} catch {
    FileHandle.standardError.write(Data("\(error)\n".utf8))
    exit(1)
}
