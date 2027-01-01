import SwiftUI
import TucanoCore

/// The server sends an admin this one card. Never fetch the member's message or use a batch RPC here.
struct ForwardedCard: View {
    let item: InboxProposal
    @Environment(Store.self) private var store

    var body: some View {
        if store.isAdmin {
            VStack(alignment: .leading, spacing: 8) {
                Label("a pedido de \(store.name(ofPerson: item.by))", systemImage: "person.crop.circle.badge.checkmark")
                    .font(.caption.weight(.semibold)).foregroundStyle(Theme.text2)
                if let proposal = item.proposal {
                    ProposalCard(messageId: item.messageId, index: item.index, proposal: proposal)
                        .id(ProposalAddress(item.messageId, item.index, proposal))
                } else { FullAppDecision() }
            }
        }
    }
}

struct ProposalGroup: View {
    let message: Message
    let run: Run
    @Environment(Store.self) private var store
    @State private var confirmation: ProposalAction?
    @State private var error: String?
    @State private var result: ProposalsResult?
    @State private var undoing = false
    @State private var busy = false

    private var blocked: Bool { busy || store.decidingProposals.contains(message.id) }

    var body: some View {
        let review = store.review(run, in: message)
        VStack(alignment: .leading, spacing: 12) {
            if run.proposals.count + (run.agentDraft == nil ? 0 : 1) > 1 {
                Text("Propostas").font(.headline).accessibilityAddTraits(.isHeader)
            }
            if let result { report(result) }
            if let draft = run.agentDraft {
                DraftCard(message: message, draft: draft, replaced: review.draftReplaced)
            }
            ForEach(run.orderedProposals, id: \.self) { i in
                let p = run.proposals[i]
                ProposalCard(messageId: message.id, index: i, proposal: p, run: run, replaced: review.replaced.contains(i))
                    .id(ProposalAddress(message.id, i, p))
            }
            if review.count > 1 && review.canGroup {
                Button("Aplicar todos (\(review.count))") { confirmation = .applyAll(draft: review.includeDraft) }
                    .buttonStyle(.big).disabled(!review.canApply)
                Button("Descartar todos") { confirmation = .dismissAll(draft: review.includeDraft) }.buttonStyle(.quiet)
            }
            if review.undoCount > 1 && review.canUndo {
                Button("Desfazer tudo (\(review.undoCount))") { confirmation = .undoAll }.buttonStyle(.soft)
            }
        }
        .disabled(blocked)
        .sheet(item: $confirmation, onDismiss: { error = nil }) { action in
            batchSheet(action, review: review)
        }
    }

    private func allowed(_ action: ProposalAction, _ review: ProposalReview) -> Bool {
        switch action {
        case .undoAll: review.canUndo && review.undoCount > 0
        case .applyAll(let draft): review.canApply && review.count > 0 && draft == review.includeDraft
        case .dismissAll(let draft): review.canGroup && review.count > 0 && draft == review.includeDraft
        default: false
        }
    }

    private func batchSheet(_ action: ProposalAction, review: ProposalReview) -> some View {
        let undo = action == .undoAll
        let indices = undo ? review.undoable : review.pending
        return NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    switch action {
                    case .undoAll: Text("Desfazer todas as mudanças disponíveis desta resposta?")
                    case .dismissAll: Text("Descartar todas as propostas abertas desta resposta?")
                    default: Text("Aplicar todas as propostas abertas desta resposta? Cada mudança pode dar certo ou falhar separadamente.")
                    }
                    if let draft = run.agentDraft, undo ? review.undoDraft : review.includeDraft {
                        ProposalDraftDetails(draft: draft).card()
                    }
                    ForEach(indices, id: \.self) { i in
                        let p = run.proposals[i]
                        VStack(alignment: .leading, spacing: 10) {
                            Label(p.title(in: store), systemImage: p.icon).font(.headline)
                            if case .applyAll = action, p.forAdmin && !store.isAdmin {
                                Pill(text: String(localized: "Pedir a um admin"))
                            }
                            ProposalDetails(proposal: p)
                        }
                        .card()
                    }
                    if let error { Text(error).font(.callout).foregroundStyle(Theme.danger) }
                    if busy { ProgressView() }
                    Button("Confirmar") { submit(action) }.buttonStyle(.big).disabled(blocked || !allowed(action, review))
                }
                .padding(20)
            }
            .background(Theme.bg)
            .navigationTitle("Mudanças a revisar")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { confirmation = nil }.disabled(busy) }
            }
        }
        .interactiveDismissDisabled(busy)
    }

    private func report(_ result: ProposalsResult) -> some View {
        let done = result.applied.count + (result.draft != nil && result.draft?.error == nil ? 1 : 0)
        return VStack(alignment: .leading, spacing: 6) {
            if undoing { Text("Mudanças desfeitas: \(done)") }
            else { Text("Propostas aplicadas: \(done)") }
            if !result.forwarded.isEmpty { Text("Enviadas aos admins: \(result.forwarded.count)") }
            if let failure = result.draft?.error {
                Text(verbatim: "\(run.agentDraft?.name ?? "") · \(failure)").foregroundStyle(Theme.danger)
            }
            ForEach(result.failed.indices, id: \.self) { i in
                let f = result.failed[i]
                let title = run.proposals.indices.contains(f.index) ? run.proposals[f.index].title(in: store) : String(localized: "Proposta")
                Text(verbatim: "\(title) · \(f.error)").foregroundStyle(Theme.danger)
            }
        }
        .font(.callout).accessibilityElement(children: .combine)
    }

    private func submit(_ action: ProposalAction) {
        guard !blocked, allowed(action, store.review(run, in: message)) else { return }
        busy = true
        error = nil
        result = nil
        undoing = action == .undoAll
        Task {
            defer { busy = false }
            do {
                result = try await store.changeProposal(message.id, action, reviewed: .reply(run))
                confirmation = nil
            } catch { self.error = error.localizedDescription }
        }
    }
}

