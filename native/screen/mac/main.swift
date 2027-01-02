// tucano-screen for macOS: watches for the shortcut (Control+Space by default), takes the clicks made
// while the app is pointing (they never reach the app under them), and reads what is under the pointer
// through the Accessibility API. Newline-delimited JSON over stdin/stdout; see ../PROTOCOL.md. Logs go to stderr.
//
// Built by scripts/screen-helper.mjs (swiftc, one binary per chip). It runs as Tucano's child, so the
// Accessibility permission it needs is Tucano's own.
import AppKit
import ApplicationServices
import Foundation

let version = "0.1.0"
let maxText = 8000
let maxValue = 2000

if CommandLine.arguments.contains("-version") {
  print("tucano-screen \(version)")
  exit(0)
}

func log(_ s: String) {
  FileHandle.standardError.write(("[tucano-screen] " + s + "\n").data(using: .utf8)!)
}

// MARK: - Output

let outLock = NSLock()
func send(_ obj: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: obj, options: [.withoutEscapingSlashes]) else { return }
  outLock.lock()
  FileHandle.standardOutput.write(data)
  FileHandle.standardOutput.write("\n".data(using: .utf8)!)
  outLock.unlock()
}

func emit(_ event: String, _ fields: [String: Any] = [:]) {
  var m = fields
  m["event"] = event
  send(m)
}

struct Failure: Error {
  let code: String
  let message: String
}

// MARK: - The key

final class Hotkey {
  var appPid: pid_t = 0
  var mods: CGEventFlags = [.maskControl]
  var tap: CFMachPort?
  var source: CFRunLoopSource?
  var spaceDown = false // the shortcut's Space is down: its repeats and its release are taken too
  var pointing = false // a left click becomes a pick
  var swallowUp = false // a press was taken: its release (and drags) too

  static let space: Int64 = 49
  static let all: CGEventFlags = [.maskControl, .maskAlternate, .maskShift, .maskCommand]
  static let names: [String: CGEventFlags] = [
    "ctrl+space": [.maskControl], "ctrl+alt+space": [.maskControl, .maskAlternate],
    "ctrl+shift+space": [.maskControl, .maskShift], "alt+space": [.maskAlternate],
  ]

  func start() throws {
    if tap != nil { return }
    guard AXIsProcessTrusted() else { throw Failure(code: "no_permission", message: "Accessibility is not allowed for Tucano") }
    let mask: CGEventMask =
      (1 << CGEventType.keyDown.rawValue) | (1 << CGEventType.keyUp.rawValue) | (1 << CGEventType.leftMouseDown.rawValue)
      | (1 << CGEventType.leftMouseUp.rawValue) | (1 << CGEventType.leftMouseDragged.rawValue)
    let callback: CGEventTapCallBack = { _, type, event, _ in
      return hotkey.handle(type: type, event: event)
    }
    guard let t = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap, eventsOfInterest: mask, callback: callback, userInfo: nil) else {
      throw Failure(code: "no_permission", message: "macOS refused the event tap (Accessibility)")
    }
    tap = t
    source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, t, 0)
    CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
    CGEvent.tapEnable(tap: t, enable: true)
  }

  func stop() {
    if let t = tap {
      CGEvent.tapEnable(tap: t, enable: false)
      if let s = source { CFRunLoopRemoveSource(CFRunLoopGetMain(), s, .commonModes) }
      CFMachPortInvalidate(t)
    }
    tap = nil
    source = nil
    spaceDown = false
    pointing = false
    swallowUp = false
  }

  // On the main thread (the tap's run loop). Returns nil to take the event.
  func handle(type: CGEventType, event: CGEvent) -> Unmanaged<CGEvent>? {
    switch type {
    case .tapDisabledByTimeout, .tapDisabledByUserInput:
      if let t = tap { CGEvent.tapEnable(tap: t, enable: true) }
      return Unmanaged.passUnretained(event)
    case .keyDown:
      guard event.getIntegerValueField(.keyboardEventKeycode) == Hotkey.space else { return Unmanaged.passUnretained(event) }
      if spaceDown { return nil } // a repeat of the shortcut's Space
      guard event.flags.intersection(Hotkey.all) == mods else { return Unmanaged.passUnretained(event) }
      spaceDown = true
      if event.getIntegerValueField(.keyboardEventAutorepeat) == 0 { emit("trigger") }
      return nil
    case .keyUp:
      guard spaceDown, event.getIntegerValueField(.keyboardEventKeycode) == Hotkey.space else { return Unmanaged.passUnretained(event) }
      spaceDown = false
      return nil
    case .leftMouseDown:
      guard pointing else { return Unmanaged.passUnretained(event) }
      let p = event.location
      swallowUp = true
      emit("press", ["x": Int(p.x.rounded()), "y": Int(p.y.rounded())])
      return nil
    case .leftMouseUp:
      if swallowUp {
        swallowUp = false
        let p = event.location
        emit("release", ["x": Int(p.x.rounded()), "y": Int(p.y.rounded())])
        return nil
      }
      return Unmanaged.passUnretained(event)
    case .leftMouseDragged:
      return swallowUp ? nil : Unmanaged.passUnretained(event)
    default:
      return Unmanaged.passUnretained(event)
    }
  }
}

