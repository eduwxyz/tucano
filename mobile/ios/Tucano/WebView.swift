import SwiftUI
import TucanoCore
import UIKit
import WebKit

/// The server's own page, which brings its own bridge to its core over HTTP. This app gives it
/// nothing of its own (no script message handlers): a server, even one taken over, reaches nothing
/// on the phone through it. Each server keeps its own cookies and storage, apart from the others'.
struct ServerWebView: UIViewRepresentable {
    let server: Server
    let token: String
    var start: URL? = nil // a page of the server's (a preview) instead of its root
    var onOpenWindow: (URL) -> Void = { _ in }
    var onDownloaded: (URL) -> Void = { _ in }

    static func store(for server: Server) -> WKWebsiteDataStore { WKWebsiteDataStore(forIdentifier: server.id) }

    /// Forgetting a server: its cookies, its storage, its cache.
    @MainActor static func forget(_ server: Server) async {
        try? await WKWebsiteDataStore.remove(forIdentifier: server.id)
    }

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = Self.store(for: server)
        config.allowsInlineMediaPlayback = true
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        // A page opened from a message (an artifact, a preview): swiping goes back through its links.
        // The full Tucano is one page of its own, where a swipe would only leave it.
        web.allowsBackForwardNavigationGestures = start != nil
        web.isInspectable = true // Safari's Web Inspector, from the Mac: for us, while it's being built
        let refresh = UIRefreshControl()
        refresh.addTarget(context.coordinator, action: #selector(Coordinator.reload(_:)), for: .valueChanged)
        web.scrollView.refreshControl = refresh
        context.coordinator.web = web
        context.coordinator.signInAndLoad(web)
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        context.coordinator.parent = self
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
        var parent: ServerWebView
        weak var web: WKWebView?
        private var downloads: [ObjectIdentifier: URL] = [:]

        init(_ parent: ServerWebView) { self.parent = parent }

        /// Signed in the way the server's own link would: its cookie, so the token is in no address.
        func signInAndLoad(_ web: WKWebView) {
            let origin = parent.server.origin
            var props: [HTTPCookiePropertyKey: Any] = [
                .name: "tucano", .value: parent.token, .domain: origin.host ?? "", .path: "/",
                .expires: Date().addingTimeInterval(365 * 86400), HTTPCookiePropertyKey("HttpOnly"): "TRUE",
            ]
            if origin.scheme == "https" { props[.secure] = "TRUE" }
            let page = parent.start ?? origin.appendingPathComponent("")
            guard let cookie = HTTPCookie(properties: props) else {
                web.load(URLRequest(url: page))
                return
            }
            web.configuration.websiteDataStore.httpCookieStore.setCookie(cookie) {
                web.load(URLRequest(url: page))
            }
        }

        // Pulling down starts the page again: its own reconnect, by hand.
        @objc func reload(_ sender: UIRefreshControl) {
            web?.reload()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { sender.endRefreshing() }
        }

        // A computer at home: its own certificate, the one whose fingerprint came in the QR code (Pin).
        func webView(_ web: WKWebView, respondTo challenge: URLAuthenticationChallenge) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
            Pin.answer(challenge, pin: parent.server.pin)
        }

        // MARK: where it may go

        func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard let url = action.request.url else { return .cancel }
            // Frames inside the page (an agent's page in the panel) follow the page's own policy.
            if let frame = action.targetFrame, !frame.isMainFrame { return .allow }
            if action.shouldPerformDownload { return .download }
            switch Navigation.decide(url, server: parent.server.origin) {
            case .stay: return .allow
            case .outside:
                await UIApplication.shared.open(url)
                return .cancel
            case .refuse: return .cancel
            }
        }

        func webView(_ web: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
            let attachment = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().hasPrefix("attachment") ?? false
            return attachment || !response.canShowMIMEType ? .download : .allow
        }

        // window.open: the server's previews in a sheet of their own (same sign-in); the web, outside.
        func webView(_ web: WKWebView, createWebViewWith config: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            guard let url = action.request.url else { return nil }
            switch Navigation.decide(url, server: parent.server.origin) {
            case .stay: parent.onOpenWindow(url)
            case .outside: UIApplication.shared.open(url)
            case .refuse: break
            }
            return nil
        }

        // The microphone, for dictation: audio only, and only for this server's own page.
        func webView(_ web: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin, initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision {
            let mine = origin.host == parent.server.origin.host && origin.protocol == parent.server.origin.scheme
            return mine && type == .microphone ? .prompt : .deny
        }

        // MARK: downloads: a file an agent made, saved here and offered to share or save

        func webView(_ web: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
        func webView(_ web: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

        func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String) async -> URL? {
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let file = dir.appendingPathComponent(suggestedFilename)
            downloads[ObjectIdentifier(download)] = file
            return file
        }

        func downloadDidFinish(_ download: WKDownload) {
            if let file = downloads.removeValue(forKey: ObjectIdentifier(download)) { parent.onDownloaded(file) }
        }

        func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
            downloads.removeValue(forKey: ObjectIdentifier(download))
        }
    }
}
