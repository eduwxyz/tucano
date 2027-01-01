import CryptoKit
import SwiftUI
import TucanoCore
import UIKit
import WebKit

/// The drawn characters (open-bot-avatar, MIT), the same the desktop draws. The library is
/// JavaScript, so it runs in WebKit: a still one is drawn once, off screen, into a picture kept
/// on disk; a live one (blinking, thinking, happy) is a small transparent page of its own.
@MainActor @Observable
final class AvatarArt: NSObject, WKNavigationDelegate {
    static let shared = AvatarArt()

    /// The library, bundled (Resources/avatar.js): `window.OBA = { renderAvatarSvg, mountAvatar }`.
    static let script: String = Bundle.main.url(forResource: "avatar", withExtension: "js").flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""

    /// The plush renderer & assets, bundled (Resources/plush.js + Resources/plush.json).
    struct PlushAssets: Sendable {
        let script: String
        let bodies: [String: String]
        let eye: String
    }

    private struct PlushFile: Decodable {
        let bodies: [String: String]
        let eye: String
    }

    static let plush: PlushAssets = {
        let script = Bundle.main.url(forResource: "plush", withExtension: "js")
            .flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""
        let decoded = Bundle.main.url(forResource: "plush", withExtension: "json")
            .flatMap { try? Data(contentsOf: $0) }
            .flatMap { try? JSONDecoder().decode(PlushFile.self, from: $0) }
        return PlushAssets(script: script, bodies: decoded?.bodies ?? [:], eye: decoded?.eye ?? "")
    }()

    /// JSON-encodes a string literal safely for embedding in a `<script>` tag.
    static func jsString(_ s: String) -> String {
        guard let data = try? JSONEncoder().encode(s), let out = String(data: data, encoding: .utf8) else { return "\"\"" }
        return out.replacingOccurrences(of: "</", with: "<\\/")
    }

    private(set) var images: [String: UIImage] = [:]
    @ObservationIgnored private var pending = Set<String>()
    @ObservationIgnored private var web: WKWebView?
    @ObservationIgnored private var loaded = false
    @ObservationIgnored private var waiting: [CheckedContinuation<Void, Never>] = []
    @ObservationIgnored private let folder: URL = {
        let f = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("avatars", isDirectory: true)
        try? FileManager.default.createDirectory(at: f, withIntermediateDirectories: true)
        return f
    }()

    static let side = 240 // px: sharp up to the biggest still one

    /// The picture, if drawn; otherwise it gets drawn and the views that asked redraw.
    func image(_ definition: JSON, color: String, finish: AvatarFinish? = nil) -> UIImage? {
        guard let source = Self.source(definition) else { return nil }
        let id = Plush.avatarId(definition)
        let plushId = (finish == .felt && Plush.has(id)) ? id : nil
        let tag = plushId != nil ? "|felt" : ""
        let key = Self.key(source, color + tag)
        if let done = images[key] { return done }
        if !pending.contains(key) {
            pending.insert(key)
            Task { await draw(source, color: color, key: key, plushId: plushId) }
        }
        return nil
    }

    private func draw(_ source: String, color: String, key: String, plushId: String?) async {
        let file = folder.appendingPathComponent("\(key).png")
        if let data = try? Data(contentsOf: file), let img = UIImage(data: data, scale: 3) {
            images[key] = img
            return
        }
        await ready()
        guard let web else { return }
        let url: String?
        if let plushId, let bodyUrl = Self.plush.bodies[plushId] {
            let js = "return await TUCANO_PLUSH.renderStill(JSON.parse(def), color, side, bodyUrl, eyeUrl);"
            url = try? await web.callAsyncJavaScript(
                js,
                arguments: ["def": source, "color": Self.safeColor(color), "side": Self.side, "bodyUrl": bodyUrl, "eyeUrl": Self.plush.eye],
                contentWorld: .page
            ) as? String
        } else {
            let js = """
            const svg = OBA.renderAvatarSvg(JSON.parse(def), { color, size: side });
            const img = new Image();
            img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
            await img.decode();
            const c = document.createElement('canvas');
            c.width = side; c.height = side;
            c.getContext('2d').drawImage(img, 0, 0, side, side);
            return c.toDataURL('image/png');
            """
            url = try? await web.callAsyncJavaScript(js, arguments: ["def": source, "color": Self.safeColor(color), "side": Self.side], contentWorld: .page) as? String
        }
        guard let url,
              let comma = url.firstIndex(of: ","), let data = Data(base64Encoded: String(url[url.index(after: comma)...])),
              let img = UIImage(data: data, scale: 3) else { pending.remove(key); return }
        try? data.write(to: file, options: .atomic)
        images[key] = img
    }

    private func ready() async {
        if loaded { return }
        if web == nil {
            let w = WKWebView(frame: CGRect(x: 0, y: 0, width: 10, height: 10))
            w.navigationDelegate = self
            w.loadHTMLString("<!doctype html><meta charset=utf-8><script>\(Self.script)</script><script>\(Self.plush.script)</script>", baseURL: nil)
            web = w
        }
        await withCheckedContinuation { waiting.append($0) }
    }