let hotkey = Hotkey()

// MARK: - Accessibility

func attr(_ el: AXUIElement, _ name: String) -> AnyObject? {
  var v: AnyObject?
  return AXUIElementCopyAttributeValue(el, name as CFString, &v) == .success ? v : nil
}

func str(_ el: AXUIElement, _ name: String) -> String? {
  guard let v = attr(el, name) else { return nil }
  if let s = v as? String { return s.isEmpty ? nil : s }
  if let n = v as? NSNumber, CFGetTypeID(v) != CFBooleanGetTypeID() { return n.stringValue }
  return nil
}

func rect(_ el: AXUIElement) -> CGRect? {
  guard let p = attr(el, kAXPositionAttribute), let s = attr(el, kAXSizeAttribute) else { return nil }
  var point = CGPoint.zero
  var size = CGSize.zero
  guard AXValueGetValue(p as! AXValue, .cgPoint, &point), AXValueGetValue(s as! AXValue, .cgSize, &size) else { return nil }
  return CGRect(origin: point, size: size)
}

func children(_ el: AXUIElement) -> [AXUIElement] {
  (attr(el, kAXChildrenAttribute) as? [AXUIElement]) ?? []
}

func clip(_ s: String, _ n: Int) -> String {
  s.count <= n ? s : String(s.prefix(n))
}

// "AXButton" → "button": short roles in English, the same words on every system.
let roles: [String: String] = [
  "AXButton": "button", "AXStaticText": "text", "AXTextField": "field", "AXTextArea": "field", "AXLink": "link",
  "AXImage": "image", "AXCell": "cell", "AXRow": "row", "AXTable": "table", "AXList": "list", "AXGroup": "group",
  "AXWebArea": "document", "AXHeading": "heading", "AXCheckBox": "checkbox", "AXRadioButton": "radio",
  "AXPopUpButton": "button", "AXMenuItem": "menuitem", "AXMenuButton": "button", "AXTab": "tab", "AXTabGroup": "tabs",
  "AXOutline": "tree", "AXScrollArea": "group", "AXSplitGroup": "group", "AXToolbar": "toolbar", "AXWindow": "window",
  "AXComboBox": "field", "AXSlider": "slider", "AXLayoutArea": "group", "AXLayoutItem": "item", "AXColumn": "column",
  "AXDisclosureTriangle": "button", "AXGenericElement": "group", "AXSearchField": "field",
]

func roleOf(_ el: AXUIElement) -> String {
  let r = str(el, kAXRoleAttribute) ?? "AXUnknown"
  if r == "AXGroup", let sub = str(el, kAXSubroleAttribute), sub == "AXApplicationDialog" { return "dialog" }
  return roles[r] ?? r.replacingOccurrences(of: "AX", with: "").lowercased()
}

func rectJSON(_ r: CGRect) -> [String: Any] {
  ["x": Int(r.origin.x.rounded()), "y": Int(r.origin.y.rounded()), "w": Int(r.size.width.rounded()), "h": Int(r.size.height.rounded())]
}

