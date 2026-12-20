import AppKit

// Receives the same 40-byte little-endian header and PNG as the Windows helper.
let packet = FileHandle.standardInput.readDataToEndOfFile()
guard packet.count >= 64, packet.count <= 8_000_040,
      [2,4].contains(CommandLine.arguments.count), let slot = Int(CommandLine.arguments[1]),
      (0..<6).contains(slot) else { exit(1) }
func field(_ index: Int) -> Int {
    packet.withUnsafeBytes { Int(Int32(littleEndian: $0.loadUnaligned(fromByteOffset: 4*index, as: Int32.self))) }
}
let actions = ["Click","Drag","Press","Toggle","Select","Set","Append"]
guard field(0) == packet.count - 40, actions.indices.contains(field(1)),
      (0..<1280).contains(field(2)), (0..<800).contains(field(3)),
      (0..<1280).contains(field(4)), (0..<800).contains(field(5)),
      let image = NSImage(data: packet.dropFirst(40)) else { exit(1) }
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
guard let area = NSScreen.screens.first?.visibleFrame else { exit(1) }
let scale = min(0.30, (area.width-56)/3840, (area.height-346)/1600)
guard scale > 0 else { exit(1) }
let width = 1280*scale, height = 800*scale
let left = slot%3 == 0 ? area.minX+12 : slot%3 == 1 ? area.maxX-width-12 : area.midX-width/2
let bottom = area.minY+12+CGFloat(slot/3)*(height+38)
let panel = NSPanel(contentRect: NSRect(x:left,y:bottom,width:width,height:height+28),
                    styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
panel.level = .floating
panel.hidesOnDeactivate = false
panel.ignoresMouseEvents = true
panel.isOpaque = false
panel.backgroundColor = .clear
panel.hasShadow = true
panel.sharingType = .none
panel.collectionBehavior = [.canJoinAllSpaces,.fullScreenAuxiliary]
let view = panel.contentView!
view.wantsLayer = true
view.layer?.cornerRadius = 10
view.layer?.masksToBounds = true
view.layer?.backgroundColor = NSColor(calibratedWhite:0.08,alpha:1).cgColor
let page = NSImageView(frame:NSRect(x:0,y:0,width:width,height:height))
page.imageScaling = .scaleAxesIndependently
page.image = image
view.addSubview(page)
let colors: [UInt32] = [0x4CE6C1,0xBC95FF,0xFF976A,0x69D8FF,0xFFE16A,0xFF96CE]
let key = slot == 0 ? "OPENCODE_CU_CURSOR_COLOR" : "OPENCODE_CU_SECOND_CURSOR_COLOR"
let raw = ProcessInfo.processInfo.environment[key] ?? ""
let color = slot < 2 && raw.count == 7 && raw.first == "#" ? UInt32(raw.dropFirst(),radix:16) ?? colors[slot] : colors[slot]
let tint = NSColor(srgbRed: CGFloat(color>>16)/255,green: CGFloat((color>>8)&255)/255,
                   blue: CGFloat(color&255)/255,alpha:1)
let label = NSTextField(labelWithString:"Browser \(Array("ABCDEF")[slot])    ·    \(actions[field(1)])    \(field(4)), \(field(5))")
label.font = .monospacedSystemFont(ofSize:12,weight:.medium)
label.textColor = tint
label.frame = NSRect(x:12,y:height+5,width:width-24,height:18)
view.addSubview(label)
func point(_ index:Int) -> CGPoint {
    CGPoint(x:CGFloat(field(index))*scale,y:height-CGFloat(field(index+1))*scale)
}
@discardableResult func draw(_ path:CGPath, _ stroke:NSColor, _ fill:NSColor, _ weight:CGFloat) -> CAShapeLayer {
    let shape = CAShapeLayer()
    shape.path = path
    shape.strokeColor = stroke.cgColor
    shape.fillColor = fill.cgColor
    shape.lineWidth = weight
    shape.lineJoin = .round
    view.layer?.addSublayer(shape)
    return shape
}
let end = point(4)
if field(1) == 1 {
    let line = CGMutablePath()
    line.move(to:point(2))
    line.addLine(to:end)
    draw(line,.black,.clear,4)
    draw(line,tint,.clear,2)
}
let ring = CGPath(ellipseIn:CGRect(x:end.x-10,y:end.y-10,width:20,height:20),transform:nil)
draw(ring,.black,.clear,4)
draw(ring,tint,tint.withAlphaComponent(0.22),2)
let arrow = CGMutablePath()
arrow.move(to:end)
for delta in [(5,21),(9,14),(16,21),(20,17),(13,10),(21,7)] {
    arrow.addLine(to:CGPoint(x:end.x+CGFloat(delta.0)*(end.x>width-22 ? -1:1),
                             y:end.y+CGFloat(delta.1)*(end.y<22 ? 1:-1)))
}
arrow.closeSubpath()
let cursor = draw(arrow,.black,tint,1.5)
if CommandLine.arguments.count == 4,
   let x=Int(CommandLine.arguments[2]), let y=Int(CommandLine.arguments[3]),
   (0..<1280).contains(x), (0..<800).contains(y) {
    let drag = field(1)==1
    let start = CGPoint(x:CGFloat(x)*scale,y:height-CGFloat(y)*scale)
    let path = CAKeyframeAnimation(keyPath:"position")
    let points = drag ? [start,point(2),end] : [start,end]
    path.values = points.map { NSValue(point:NSPoint(x:$0.x-end.x,y:$0.y-end.y)) }
    path.duration = drag ? 0.65 : 0.24
    path.calculationMode = .paced
    cursor.add(path,forKey:"travel")
}
panel.orderFrontRegardless()
panel.displayIfNeeded()
guard panel.isVisible else { exit(1) }
FileHandle.standardOutput.write(Data([1]))
Timer.scheduledTimer(withTimeInterval:3,repeats:false){ _ in exit(0) }
app.run()
