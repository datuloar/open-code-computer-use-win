import AppKit
import CoreGraphics

struct Request: Decodable {
    let pid: Int32
    let window: UInt32
    let action: String
    let title: String
    let x,y,width,height: Double
    let px,py,toX,toY: Int?
    let key: String?
}

func fail(_ message:String) -> Never {
    FileHandle.standardError.write(Data((message+"\n").utf8))
    exit(1)
}
func focused()->pid_t { NSWorkspace.shared.frontmostApplication?.processIdentifier ?? -1 }
nonisolated(unsafe) var cancelled:sig_atomic_t = 0
signal(SIGTERM) { _ in cancelled = 1 }
func escaped()->Bool {
    if cancelled != 0 {return true}
    let fm = FileManager.default
    let root = fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/OpenCodeComputerUse")
    return CGEventSource.keyState(.combinedSessionState,key:53) ||
        ["human-stop","human-pause"].contains { fm.fileExists(atPath:root.appendingPathComponent($0).path) }
}
func check(_ r:Request)->Bool {
    guard r.pid > 1, focused() > 0, focused() != r.pid, !escaped(),
          let owner=NSRunningApplication(processIdentifier:r.pid), !owner.isHidden, !owner.isTerminated,
          let windows=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] else { return false }
    let matches=windows.filter{ ($0[kCGWindowOwnerPID as String] as? Int32)==r.pid && ($0[kCGWindowLayer as String] as? Int)==0 }
    guard matches.count==1,let w=matches.first,
          w[kCGWindowNumber as String] as? UInt32 == r.window,
          w[kCGWindowName as String] as? String == r.title,
          let b=w[kCGWindowBounds as String] as? [String:Double] else {return false}
    return b["X"]==r.x && b["Y"]==r.y && b["Width"]==r.width && b["Height"]==r.height
}
func point(_ r:Request,_ x:Int?,_ y:Int?)->CGPoint? {
    guard let x, let y, x>=0, y>=0, Double(x)<r.width, Double(y)<r.height else {return nil}
    return CGPoint(x:r.x+Double(x),y:r.y+Double(y))
}
func mouse(_ type:CGEventType,_ p:CGPoint,_ r:Request)->CGEvent {
    guard let e=CGEvent(mouseEventSource:nil,mouseType:type,mouseCursorPosition:p,mouseButton:.left) else {fail("Mouse event unavailable")}
    e.flags=[]
    e.setIntegerValueField(.mouseEventClickState,value:1)
    e.setIntegerValueField(.mouseEventWindowUnderMousePointer,value:Int64(r.window))
    e.setIntegerValueField(.mouseEventWindowUnderMousePointerThatCanHandleThisEvent,value:Int64(r.window))
    return e
}
if CommandLine.arguments.contains("--request-access"){
    print("{\"postEvents\":\(CGRequestPostEventAccess())}")
    exit(0)
}
if CommandLine.arguments.contains("--status"){
    print("{\"postEvents\":\(CGPreflightPostEventAccess()),\"screen\":\(CGPreflightScreenCaptureAccess())}")
    exit(0)
}
// Initialize the WindowServer connection before querying AX or capturing pixels.
NSApplication.shared.setActivationPolicy(.accessory)
guard let r=try? JSONDecoder().decode(Request.self,from:FileHandle.standardInput.readDataToEndOfFile()) else {fail("Invalid request")}
if CommandLine.arguments.contains("--selftest"){
    guard let p=point(r,4,7),p==CGPoint(x:r.x+4,y:r.y+7),
          point(r,-1,7)==nil,point(r,Int(r.width),7)==nil,
          point(r,4,Int(r.height))==nil,
          mouse(.leftMouseDown,p,r).getIntegerValueField(.mouseEventWindowUnderMousePointer)==Int64(r.window)
          else {fail("Event construction failed")}
    print("PASS bounds and targeted mouse event construction; nothing posted")
    exit(0)
}
let before=focused()
guard CGPreflightPostEventAccess() else {fail("macOS has not granted event posting to this launcher")}
guard check(r) else {fail("Need one unchanged, visible, inactive window. Check screen permission and Escape.")}
if r.action=="key" {
    let keys:[String:CGKeyCode]=["Left":123,"Right":124,"Up":126,"Down":125,"Space":49,"Tab":48,"Enter":36,"Escape":53,"PageUp":116,"PageDown":121,"Home":115,"End":119]
    guard let code=keys[r.key ?? ""],let down=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:true),
          let up=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:false) else {fail("Unsupported key")}
    down.flags=[];up.flags=[]
    down.postToPid(r.pid)
    up.postToPid(r.pid)
} else {
    guard r.action=="click" || r.action=="drag",let a=point(r,r.px,r.py),
          let b=r.action=="drag" ? point(r,r.toX,r.toY) : a else {fail("Invalid window coordinates")}
    let down=mouse(.leftMouseDown,a,r)
    let up=mouse(.leftMouseUp,b,r)
    down.postToPid(r.pid)
    var last=a
    if r.action=="drag" {
        for i in 1...16 {
            usleep(12000)
            if !check(r) {
                up.location=last
                up.postToPid(r.pid)
                fail("Drag interrupted; inspect before retry")
            }
            last=CGPoint(x:a.x+(b.x-a.x)*Double(i)/16,y:a.y+(b.y-a.y)*Double(i)/16)
            mouse(.leftMouseDragged,last,r).postToPid(r.pid)
        }
    }
    up.postToPid(r.pid)
}
usleep(100000)
print("{\"posted\":true,\"verified\":false,\"before\":\(before),\"after\":\(focused())}")