func elemJSON(_ el: AXUIElement, _ r: CGRect) -> [String: Any] {
  var m = rectJSON(r)
  m["role"] = roleOf(el)
  let role = str(el, kAXRoleAttribute)
  let value = str(el, kAXValueAttribute)
  let name = str(el, kAXTitleAttribute) ?? str(el, kAXDescriptionAttribute) ?? (role == "AXStaticText" ? value : nil) ?? str(el, kAXHelpAttribute)
  if let n = name { m["name"] = clip(n, 300) }
  if let v = value, role != "AXStaticText" || name != v { m["value"] = clip(shownText(el, v), maxValue) }
  return m
}

// The window under a point that isn't Tucano's: Quartz's list, front to back.
struct CGWin {
  let id: CGWindowID
  let pid: pid_t
  let bounds: CGRect
  let owner: String
  let title: String?
}

func windowAt(_ p: CGPoint?) -> CGWin? {
  guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return nil }
  for w in list {
    guard let pid = w[kCGWindowOwnerPID as String] as? pid_t, pid != hotkey.appPid, pid != getpid() else { continue }
    let layer = w[kCGWindowLayer as String] as? Int ?? 0
    guard layer >= 0 && layer < 20 else { continue } // the menu bar, the Dock and overlays sit above 20
    if let alpha = w[kCGWindowAlpha as String] as? Double, alpha <= 0.01 { continue }
    guard let b = w[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: b) else { continue }
    if r.width < 40 || r.height < 20 { continue }
    if let p = p, !r.contains(p) { continue }
    let owner = w[kCGWindowOwnerName as String] as? String ?? ""
    if owner == "Window Server" { continue }
    let id = w[kCGWindowNumber as String] as? CGWindowID ?? 0
    return CGWin(id: id, pid: pid, bounds: r, owner: owner, title: w[kCGWindowName as String] as? String)
  }
  return nil
}

var opened = Set<pid_t>()
func appElement(_ pid: pid_t) -> AXUIElement {
  let app = AXUIElementCreateApplication(pid)
  AXUIElementSetMessagingTimeout(app, 0.3)
  if !opened.contains(pid) {
    opened.insert(pid)
    // Chromium and Electron apps build their accessibility tree only when asked.
    AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
  }
  return app
}

func appName(_ pid: pid_t, _ fallback: String) -> String {
  NSRunningApplication(processIdentifier: pid)?.localizedName ?? fallback
}

// The app's icon as a small PNG (data URL), for the bar's first line. Electron's own icon lookup gives
// a blank document for an .app, so the program sends it.
var iconCache = [pid_t: String]()
func iconOf(_ pid: pid_t) -> String? {
  if let known = iconCache[pid] { return known }
  guard let icon = NSRunningApplication(processIdentifier: pid)?.icon else { return nil }
  let side = 64
  guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  icon.draw(in: NSRect(x: 0, y: 0, width: side, height: side), from: .zero, operation: .copy, fraction: 1)
  NSGraphicsContext.restoreGraphicsState()
  guard let png = rep.representation(using: .png, properties: [:]) else { return nil }
  let url = "data:image/png;base64," + png.base64EncodedString()
  iconCache[pid] = url
  return url
}

func winJSON(_ w: CGWin, axWindow: AXUIElement?) -> [String: Any] {
  var m = rectJSON(w.bounds)
  m["app"] = appName(w.pid, w.owner)
  if let t = (axWindow.flatMap { str($0, kAXTitleAttribute) }) ?? w.title, !t.isEmpty { m["title"] = t }
  m["pid"] = Int(w.pid)
  m["id"] = String(w.id)
  if let path = NSRunningApplication(processIdentifier: w.pid)?.bundleURL?.path { m["appPath"] = path }
  return m
}

func windowOf(_ el: AXUIElement) -> AXUIElement? {
  if let w = attr(el, kAXWindowAttribute) { return (w as! AXUIElement) }
  return nil
}

// The deepest element at the point, and the window around it.
func hit(_ p: CGPoint) -> (CGWin, AXUIElement?, AXUIElement?)? {
  guard let w = windowAt(p) else { return nil }
  let app = appElement(w.pid)
  var el: AXUIElement?
  let err = AXUIElementCopyElementAtPosition(app, Float(p.x), Float(p.y), &el)
  guard err == .success, let found = el else { return (w, nil, nil) }
  return (w, found, windowOf(found))
}

