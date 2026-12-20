import AppKit
import ScreenCaptureKit
import Vision

typealias JSON = [String: Any]
struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ value: String) { description = value }
}

func recognize(_ image: CGImage) throws -> JSON {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    let supported = try request.supportedRecognitionLanguages()
    let languages = ["en-US", "ru-RU"].filter { supported.contains($0) }
    if !languages.isEmpty { request.recognitionLanguages = languages }
    try VNImageRequestHandler(cgImage: image).perform([request])
    let matches = request.results ?? []
    let lines: [JSON] = matches.prefix(500).compactMap { match in
        guard let best = match.topCandidates(1).first else { return nil }
        let box = match.boundingBox
        let w = Double(image.width), h = Double(image.height)
        return ["text":best.string,"confidence":best.confidence,
                "x":box.minX*w,"y":(1-box.maxY)*h,"width":box.width*w,"height":box.height*h]
    }
    return ["width":image.width,"height":image.height,"lines":lines,"truncated":matches.count > 500]
}

func sample(_ text:String) throws -> NSBitmapImageRep {
    guard let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil, pixelsWide:720, pixelsHigh:150,
            bitsPerSample:8, samplesPerPixel:4, hasAlpha:true, isPlanar:false,
            colorSpaceName:.deviceRGB, bytesPerRow:0, bitsPerPixel:0),
          let context = NSGraphicsContext(bitmapImageRep:bitmap) else { throw Failure("Bitmap unavailable") }
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = context
    NSColor.white.setFill()
    NSRect(x:0,y:0,width:720,height:150).fill()
    (text as NSString).draw(at:NSPoint(x:25,y:35), withAttributes:[
        .font:NSFont.systemFont(ofSize:64), .foregroundColor:NSColor.black])
    NSGraphicsContext.restoreGraphicsState()
    return bitmap
}

func selftest() throws -> JSON {
    let bitmap = try sample("Window Test 472")
    guard let image = bitmap.cgImage else { throw Failure("Image unavailable") }
    let result = try recognize(image)
    guard let lines = result["lines"] as? [JSON],
          lines.contains(where:{ ($0["text"] as? String)?.contains("472") == true }) else {
        throw Failure("Synthetic OCR check failed")
    }
    return result
}

func check(_ app: NSRunningApplication) throws {
    guard let foreground = NSWorkspace.shared.frontmostApplication,
          foreground.processIdentifier != app.processIdentifier,
          !app.isTerminated, app.activationPolicy == .regular else {
        throw Failure("Select a live background GUI app")
    }
}

@MainActor func run(_ args:[String]) async throws -> JSON {
    if args == ["model-test"] {
        let digits = String(Int.random(in:1000...9999))
        let bitmap = try sample("Code " + digits)
        guard let data = bitmap.representation(using:.png,properties:[:]) else { throw Failure("PNG unavailable") }
        return ["digits":digits,"png":data.base64EncodedString(),"width":bitmap.pixelsWide,"height":bitmap.pixelsHigh,"x":0,"y":0]
    }
    if args == ["selftest"] { return try selftest() }
    if args == ["status"] { return ["screenRecording":CGPreflightScreenCaptureAccess()] }
    if args == ["request-access"] { return ["screenRecording":CGRequestScreenCaptureAccess()] }
    if (CGSessionCopyCurrentDictionary() as? [String:Any])?["CGSSessionScreenIsLocked"] as? Bool == true {throw Failure("The Mac screen is locked. Unlock it before starting control.")}
    guard (args.count == 2 && args[0] == "list") ||
            (args.count == 3 && ["capture","ocr"].contains(args[0]) && (UInt32(args[2]) ?? 0) > 0),
          let pid = Int32(args[1]), pid > 1,
          let app = NSRunningApplication(processIdentifier:pid) else {
        throw Failure("Use list PID, capture PID WINDOW or ocr PID WINDOW with a live app")
    }
    try check(app)
    guard CGPreflightScreenCaptureAccess() else {
        throw Failure("Screen Recording permission required for the launching app. Enable in System Settings and restart the host.")
    }
    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly:true)
    let windows = content.windows.filter {
        $0.owningApplication?.processID == pid && $0.windowLayer == 0 && $0.isOnScreen &&
        $0.frame.width > 0 && $0.frame.height > 0
    }
    try check(app)
    if args[0] == "list" {
        return ["windows":windows.map { w -> JSON in
            ["id":w.windowID,"title":w.title ?? "","width":w.frame.width,"height":w.frame.height,
             "x":w.frame.minX,"y":w.frame.minY]
        }]
    }
    guard let window = windows.first(where: { $0.windowID == UInt32(args[2]) }) else {
        throw Failure("Window unavailable for bound PID. List windows again.")
    }
    let filter = SCContentFilter(desktopIndependentWindow:window)
    let scale = min(CGFloat(filter.pointPixelScale), 1920 / max(window.frame.width,window.frame.height))
    let config = SCStreamConfiguration()
    config.width = max(1, Int((window.frame.width*scale).rounded()))
    config.height = max(1, Int((window.frame.height*scale).rounded()))
    config.showsCursor = false
    config.ignoreShadowsSingleWindow = true
    config.capturesAudio = false
    config.pixelFormat = kCVPixelFormatType_32BGRA
    try check(app)
    let image = try await SCScreenshotManager.captureImage(contentFilter:filter,configuration:config)
    try check(app)
    if args[0] == "ocr" { return try recognize(image) }
    guard let png = NSBitmapImageRep(cgImage:image).representation(using:.png, properties:[:]),
          png.count <= 8 * 1024 * 1024 else { throw Failure("PNG unavailable or exceeds 8 MiB") }
    let bounds: JSON = ["id":window.windowID,"title":window.title ?? "","width":window.frame.width,
                         "height":window.frame.height,"x":window.frame.minX,"y":window.frame.minY]
    return ["width":image.width,"height":image.height,"png":png.base64EncodedString(),"bounds":bounds]
}

// Initialize the WindowServer connection before querying AX or capturing pixels.
NSApplication.shared.setActivationPolicy(.accessory)
do {
    let output = try await run(Array(CommandLine.arguments.dropFirst()))
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:output, options:.withoutEscapingSlashes))
    print("")
} catch {
    FileHandle.standardError.write(Data("\(error)\n".utf8))
    exit(1)
}