private struct ProposalCard: View {
    let messageId: String
    let index: Int
    let proposal: Proposal
    var run: Run? = nil
    var replaced = false
    @Environment(Store.self) private var store
    @State private var reviewing = false
    @State private var busy = false
    @State private var error: String?
    @State private var editing = false
    @State private var instructions = ""
    @State private var confirming = false

    private var blocked: Bool { busy || store.decidingProposals.contains(messageId) }
    private var forward: Bool { proposal.forAdmin && !store.isAdmin }
    private var sent: Bool { store.forwarded.contains(ProposalAddress(messageId, index, proposal)) }
    private var unmet: [String] { proposal.unmet(in: run, team: store.team) }
    private var destructive: Bool { proposal.kind == .archive || proposal.action == "delete" }
    private var open: Bool { proposal.pending && !replaced && !sent && run?.isWorking != true }
    private var undoable: Bool { run?.isWorking != true && proposal.canUndo(admin: store.isAdmin) }
    private var validEdit: Bool { !editing || (store.isAdmin && !instructions.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            heading
            if let reason = proposal.reason, !reason.isEmpty {
                Text(reason).font(.callout).foregroundStyle(Theme.text2).lineLimit(3).fixedSize(horizontal: false, vertical: true)
            }
            status
            if proposal.kind == .unknown || messageId.isEmpty || index < 0 {
                Text("Use o Tucano completo pra revisar esta proposta.").font(.callout).foregroundStyle(Theme.text2)
                FullAppDecision()
            } else {
                Button { reviewing = true } label: {
                    if open || undoable { Text("Revisar proposta") }
                    else { Text("Ver detalhes") }
                }
                .buttonStyle(.soft)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
        .disabled(blocked)
        .sheet(isPresented: $reviewing, onDismiss: { editing = false; instructions = ""; error = nil }) { review }
    }

    private var heading: some View {
        Label(proposal.title(in: store), systemImage: proposal.icon)
            .font(.headline).fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder private var status: some View {
        if proposal.state == "applied" {
            Pill(text: proposal.auto ? String(localized: "Aplicado automaticamente") : String(localized: "Aplicado"), color: Theme.good)
        } else if proposal.state == "dismissed" {
            Pill(text: String(localized: "Descartado"))
        } else if proposal.state == "undone" {
            Pill(text: String(localized: "Desfeito"))
        } else if replaced {
            Text("Trocada por uma proposta mais nova.").font(.caption).foregroundStyle(Theme.text3)
        } else if sent {
            Pill(text: String(localized: "Enviado aos admins"))
        } else if let failure = proposal.error, error == nil {
            Text(failure).font(.callout).foregroundStyle(Theme.danger).textSelection(.enabled)
        }
    }

    private var review: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    heading
                    ProposalDetails(proposal: proposal)
                    status
                    if let error { Text(error).foregroundStyle(Theme.danger).textSelection(.enabled) }
                    if busy { ProgressView() }
                    if open { actions }
                    else if undoable {
                        Button("Desfazer", systemImage: "arrow.uturn.backward") { submit(.undo(index)) }.buttonStyle(.soft)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(20).disabled(blocked)
            }
            .background(Theme.bg)
            .navigationTitle("Proposta")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Fechar") { reviewing = false }.disabled(busy) }
            }
            .confirmationDialog(proposal.title(in: store), isPresented: $confirming, titleVisibility: .visible) {
                Button("Confirmar", role: .destructive) { submit(.apply(index)) }
                Button("Cancelar", role: .cancel) {}
            }
        }
        .interactiveDismissDisabled(busy)
    }

    @ViewBuilder private var actions: some View {
        if !unmet.isEmpty {
            Label("Crie antes: \(unmet.joined(separator: ", "))", systemImage: "person.badge.plus")
                .font(.callout).foregroundStyle(Theme.text2)
        }
        if store.isAdmin && proposal.kind == .agent, case .string(let current)? = proposal.changes["instructions"] {
            if editing {
                Text("Instruções novas").font(.subheadline.bold())
                TextEditor(text: $instructions)
                    .scrollContentBackground(.hidden).frame(minHeight: 180)
                    .padding(10).background(Theme.sunk, in: RoundedRectangle(cornerRadius: 14))
                    .accessibilityLabel("Editar instruções")
            } else {
                Button("Editar instruções", systemImage: "pencil") { instructions = current; editing = true }
                    .font(.callout.weight(.semibold))
            }
        }
        Button {
            if destructive && !forward { confirming = true }
            else { submit(.apply(index, instructions: editing ? instructions : nil)) }
        } label: {
            if forward { Text("Pedir a um admin") }
            else { Text("Aplicar") }
        }
        .buttonStyle(.big).disabled(!validEdit || !unmet.isEmpty)
        Button("Descartar") { submit(.dismiss(index)) }.buttonStyle(.quiet)
    }

    private func submit(_ action: ProposalAction) {
        guard !blocked, proposal.kind != .unknown else { return }
        switch action {
        case .undo: guard undoable else { return }
        case .dismiss: guard open else { return }
        case .apply: guard open, validEdit, unmet.isEmpty else { return }
        default: return
        }
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                let source = run.map(ReviewedCards.reply) ?? .inbox(index, proposal)
                try await store.changeProposal(messageId, action, reviewed: source)
                reviewing = false
            } catch { self.error = error.localizedDescription }
        }
    }
}