// The field a piece of text is in, when a person may write there: what is pointed at is the whole field.
// A long one isn't offered back (only the first `maxValue` characters are read, so a new text would lose the rest).
func fieldAround(_ el: AXUIElement) -> AXUIElement? {
  var cur: AXUIElement? = el
  for _ in 0..<7 {
    guard let c = cur else { return nil }
    let role = str(c, kAXRoleAttribute) ?? ""
    if ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField"].contains(role) { return editable(c) ? c : nil }
    if role == "AXWindow" || role == "AXWebArea" { return nil }
    cur = attr(c, kAXParentAttribute).map { $0 as! AXUIElement }
  }
  return nil
}

func editable(_ el: AXUIElement) -> Bool {
  if str(el, kAXSubroleAttribute) == "AXSecureTextField" { return false }
  if let on = attr(el, kAXEnabledAttribute) as? Bool, !on { return false }
  var settable: DarwinBoolean = false
  guard AXUIElementIsAttributeSettable(el, kAXValueAttribute as CFString, &settable) == .success, settable.boolValue else { return false }
  return ((attr(el, kAXValueAttribute) as? String)?.count ?? 0) <= maxValue
}

// The field last read for a question, with what it held: `write` puts a text there, and only there.
var picked: (field: AXUIElement, was: String)?
var pickedIn: (window: AXUIElement?, pid: pid_t, label: String?) = (nil, 0, nil)
var written: (field: AXUIElement, was: String, now: String)?

func setText(_ el: AXUIElement, _ text: String) -> Bool {
  guard AXUIElementSetAttributeValue(el, kAXValueAttribute as CFString, text as CFTypeRef) == .success else { return false }
  // Some apps say yes and change nothing: it counts once the field holds it.
  let clean = { (s: String) in s.replacingOccurrences(of: "\r\n", with: "\n").trimmingCharacters(in: .whitespacesAndNewlines) }
  for _ in 0..<10 {
    if clean((attr(el, kAXValueAttribute) as? String) ?? "") == clean(text) { return true }
    usleep(30_000)
  }
  return false
}

func label(_ el: AXUIElement) -> String? { str(el, kAXTitleAttribute) ?? str(el, kAXDescriptionAttribute) }

// A browser drops its tree while nobody reads it, and a page may draw itself again: what was held is then dead.
// The same field is found again by its label and its text, and only when a single one matches.
func alive(_ el: AXUIElement, holds: String) -> AXUIElement? {
  if str(el, kAXRoleAttribute) != nil { return el }
  guard pickedIn.pid != 0 else { return nil }
  let app = appElement(pickedIn.pid)
  let deadline = Date().addingTimeInterval(2)
  while Date() < deadline {
    var found: [AXUIElement] = []
    func walk(_ e: AXUIElement, _ depth: Int) {
      if found.count > 1 || depth > 60 || Date() > deadline { return }
      if ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField"].contains(str(e, kAXRoleAttribute) ?? "") {
        if ((attr(e, kAXValueAttribute) as? String) ?? "") == holds, label(e) == pickedIn.label { found.append(e) }
        return
      }
      for c in children(e) { walk(c, depth + 1) }
    }
    let same = pickedIn.window.flatMap { str($0, kAXRoleAttribute) != nil ? $0 : nil }
    for w in same.map({ [$0] }) ?? (attr(app, kAXWindowsAttribute) as? [AXUIElement]) ?? [] { walk(w, 0) }
    if Date() < deadline, found.count == 1 { return found[0] }
    if found.count > 1 { return nil }
    usleep(150_000) // the tree is being built again
  }
  return nil
}

func write(_ text: String?) -> Bool {
  if let p = picked, let el = alive(p.field, holds: p.was) { picked = (el, p.was) }
  if text == nil, let w = written, let el = alive(w.field, holds: w.now) { written = (el, w.was, w.now) }
  if let text = text {
    guard let p = picked, editable(p.field), ((attr(p.field, kAXValueAttribute) as? String) ?? "") == p.was else { return false }
    guard setText(p.field, text) else { return false }
    written = (p.field, p.was, (attr(p.field, kAXValueAttribute) as? String) ?? text)
    picked = (p.field, written!.now)
    return true
  }
  // No text: back to what it was, when nobody touched it since.
  guard let w = written, ((attr(w.field, kAXValueAttribute) as? String) ?? "") == w.now, setText(w.field, w.was) else { return false }
  written = nil
  picked = (w.field, w.was)
  return true
}