    nonisolated func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        MainActor.assumeIsolated {
            loaded = true
            waiting.forEach { $0.resume() }
            waiting = []
        }
    }

    /// The definition as JSON text, the way the library takes it.
    static func source(_ definition: JSON) -> String? {
        // Sorted keys: the same character is always the same text, so the same picture on disk.
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        guard let data = try? encoder.encode(definition) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    private static func key(_ source: String, _ color: String) -> String {
        SHA256.hash(data: Data((source + color).utf8)).prefix(12).map { String(format: "%02x", $0) }.joined()
    }

    /// Only #rgb / #rrggbb goes into a page.
    static func safeColor(_ c: String) -> String { c.range(of: #"^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$"#, options: .regularExpression) != nil ? c : "#5d6470" }
}

/// A character that's alive: it blinks, its eyes wander, it reads while thinking, it squints
/// happy when touched. Plush characters (`finish == .felt`) run the dyed-fur animator instead.
/// `follow`: its eyes follow the finger.
struct LiveAvatar: UIViewRepresentable {
    let definition: JSON
    let color: String
    var finish: AvatarFinish? = nil
    var mood = "idle"
    var asks = false
    var follow = false

    func makeUIView(context: Context) -> WKWebView {
        let web = WKWebView(frame: .zero)
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.isUserInteractionEnabled = follow
        web.accessibilityElementsHidden = true
        let def = (AvatarArt.source(definition) ?? "null").replacingOccurrences(of: "</", with: "<\\/")
        let id = Plush.avatarId(definition)
        let page: String
        if finish == .felt, let id, Plush.has(id), let bodyUrl = AvatarArt.plush.bodies[id] {
            let safeScript = AvatarArt.plush.script.replacingOccurrences(of: "</script", with: "<\\/script", options: .caseInsensitive)
            page = """
            <!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1,user-scalable=no">
            <style>html,body{margin:0;height:100%;background:transparent;overflow:hidden;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}#a{position:absolute;inset:0}</style>
            <div id=a></div><script>\(safeScript)</script>
            <script>
            let mood = '\(mood)', asks = \(asks), av = null;
            function mount() {
              if (av) return;
              if (innerWidth < 8 || innerHeight < 8) { requestAnimationFrame(mount); return; }
              av = TUCANO_PLUSH.mountLive(document.getElementById('a'), {
                definition: \(def),
                color: '\(AvatarArt.safeColor(color))',
                bodyUrl: \(AvatarArt.jsString(bodyUrl)),
                eyeUrl: \(AvatarArt.jsString(AvatarArt.plush.eye)),
                mood,
                asks,
                follow: \(follow),
                size: Math.min(innerWidth, innerHeight)
              });
            }
            addEventListener('resize', mount);
            mount();
            window.setMood = m => { mood = m; if (av) av.update({ mood: m }) };
            window.setAsks = v => { asks = !!v; if (av) av.update({ asks: !!v }) };
            </script>
            """
        } else {
            page = """
            <!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1,user-scalable=no">
            <style>html,body{margin:0;height:100%;background:transparent;overflow:hidden;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}#a{position:absolute;inset:0}</style>
            <div id=a></div><script>\(AvatarArt.script)</script>
            <script>
            let mood = '\(mood)', joy = 0;
            const av = OBA.mountAvatar(document.getElementById('a'), { definition: \(def), color: '\(AvatarArt.safeColor(color))', mood, followPointer: \(follow), label: '' });
            window.setMood = m => { mood = m; if (!joy) av.update({ mood: m }) };
            window.setAsks = () => {};
            document.addEventListener('pointerdown', () => { clearTimeout(joy); av.update({ mood: 'happy' }); joy = setTimeout(() => { joy = 0; av.update({ mood }) }, 1100) });
            </script>
            """
        }
        web.loadHTMLString(page, baseURL: nil)
        context.coordinator.mood = mood
        context.coordinator.asks = asks
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        if context.coordinator.mood != mood, ["idle", "thinking", "happy"].contains(mood) {
            context.coordinator.mood = mood
            web.evaluateJavaScript("window.setMood && setMood('\(mood)')")
        }
        if context.coordinator.asks != asks {
            context.coordinator.asks = asks
            web.evaluateJavaScript("window.setAsks && setAsks(\(asks ? "true" : "false"))")
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }
    final class Coordinator {
        var mood = ""
        var asks = false
    }
}

/// An agent's drawn character with nothing around it: still, or alive when `live`.
struct DrawnAgent: View {
    let agent: Agent
    var live = false
    var mood = "idle"
    var asks = false
    var follow = false
    @State private var art = AvatarArt.shared

    var body: some View {
        if let def = agent.avatar {
            if live {
                LiveAvatar(definition: def, color: agent.hexColor, finish: agent.avatarFinish, mood: mood, asks: asks, follow: follow)
            } else if let img = art.image(def, color: agent.hexColor, finish: agent.avatarFinish) {
                Image(uiImage: img).resizable().scaledToFit()
            } else {
                Color.clear
            }
        }
    }
}
