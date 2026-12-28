import SwiftUI
import TucanoCore
import UIKit

/// What an agent showed with a reply: pictures inline, the rest as cards that open the file.
struct ArtifactStrip: View {
    let artifacts: [Artifact]
    @Environment(Store.self) private var store
    @State private var viewing: Artifact?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(artifacts) { a in
                if a.kind == "image" {
                    RemoteImage(path: a.path).frame(maxWidth: 280, maxHeight: 280, alignment: .leading)
                        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                        .onTapGesture { viewing = a }
                } else {
                    Button { store.page = URL(string: a.path, relativeTo: store.server.origin.appendingPathComponent(""))?.absoluteURL } label: { card(a) }.buttonStyle(.plain)
                }
            }
        }
        .fullScreenCover(item: $viewing) { a in ImageViewer(path: a.path, title: a.title ?? a.name) }
    }

    private func card(_ a: Artifact) -> some View {
        HStack(spacing: 12) {
            IconTile(systemImage: Self.icon(a.kind), size: 40)
            VStack(alignment: .leading, spacing: 2) {
                Text(a.title.flatMap { $0.isEmpty ? nil : $0 } ?? a.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                Text([Self.word(a.kind), a.size.map { ByteCountFormatter.string(fromByteCount: Int64($0), countStyle: .file) }].compactMap { $0 }.joined(separator: " · ")).font(.caption).foregroundStyle(Theme.text3)
            }
            Spacer(minLength: 0)
            Image(systemName: "arrow.up.forward.square").foregroundStyle(Theme.text3)
        }
        .padding(12)
        .frame(maxWidth: 300)
        .background(Theme.panel, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
    }

    static func icon(_ kind: String?) -> String {
        ["video": "play.rectangle.fill", "markdown": "doc.richtext", "html": "globe", "pdf": "doc.fill", "csv": "tablecells", "text": "doc.plaintext"][kind ?? ""] ?? "doc"
    }
    static func word(_ kind: String?) -> String? {
        ["video": String(localized: "Vídeo"), "markdown": String(localized: "Documento"), "html": String(localized: "Página"), "pdf": "PDF", "csv": String(localized: "Planilha"), "text": String(localized: "Texto")][kind ?? ""]
    }
}

/// A picture of the server's, fetched signed in.
struct RemoteImage: View {
    let path: String
    @Environment(Store.self) private var store
    @State private var image: UIImage?
    @State private var failed = false

    var body: some View {
        Group {
            if let image { Image(uiImage: image).resizable().scaledToFit() }
            else if failed { Image(systemName: "photo").font(.title).foregroundStyle(Theme.text3).frame(width: 120, height: 90).background(Theme.panel) }
            else { ProgressView().frame(width: 160, height: 120).background(Theme.panel) }
        }
        .task(id: path) {
            do { image = UIImage(data: try await store.fetch(path)) ; failed = image == nil } catch { failed = true }
        }
    }
}

/// A picture, full screen: pinch to zoom, share or save.
struct ImageViewer: View {
    let path: String
    let title: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var scale: CGFloat = 1
    @State private var sharing: [Any]?

    var body: some View {
        NavigationStack {
            ScrollView([.horizontal, .vertical], showsIndicators: false) {
                RemoteImage(path: path).scaleEffect(scale).gesture(MagnifyGesture().onChanged { scale = max(1, min(5, $0.magnification)) })
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .background(.black)
            .navigationTitle(title).navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Fechar") { dismiss() } }
                ToolbarItem(placement: .primaryAction) {
                    Button("Compartilhar", systemImage: "square.and.arrow.up") {
                        Task { if let d = try? await store.fetch(path), let img = UIImage(data: d) { sharing = [img] } }
                    }
                }
            }
            .sheet(isPresented: Binding(get: { sharing != nil }, set: { if !$0 { sharing = nil } })) { ShareSheet(items: sharing ?? []).presentationDetents([.medium, .large]) }
        }
        .preferredColorScheme(.dark)
    }
}

/// A page of the server's in the app, signed in: a file an agent made, a site it's running.
struct ServerPage: View {
    let url: URL
    var title: String? = nil // what it is, when its address doesn't say
    @Environment(Store.self) private var store
    @Environment(Servers.self) private var servers
    @Environment(\.dismiss) private var dismiss
    @State private var shared: URL?
    @State private var opened: URL? // a link the page opened in a new window: here, in its place

    var body: some View {
        NavigationStack {
            Group {
                if let token = servers.token(for: store.server) {
                    ServerWebView(server: store.server, token: token, start: opened ?? url, onOpenWindow: { opened = $0 }, onDownloaded: { shared = $0 })
                        .id(opened ?? url)
                }
            }
            .ignoresSafeArea(edges: .bottom)
            .navigationTitle(title ?? (url.host?.hasPrefix(String(url.port ?? 0)) == true ? String(localized: "Prévia") : url.lastPathComponent.removingPercentEncoding ?? ""))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Fechar") { dismiss() } }
            }
            .sheet(item: $shared) { file in ShareSheet(items: [file]).presentationDetents([.medium, .large]) }
        }
        .tint(Theme.accent)
    }
}

/// Files a message cites by path (`/home/…/relatorio.pdf`): the server says what each can do
/// (show, download), and a tap opens it.
struct CitedFiles: View {
    let message: Message
    @Environment(Store.self) private var store
    @State private var files: [(path: String, url: URL, kind: String)] = []

    var body: some View {
        if !files.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(files, id: \.path) { f in
                        Button { store.page = f.url } label: {
                            Label((f.path as NSString).lastPathComponent, systemImage: ArtifactStrip.icon(f.kind == "image" ? "image" : f.kind == "folder" ? "file" : f.kind))
                                .font(.system(size: 12, weight: .semibold)).foregroundStyle(Theme.text2).lineLimit(1)
                                .padding(.horizontal, 10).frame(minHeight: 30)
                                .background(Theme.panel, in: Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
        Color.clear.frame(height: 0).task(id: message.text.count) { await look() }
    }

    private func look() async {
        guard message.run?.isWorking != true else { return }
        let paths = Self.paths(message.text)
        guard !paths.isEmpty else { return }
        var found: [(String, URL, String)] = []
        for p in paths.prefix(6) {
            guard case .object(let o)? = try? await store.request("localPath", ["messageId": .string(message.id), "path": .string(p)]),
                  let link = o["url"]?.plain ?? o["download"]?.plain,
                  let url = URL(string: link, relativeTo: store.server.origin.appendingPathComponent(""))?.absoluteURL else { continue }
            found.append((p, url, o["kind"]?.plain ?? "file"))
        }
        files = found
    }

    /// Absolute paths in code spans: how agents cite a file.
    static func paths(_ text: String) -> [String] {
        let re = try! NSRegularExpression(pattern: "`(/[^`\\n]+\\.[A-Za-z0-9]{1,6})`")
        let ns = text as NSString
        var out: [String] = []
        for m in re.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            let p = ns.substring(with: m.range(at: 1))
            if !out.contains(p) { out.append(p) }
        }
        return out
    }
}