func elementField(_ found: AXUIElement?, _ w: CGWin) -> [String: Any]? {
  guard let found = found else { return nil }
  let field = fieldAround(found)
  let el = field ?? found
  guard let r = rect(el) else { return nil }
  // The whole window isn't a thing that was picked.
  if abs(r.width - w.bounds.width) < 4 && abs(r.height - w.bounds.height) < 4 { return nil }
  if roleOf(el) == "window" { return nil }
  var m = elemJSON(el, r)
  if field != nil { m["editable"] = true }
  // Between two lines of a paragraph a browser gives the block around it, with no words of its own.
  else if m["name"] == nil, m["value"] == nil, let words = wordsIn(el) {
    m["name"] = clip(words, 300)
    if m["role"] as? String == "group" { m["role"] = "text" }
  }
  return m
}

// The words of a small block. Nothing when it holds more than a few pieces: that is a part of the page, not a text.
func wordsIn(_ root: AXUIElement) -> String? {
  let deadline = Date().addingTimeInterval(0.06)
  var words: [String] = []
  var seen = 0
  func walk(_ e: AXUIElement, _ depth: Int) -> Bool {
    seen += 1
    if seen > 24 || depth > 4 || Date() > deadline { return false }
    if str(e, kAXRoleAttribute) == "AXStaticText" {
      if let t = str(e, kAXValueAttribute)?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty { words.append(t) }
      return true
    }
    for c in children(e) where !walk(c, depth + 1) { return false }
    return true
  }
  guard walk(root, 0), !words.isEmpty else { return nil }
  return words.joined(separator: " ")
}

// Tucano's own ordinary window is the one in front at the point (the light and the balloon sit above those).
func ownWindowAt(_ p: CGPoint) -> Bool {
  guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return false }
  for w in list {
    guard w[kCGWindowLayer as String] as? Int == 0, let b = w[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: b), r.contains(p) else { continue }
    if let alpha = w[kCGWindowAlpha as String] as? Double, alpha <= 0.01 { continue }
    return w[kCGWindowOwnerPID as String] as? pid_t == hotkey.appPid
  }
  return false
}

func at(_ p: CGPoint) -> [String: Any] {
  if ownWindowAt(p) { return ["own": true] }
  guard let (w, el, axw) = hit(p) else { return [:] }
  var m: [String: Any] = ["window": winJSON(w, axWindow: axw)]
  if let e = elementField(el, w) { m["element"] = e }
  return m
}

// The page's address, when the window is a browser: its web area's AXURL.
func urlFrom(_ el: AXUIElement?, window: AXUIElement?) -> String? {
  var cur = el
  var n = 0
  while let c = cur, n < 40 {
    if str(c, kAXRoleAttribute) == "AXWebArea", let u = attr(c, kAXURLAttribute) {
      if let url = u as? URL { return url.absoluteString }
      if let s = u as? String { return s }
    }
    cur = attr(c, kAXParentAttribute).map { $0 as! AXUIElement }
    n += 1
  }
  // Picked outside the page (the tabs, the toolbar): the first web area in the window.
  if let w = window, let area = find(w, role: "AXWebArea", budget: 400), let u = attr(area, kAXURLAttribute) {
    if let url = u as? URL { return url.absoluteString }
    if let s = u as? String { return s }
  }
  return nil
}

func find(_ root: AXUIElement, role: String, budget: Int) -> AXUIElement? {
  var queue = [root]
  var seen = 0
  while !queue.isEmpty && seen < budget {
    let e = queue.removeFirst()
    seen += 1
    if str(e, kAXRoleAttribute) == role { return e }
    queue.append(contentsOf: children(e))
  }
  return nil
}

// What a long text shows now: a terminal's or a document's value is all of it, from its first line.
func shownText(_ el: AXUIElement, _ value: String) -> String {
  guard value.count > maxValue, let r = attr(el, kAXVisibleCharacterRangeAttribute), CFGetTypeID(r) == AXValueGetTypeID() else { return value }
  var range = CFRange()
  guard AXValueGetValue(r as! AXValue, .cfRange, &range), range.length > 0 else { return value }
  var out: CFTypeRef?
  guard AXUIElementCopyParameterizedAttributeValue(el, kAXStringForRangeParameterizedAttribute as CFString, r, &out) == .success, let t = out as? String, !t.isEmpty else { return value }
  return t
}

