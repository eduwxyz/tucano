import SwiftUI
import TucanoCore
import UIKit

/// A new channel: a name and who's in it.
struct NewChannelSheet: View {
    var created: (String) -> Void
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var members = Set<String>()
    @State private var error: String?
    @State private var busy = false
    @State private var made: String? // the channel, once created: a retry only sets who's in it

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(spacing: 4) {
                        Text("#").font(.title3.weight(.bold)).foregroundStyle(Theme.text3)
                        TextField("nome-do-canal", text: $name).font(.title3).textInputAutocapitalization(.never).autocorrectionDisabled()
                    }
                    .disabled(made != nil)
                } footer: { Text("Um lugar pra um assunto, com quem do time trabalha nele.") }
                MemberPicker(selected: $members)
                if let error { Section { Text(error).foregroundStyle(Theme.danger) } }
            }
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle("Novo canal").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() }.disabled(busy) }
                ToolbarItem(placement: .confirmationAction) { SavingButton("Criar", busy: busy, disabled: name.trimmingCharacters(in: .whitespaces).isEmpty) { Task { await create() } } }
            }
            .interactiveDismissDisabled(busy)
        }
        .tint(Theme.accent)
    }

    private func create() async {
        busy = true
        defer { busy = false }
        error = nil
        do {
            if made == nil { made = try await store.createChannel(name.trimmingCharacters(in: .whitespaces)) }
            guard let id = made else { return }
            if !members.isEmpty { try await store.setMembers(id, Array(members)) }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            dismiss()
            created(id)
        } catch {
            self.error = made == nil ? error.localizedDescription : String(localized: "O canal foi criado, mas não consegui pôr quem participa. \(error.localizedDescription)")
        }
    }
}

/// Who's in a channel: the team, each with a toggle.
struct MemberPicker: View {
    @Binding var selected: Set<String>
    @Environment(Store.self) private var store
    var body: some View {
        Section("Quem participa") {
            ForEach(store.team) { a in
                Button {
                    UISelectionFeedbackGenerator().selectionChanged()
                    if selected.contains(a.id) { selected.remove(a.id) } else { selected.insert(a.id) }
                } label: {
                    HStack(spacing: 12) {
                        AgentFace(agent: a, size: 34)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(a.name).font(.body.weight(.medium)).foregroundStyle(Theme.text)
                            Text(a.role).font(.caption).foregroundStyle(Theme.text3).lineLimit(1)
                        }
                        Spacer()
                        Image(systemName: selected.contains(a.id) ? "checkmark.circle.fill" : "circle").font(.title3)
                            .foregroundStyle(selected.contains(a.id) ? Theme.accent : Theme.text3)
                            .contentTransition(.symbolEffect(.replace))
                    }
                }
            }
        }
    }
}

/// A channel's settings: its name, its topic, who's in it; deleting it.
struct ChannelSettings: View {
    let id: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var topic = ""
    @State private var members = Set<String>()
    @State private var error: String?
    @State private var deleting = false
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Nome") {
                    HStack(spacing: 4) {
                        Text("#").foregroundStyle(Theme.text3)
                        TextField("nome", text: $name).textInputAutocapitalization(.never).autocorrectionDisabled()
                    }
                }
                Section("Assunto") { TextField("Do que se fala aqui", text: $topic, axis: .vertical).lineLimit(1...4) }
                MemberPicker(selected: $members)
                if let error { Section { Text(error).foregroundStyle(Theme.danger) } }
                Section {
                    Button("Apagar canal", role: .destructive) { deleting = true }
                } footer: { Text("Apaga as mensagens e as rotinas que postam nele. Não dá pra desfazer.") }
            }
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle("Canal").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() }.disabled(busy) }
                ToolbarItem(placement: .confirmationAction) { SavingButton("Salvar", busy: busy, disabled: name.trimmingCharacters(in: .whitespaces).isEmpty) { Task { await save() } } }
            }
            .confirmationDialog("Apagar #\(name)?", isPresented: $deleting, titleVisibility: .visible) {
                Button("Apagar", role: .destructive) {
                    Task {
                        do { try await store.deleteConversation(id); dismiss() } catch { self.error = error.localizedDescription }
                    }
                }
            }
        }
        .tint(Theme.accent)
        .onAppear {
            guard let c = store.conversation(id) else { return }
            name = c.name; topic = c.topic ?? ""; members = Set(c.members)
        }
    }

    private func save() async {
        guard let c = store.conversation(id) else { return }
        busy = true
        defer { busy = false }
        do {
            let n = name.trimmingCharacters(in: .whitespaces)
            if n != c.name { try await store.renameChannel(id, n) }
            if topic != (c.topic ?? "") { try await store.setTopic(id, topic) }
            if members != Set(c.members) { try await store.setMembers(id, Array(members)) }
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}

/// Talking to someone new: pick from the team.
struct NewConversationSheet: View {
    var opened: (String) -> Void
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var opening: String? // the agent whose DM is opening: one tap, one DM
    @State private var error: String?
    var body: some View {
        NavigationStack {
            List {
                if let error { Section { Text(error).foregroundStyle(Theme.danger) }.listRowBackground(Theme.panel) }
                ForEach(store.team) { a in
                Button {
                    Task { await open(a) }
                } label: {
                    HStack(spacing: 12) {
                        AgentFace(agent: a, size: 40, working: store.isWorking(a.id))
                        VStack(alignment: .leading, spacing: 1) {
                            Text(a.name).font(.headline).foregroundStyle(Theme.text)
                            Text(a.role).font(.caption).foregroundStyle(Theme.text3).lineLimit(1)
                        }
                        if opening == a.id { Spacer(); ProgressView() }
                    }
                }
                .disabled(opening != nil)
                .listRowBackground(Theme.panel)
                }
            }
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle("Conversar com").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } } }
        }
        .tint(Theme.accent)
        .presentationDetents([.medium, .large])
    }

    private func open(_ a: Agent) async {
        opening = a.id
        defer { opening = nil }
        error = nil
        if let c = store.conversations.first(where: { !$0.isChannel && $0.name == a.id }) { dismiss(); opened(c.id); return }
        do {
            guard let c = try await store.request("openDm", ["agentId": .string(a.id)])?.plain else { throw Refusal(String(localized: "Resposta vazia do servidor.")) }
            dismiss()
            opened(c)
        } catch { self.error = String(localized: "Não consegui abrir a conversa com \(a.name). \(error.localizedDescription)") }
    }
}
