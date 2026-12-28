import SwiftUI
import TucanoCore

/// The views of connectors' tools under a reply: the question before a connector's first one, then a card
/// that opens it. Nothing when the server says there is nothing to show.
struct ConnectorViewStrip: View {
    let ids: [String]
    @Environment(Store.self) private var store
    @State private var shown: [ConnectorView] = []
    @State private var opened: ConnectorView?

    /// Decided on one card, or on another device, every card of that connector follows.
    private struct Key: Hashable { var ids: [String]; var decided: [String: ConnectorViews] }
    private var key: Key { Key(ids: ids, decided: Dictionary(store.connectors.compactMap { c in c.views.map { (c.id, $0) } }) { $1 }) }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(ConnectorView.cards(shown)) { v in
                if v.asking { ask(v) } else { Button { opened = v } label: { card(v) }.buttonStyle(.plain) }
            }
        }
        .task(id: key) {
            var found: [ConnectorView] = []
            for id in ids {
                if let v = try? await store.request("connectorView", ["id": .string(id), "brief": .bool(true)])?.decode(ConnectorView.self) { found.append(v) }
            }
            if !Task.isCancelled { shown = found }
        }
        .sheet(item: $opened) { v in
            if let url = v.page(on: store.server.origin) { ServerPage(url: url, title: v.name) }
        }
    }

    private func card(_ v: ConnectorView) -> some View {
        HStack(spacing: 12) {
            IconTile(systemImage: "macwindow", size: 40)
            VStack(alignment: .leading, spacing: 2) {
                Text(v.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                Text("Tela interativa").font(.caption).foregroundStyle(Theme.text3)
            }
            Spacer(minLength: 0)
            Image(systemName: "arrow.up.forward.square").foregroundStyle(Theme.text3)
        }
        .padding(12)
        .frame(maxWidth: 300)
        .background(Theme.panel, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    /// Whose page it is and where it goes. Nothing of it runs until the yes.
    private func ask(_ v: ConnectorView) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("\(v.name) pode mostrar este resultado numa tela interativa").font(.subheadline.weight(.semibold))
            Text("É uma página feita por \(v.name), que roda separada do Tucano. O que ela quiser mudar ou enviar pelo conector pede a sua confirmação antes. A resposta vale pra todas as telas de \(v.name).").font(.footnote).foregroundStyle(Theme.text2)
            if !v.domains.isEmpty {
                Text("Ela carrega código ou dados de: \(v.domains.joined(separator: ", ")). O que ela mostra pode ser enviado pra lá.").font(.footnote).foregroundStyle(Theme.text2)
            }
            HStack(spacing: 10) {
                Button { decide(v, false) } label: { Text("Deixar só o texto").frame(maxWidth: .infinity) }.buttonStyle(.bordered)
                Button { decide(v, true) } label: { Text("Mostrar telas").frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent)
            }
            .font(.subheadline.weight(.semibold))
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(16)
        .background(Theme.panel, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
    }

    private func decide(_ v: ConnectorView, _ on: Bool) {
        Task { await store.setConnectorViews(v.connectorId, on, asked: on ? v.id : nil) }
    }
}