// The lines of a text that are inside `area`. Nothing when the app doesn't say where each one is, or says a
// line it shows is out of the window (a long text that was jumped through).
func linesIn(_ el: AXUIElement, _ area: CGRect) -> String? {
  let window = attr(el, kAXWindowAttribute).flatMap { rect($0 as! AXUIElement) }
  func ask(_ name: String, _ about: CFTypeRef) -> CFTypeRef? {
    var out: CFTypeRef?
    return AXUIElementCopyParameterizedAttributeValue(el, name as CFString, about, &out) == .success ? out : nil
  }
  func value<T>(_ v: CFTypeRef?, _ type: AXValueType, _ into: T) -> T? {
    guard let v = v, CFGetTypeID(v) == AXValueGetTypeID() else { return nil }
    var out = into
    return withUnsafeMutablePointer(to: &out) { AXValueGetValue(v as! AXValue, type, $0) } ? out : nil
  }
  guard let shown = value(attr(el, kAXVisibleCharacterRangeAttribute), .cfRange, CFRange()), shown.length > 0,
    let first = ask(kAXLineForIndexParameterizedAttribute, shown.location as CFNumber) as? Int,
    let last = ask(kAXLineForIndexParameterizedAttribute, (shown.location + shown.length - 1) as CFNumber) as? Int, last >= first, last - first < 400
  else { return nil }
  var lines: [String] = []
  for n in first...last {
    guard let range = ask(kAXRangeForLineParameterizedAttribute, n as CFNumber), let at = value(ask(kAXBoundsForRangeParameterizedAttribute, range), .cgRect, CGRect.zero) else { return nil }
    if let box = window, !at.intersects(box) { return nil }
    if mostly(at, area), let t = ask(kAXStringForRangeParameterizedAttribute, range) as? String { lines.append(t.trimmingCharacters(in: .newlines)) }
  }
  return lines.joined(separator: "\n")
}

// The window's visible text in reading order, a line per element. What is scrolled out of `view` is
// skipped, or a long page would fill the text with its top and never get to what was clicked. Chromium
// squeezes those against the edge, 0 or 1 point thin, instead of saying where they are.
// `inside`: the part of it that is in the area the person drew (what it barely touches isn't).
func textOf(_ root: AXUIElement, view: CGRect, area: CGRect? = nil, deadline: Date) -> (all: String, inside: String) {
  var all = Lines()
  var inside = Lines()
  var visited = 0
  func box(_ position: AnyObject, _ size: AnyObject) -> CGRect? {
    guard !view.isEmpty, CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
    var o = CGPoint.zero
    var s = CGSize.zero
    guard AXValueGetValue(position as! AXValue, .cgPoint, &o), AXValueGetValue(size as! AXValue, .cgSize, &s) else { return nil }
    return CGRect(origin: o, size: s)
  }
  // `out`: how many holders in a row were off screen. One may still hold something on it (a box as
  // tall as the window, with a longer page inside), so it stops only after a few.
  func walk(_ e: AXUIElement, _ depth: Int, _ out: Int = 0) {
    if (all.total >= maxText && (area == nil || inside.total >= maxText)) || visited >= 20000 || depth > 60 || Date() > deadline { return }
    visited += 1
    let names = ["AXRole", "AXValue", "AXTitle", "AXDescription", "AXChildren", "AXPosition", "AXSize"] as CFArray
    var values: CFArray?
    guard AXUIElementCopyMultipleAttributeValues(e, names, [], &values) == .success, let v = values as? [AnyObject], v.count == 7 else { return }
    let at = depth > 0 ? box(v[5], v[6]) : nil
    let hidden = at.map { min($0.width, $0.height) <= 1 || !$0.intersects(view) } ?? false
    if hidden && out >= 3 { return }
    let role = v[0] as? String ?? ""
    let value = v[1] as? String
    let title = v[2] as? String
    let desc = v[3] as? String
    func add(_ s: String?) {
      all.add(s)
      guard let area = area, let at = at, mostly(at, area) else { return }
      inside.add(role == "AXTextArea" ? linesIn(e, area) ?? s : s)
    }
    switch hidden ? "" : role {
    case "AXStaticText": add(value ?? title ?? desc)
    case "AXTextField", "AXTextArea", "AXComboBox", "AXSearchField": add(value.map { shownText(e, $0) })
    case "AXHeading", "AXButton", "AXLink", "AXCheckBox", "AXRadioButton", "AXMenuButton", "AXPopUpButton", "AXTab":
      if (v[4] as? [AXUIElement])?.isEmpty ?? true { add(title ?? desc ?? value) }
    case "AXImage": add(desc.map { "[\($0)]" })
    default: break
    }
    for c in (v[4] as? [AXUIElement]) ?? [] { walk(c, depth + 1, hidden ? out + 1 : 0) }
  }
  walk(root, 0)
  return (all.text, inside.text)
}

