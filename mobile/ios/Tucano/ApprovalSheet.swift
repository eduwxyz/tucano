import SwiftUI
import TucanoCore
import UIKit

/// Deciding an agent's request to act (Aprovacao.dc.html): who asks and for whom, what it wants
/// to do, with which values, and the decision: approve (holding, when it can't be undone), ask for
/// a change in the conversation where it asked, or decline with an optional reason.
struct ApprovalSheet: View {
    let approval: Approval
    var refusingAtStart = false
    /// Where "Pedir ajuste" takes you: the conversation it asked in.
    var openConversation: ((String) -> Void)? = nil
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var always = false
    @State private var refusing = false
    @State private var reason = ""
    @State private var expanded = false
    @State private var busy = false
    @State private var error: String?
    @FocusState private var reasonFocused: Bool

    var body: some View {
        let agent = store.agent(approval.agentId)
        let name = agent?.name ?? String(localized: "Um agente")
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 12) {
                    AgentFace(agent: agent, size: 48)
                    VStack(alignment: .leading, spacing: 2) {
                        Emphasized(text: String(localized: "**\(name.markdownSafe)** pede sua aprovação"))
                        Text(context).foregroundStyle(Theme.text2)
                    }
                    .font(.system(size: 14))
                    Spacer(minLength: 0)
                    if approval.highRisk { Pill(text: String(localized: "alto risco"), color: Theme.danger) }
                }
                Text("\(name) quer \(approval.toolWords)")
                    .font(.display(28, .black)).foregroundStyle(Theme.text).fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 16)
                if !approval.why.isEmpty {
                    Text(approval.why).font(.system(size: 15)).foregroundStyle(Theme.text2).lineSpacing(2).fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 8)
                }
                if let checked = approval.checked, !checked.isEmpty {
                    Text(checked).font(.callout).foregroundStyle(Theme.text2).padding(.top, 8)
                }
                ForEach(approval.sources.indices, id: \.self) { i in
                    if case .object(let source) = approval.sources[i] {
                        Text([source["name"]?.plain, source["link"]?.plain].compactMap { $0 }.joined(separator: " · "))
                            .font(.caption).foregroundStyle(Theme.text3).textSelection(.enabled)
                    }
                }
                if !args.isEmpty { argsCard.padding(.top, 16) }
                if approval.highRisk {
                    Label("Vale só pra esta ação, com estes valores. Ações de alto risco sempre perguntam.", systemImage: "exclamationmark.shield.fill")
                        .font(.system(size: 14)).foregroundStyle(Theme.text2)
                        .padding(.horizontal, 16).padding(.vertical, 12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.sunk, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                        .padding(.top, 14)
                } else if store.canRemember(approval) {
                    Toggle(isOn: $always) {
                        Text("Não perguntar mais pra \(approval.toolWords)").font(.system(size: 14)).foregroundStyle(Theme.text)
                    }
                    .tint(Theme.action)
                    .padding(.horizontal, 16).padding(.vertical, 10)
                    .background(Theme.sunk, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    .padding(.top, 14)
                    if always {
                        Text("\(name) vai usar \(approval.toolWords) sem pedir de novo.").font(.system(size: 13)).foregroundStyle(Theme.text3)
                            .padding(.horizontal, 8).padding(.top, 6)
                    }
                }
            }
            .padding(.horizontal, 20).padding(.top, 26).padding(.bottom, 16)
        }
        .scrollBounceBehavior(.basedOnSize)
        .safeAreaInset(edge: .bottom, spacing: 0) { actions.padding(.horizontal, 20).padding(.top, 10).padding(.bottom, 12).background(Theme.bg) }
        .background(Theme.bg)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(34)
        .presentationBackground(Theme.bg)
        .animation(.spring(duration: 0.3), value: refusing)
        .animation(.spring(duration: 0.3), value: expanded)
        .interactiveDismissDisabled(busy)
        .onAppear { if !open { dismiss() } else if refusingAtStart { refusing = true } }
        // Decided elsewhere (another phone, the page, someone covering): nothing left to do here.
        .onChange(of: open) { if !$1 { dismiss() } }
    }

    // MARK: who, for whom, when

    private var context: String {
        var parts: [String] = []
        if let p = approval.requestedBy, p != store.you { parts.append(String(localized: "a pedido de \(store.name(ofPerson: p))")) }
        else if let b = approval.behalf, !b.isEmpty { parts.append(b) }
        if !approval.connectorName.isEmpty { parts.append(approval.connectorName) }
        if approval.createdAt > 0 { parts.append(When.ago(approval.createdAt)) }
        return parts.joined(separator: " · ")
    }

    /// Still waiting on a decision, as far as this phone knows.
    private var open: Bool {
        !approval.isAccess && !approval.isConnection && !approval.needsFullApp &&
            store.approvals.contains { $0.id == approval.id && store.canDecide($0) }
    }

    // MARK: the values

    private struct Arg: Identifiable { let key: String; let value: String; var id: String { key }; var long: Bool { value.count > 64 || value.contains("\n") } }

    /// The arguments as words: short ones first (to, subject), the long ones (a body) after.
    private var args: [Arg] {
        let all = approval.args.sorted { $0.key < $1.key }.compactMap { k, v -> Arg? in
            guard let text = v.plain ?? compact(v), !text.isEmpty else { return nil }
            return Arg(key: k.replacingOccurrences(of: "_", with: " ").firstCapitalized, value: text)
        }
        return all.filter { !$0.long } + all.filter(\.long)
    }

    private func compact(_ v: JSON) -> String? {
        guard let data = try? JSONEncoder().encode(v), let s = String(data: data, encoding: .utf8), s != "null" else { return nil }
        return s
    }

    private var argsCard: some View {
        let all = args
        let short = all.filter { !$0.long }
        let long = all.filter(\.long)
        let shownShort = expanded ? short : Array(short.prefix(3))
        let shownLong = expanded ? long : Array(long.prefix(1))
        let more = !expanded && (short.count > 3 || long.count > 1 || long.first.map { $0.value.count > 180 || $0.value.filter { $0 == "\n" }.count > 3 } == true)
        return VStack(alignment: .leading, spacing: 10) {
            ForEach(shownShort) { a in
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(a.key).foregroundStyle(Theme.text3).frame(width: 76, alignment: .leading).lineLimit(2)
                    Text(a.value).foregroundStyle(Theme.text).lineLimit(expanded ? nil : 2).textSelection(.enabled)
                }
                .font(.system(size: 14))
            }
            ForEach(shownLong) { a in
                if !shownShort.isEmpty || a.id != shownLong.first?.id { Rectangle().fill(Theme.chip).frame(height: 1) }
                VStack(alignment: .leading, spacing: 4) {
                    Text(a.key).font(.system(size: 13)).foregroundStyle(Theme.text3)
                    Text(a.value).font(.system(size: 14)).foregroundStyle(Theme.text2).lineSpacing(3).lineLimit(expanded ? nil : 4).textSelection(.enabled)
                }
            }
            if more || expanded {
                Button(expanded ? String(localized: "Ver menos") : String(localized: "Ver tudo")) { expanded.toggle() }
                    .font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.actionText)
                    .frame(minHeight: 32)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.panel, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }

    // MARK: the decision

    private var actions: some View {
        VStack(spacing: 0) {
            if let error {
                Label(error, systemImage: "exclamationmark.triangle.fill")
                    .font(.system(size: 14)).foregroundStyle(Theme.danger)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.bottom, 8)
            }
            choices
        }
    }

    @ViewBuilder private var choices: some View {
        if refusing {
            VStack(spacing: 8) {
                TextField("Por que não? (opcional)", text: $reason, axis: .vertical)
                    .lineLimit(1...4).focused($reasonFocused)
                    .font(.system(size: 16))
                    .padding(.horizontal, 18).padding(.vertical, 14)
                    .background(Theme.panel, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                Button { decide(approve: false) } label: { if busy { ProgressView().tint(.white) } else { Text("Recusar") } }
                    .buttonStyle(BigButtonStyle(color: Theme.danger))
                    .disabled(busy)
                Button("Voltar") { refusing = false; reasonFocused = false }.buttonStyle(.quiet).disabled(busy)
            }
            .onAppear { reasonFocused = true }
        } else {
            VStack(spacing: 8) {
                if busy {
                    ProgressView().tint(.white).frame(maxWidth: .infinity, minHeight: 58).background(Theme.action, in: Capsule())
                } else if approval.highRisk {
                    HoldToApprove { decide(approve: true) }
                } else {
                    Button { decide(approve: true) } label: { Text("Aprovar") }
                        .buttonStyle(.big)
                }
                HStack(spacing: 8) {
                    Button { adjust() } label: { Text("Pedir ajuste") }.buttonStyle(.soft)
                    Button { error = nil; refusing = true } label: { Text("Recusar") }.buttonStyle(SoftButtonStyle(text: Theme.danger))
                }
                .disabled(busy)
            }
        }
    }

    /// The sheet stays, with a spinner, until the server took the decision; a refusal or no
    /// connection shows here, with the reason still typed.
    private func decide(approve: Bool) {
        guard !busy, open else { return }
        busy = true
        error = nil
        Task {
            do {
                try await store.decide(approval, approve: approve, reason: approve ? nil : reason.trimmingCharacters(in: .whitespacesAndNewlines), always: approve && always && store.canRemember(approval))
                if approve && !approval.highRisk { UINotificationFeedbackGenerator().notificationOccurred(.success) }
                busy = false
                dismiss()
            } catch {
                busy = false
                self.error = String(localized: "Não consegui registrar a decisão. \(error.localizedDescription)")
                UINotificationFeedbackGenerator().notificationOccurred(.error)
            }
        }
    }

    /// Back to the conversation it asked in, to say what to change (the approval keeps waiting).
    private func adjust() {
        let c = approval.conversationId
        dismiss()
        guard !c.isEmpty, store.openConversation != c else { return } // already there: the composer is under the sheet
        Task {
            try? await Task.sleep(nanoseconds: 350_000_000) // the sheet goes first, then the push
            if let openConversation { openConversation(c) } else { store.go(.chat(c)) }
        }
    }
}