struct Lines {
  var lines: [String] = []
  var total = 0
  mutating func add(_ s: String?) {
    guard total < maxText, let s = s?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty, s != lines.last else { return }
    lines.append(s)
    total += s.count + 1
  }
  var text: String { clip(lines.joined(separator: "\n"), maxText) }
}

func read(_ p: CGPoint?, quick: Bool = false) -> [String: Any] {
  let deadline = Date().addingTimeInterval(0.8)
  var w: CGWin?
  var el: AXUIElement?
  var axw: AXUIElement?
  if let p = p {
    guard let h = hit(p) else { return [:] }
    (w, el, axw) = h
  } else {
    // The focused window of the app in front (not Tucano).
    guard let front = NSWorkspace.shared.frontmostApplication, front.processIdentifier != getpid(), front.processIdentifier != hotkey.appPid else {
      return [:]
    }
    let app = appElement(front.processIdentifier)
    axw = attr(app, kAXFocusedWindowAttribute).map { $0 as! AXUIElement }
    el = attr(app, kAXFocusedUIElementAttribute).map { $0 as! AXUIElement }
    let r = axw.flatMap { rect($0) }
    w = windowAt(r.map { CGPoint(x: $0.midX, y: $0.midY) })
    if w == nil || w!.pid != front.processIdentifier {
      w = CGWin(id: 0, pid: front.processIdentifier, bounds: r ?? .zero, owner: front.localizedName ?? "", title: nil)
    }
  }
  guard let win = w else { return [:] }
  var wj = winJSON(win, axWindow: axw)
  if let icon = iconOf(win.pid) { wj["icon"] = icon }
  var m: [String: Any] = ["window": wj]
  if let e = elementField(el, win) { m["element"] = e }
  if quick { return m }
  written = nil
  picked = el.flatMap { fieldAround($0) }.map { ($0, (attr($0, kAXValueAttribute) as? String) ?? "") }
  pickedIn = (axw, win.pid, picked.flatMap { label($0.field) })
  if let u = urlFrom(el, window: axw) { m["url"] = u }
  let area = m["url"] != nil ? axw.flatMap { find($0, role: "AXWebArea", budget: 400) } : nil
  if let root = area ?? axw ?? (attr(appElement(win.pid), kAXFocusedWindowAttribute).map { $0 as! AXUIElement }) {
    let t = textOf(root, view: win.bounds, deadline: deadline).all
    if !t.isEmpty { m["text"] = t }
  }
  return m
}

// Most of a thing is in the area the person drew, or the area is a piece of it.
func mostly(_ r: CGRect, _ area: CGRect) -> Bool {
  let both = r.intersection(area)
  return !both.isNull && both.height >= 0.4 * min(r.height, area.height) && both.width >= 0.25 * min(r.width, area.width)
}

// An area the person drew: the window it is over, with its text and the part of it that is inside.
func read(area: CGRect) -> [String: Any] {
  let deadline = Date().addingTimeInterval(0.8)
  guard let (win, el, found) = hit(CGPoint(x: area.midX, y: area.midY)) else { return [:] }
  let axw = found ?? attr(appElement(win.pid), kAXFocusedWindowAttribute).map { $0 as! AXUIElement }
  var wj = winJSON(win, axWindow: axw)
  if let icon = iconOf(win.pid) { wj["icon"] = icon }
  var m: [String: Any] = ["window": wj]
  written = nil
  picked = nil
  if let u = urlFrom(el, window: axw) { m["url"] = u }
  if let root = (m["url"] != nil ? axw.flatMap { find($0, role: "AXWebArea", budget: 400) } : nil) ?? axw {
    let t = textOf(root, view: win.bounds, area: area, deadline: deadline)
    if !t.all.isEmpty { m["text"] = t.all }
    if !t.inside.isEmpty { m["inside"] = t.inside }
  }
  return m
}

// MARK: - Requests

let work = DispatchQueue(label: "tucano-screen.ax", qos: .userInitiated)

func point(_ req: [String: Any]) throws -> CGPoint? {
  let x = req["x"] as? NSNumber
  let y = req["y"] as? NSNumber
  if (x == nil) != (y == nil) { throw Failure(code: "bad_request", message: "x and y go together") }
  guard let x = x, let y = y else { return nil }
  return CGPoint(x: x.doubleValue, y: y.doubleValue)
}

func handle(_ req: [String: Any]) throws -> [String: Any] {
  let cmd = req["cmd"] as? String ?? ""
  switch cmd {
  case "start":
    let key = req["hotkey"] as? String ?? "ctrl+space"
    guard let mods = Hotkey.names[key] else { throw Failure(code: "bad_request", message: "unknown hotkey \(key)") }
    let pid = (req["appPid"] as? NSNumber)?.int32Value ?? 0
    var failure: Error?
    DispatchQueue.main.sync {
      hotkey.mods = mods
      hotkey.appPid = pid
      do { try hotkey.start() } catch { failure = error }
    }
    if let f = failure { throw f }
    return ["platform": "mac", "units": "points", "canPick": true]
  case "stop":
    DispatchQueue.main.sync { hotkey.stop() }
    return [:]
  case "pointing":
    guard let on = req["on"] as? Bool else { throw Failure(code: "bad_request", message: "on is needed") }
    DispatchQueue.main.sync { hotkey.pointing = on }
    return [:]
  case "permissions":
    return ["accessibility": AXIsProcessTrusted()]
  case "askAccessibility":
    let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
    return ["accessibility": AXIsProcessTrustedWithOptions(opts)]
  case "at":
    guard let p = try point(req) else { throw Failure(code: "bad_request", message: "x and y are needed") }
    return work.sync { at(p) }
  case "read":
    let p = try point(req)
    if let p = p, let w = req["w"] as? NSNumber, let h = req["h"] as? NSNumber {
      let area = CGRect(x: p.x, y: p.y, width: w.doubleValue, height: h.doubleValue)
      return work.sync { read(area: area) }
    }
    let quick = req["quick"] as? Bool ?? false
    return work.sync { read(p, quick: quick) }
  case "write":
    let text = req["text"] as? String
    if text == nil && req["undo"] as? Bool != true { throw Failure(code: "bad_request", message: "text or undo is needed") }
    return ["done": work.sync { write(text) }]
  case "screenshot":
    throw Failure(code: "unsupported", message: "the app takes the picture on a Mac")
  default:
    throw Failure(code: "unknown_command", message: "no command \(cmd)")
  }
}

// stdin on its own thread; the main thread runs the event tap's run loop.
Thread.detachNewThread {
  let requests = DispatchQueue(label: "tucano-screen.requests", attributes: .concurrent)
  while let line = readLine(strippingNewline: true) {
    if line.isEmpty { continue }
    guard let data = line.data(using: .utf8), let req = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let id = req["id"], !(id is NSNull) else {
      send(["id": NSNull(), "ok": false, "error": ["code": "bad_request", "message": "not a request"]])
      continue
    }
    if req["cmd"] as? String == "shutdown" {
      requests.sync(flags: .barrier) {}
      send(["id": id, "ok": true, "result": [String: Any]()])
      exit(0)
    }
    requests.async {
      do {
        send(["id": id, "ok": true, "result": try handle(req)])
      } catch let f as Failure {
        send(["id": id, "ok": false, "error": ["code": f.code, "message": f.message]])
      } catch {
        send(["id": id, "ok": false, "error": ["code": "internal", "message": "\(error)"]])
      }
    }
  }
  exit(0)
}

emit("ready", ["version": version])
CFRunLoopRun()
