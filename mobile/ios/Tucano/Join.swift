import SwiftUI
import TucanoCore
import UIKit

/// "Eduardo te chamou pro time": the first of the invitee's three steps (then O combinado and the
/// team, in OnboardingFlow). A name and what they do, and in: the server makes this person and a
/// key of theirs, kept on this phone like any other. What they do is saved as their "about" once
/// the Tucano is open (OnboardingMemo).
struct InviteSheet: View {
    let pairing: Pairing
    var joined: (Server) -> Void
    @Environment(Servers.self) private var servers
    @Environment(\.dismiss) private var dismiss
    @State private var owner: String?
    @State private var name = ""
    @State private var role: String? // one of the chips
    @State private var other = "" // or their own words
    @State private var busy = false
    @State private var problem: String?
    @FocusState private var focus: Field?
    private enum Field { case name, other }

    private static let roles = [String(localized: "Atendimento"), String(localized: "Vendas"), String(localized: "Marketing"), String(localized: "Financeiro")]

    var body: some View {
        VStack(spacing: 0) {
            OnboardingBar(back: { dismiss() }, step: 1, of: 3)
                .padding(.horizontal, 24).padding(.top, 8)
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    invitation.padding(.top, 22)

                    Text("Como te chamam?").font(.display(30, .black)).foregroundStyle(Theme.text)
                        .padding(.top, 34)
                    Text("É assim que o time e os agentes vão falar com você.")
                        .font(.system(size: 15)).foregroundStyle(Theme.text2).fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 8)
                    BigField(placeholder: String(localized: "Seu nome"), text: $name, focused: focus == .name)
                        .focused($focus, equals: .name)
                        .textContentType(.name).autocorrectionDisabled().submitLabel(.join)
                        .onSubmit(join)
                        .padding(.top, 18)

                    (Text("O que você faz no time?") + Text(verbatim: " ") + Text("(opcional)").fontWeight(.regular))
                        .font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.text2)
                        .padding(.top, 22)
                    OnboardingWrap(spacing: 8) {
                        ForEach(Self.roles, id: \.self) { r in
                            Chip(title: r, selected: role == r) {
                                role = role == r ? nil : r
                                if role != nil { other = ""; focus = nil }
                            }
                        }
                        TextField("Outro…", text: $other)
                            .font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.text)
                            .focused($focus, equals: .other)
                            .submitLabel(.done)
                            .padding(.horizontal, 16).frame(width: other.isEmpty ? 96 : 180, height: 40)
                            .background(other.isEmpty ? Theme.chip : Theme.panel, in: Capsule())
                            .overlay(Capsule().strokeBorder(focus == .other || !other.isEmpty ? Theme.ink : .clear, lineWidth: 2))
                            .onChange(of: other) { if !other.isEmpty { role = nil } }
                            .animation(.spring(duration: 0.25), value: other.isEmpty)
                    }
                    .padding(.top, 10)

                    if let problem {
                        Label(problem, systemImage: "exclamationmark.circle.fill")
                            .font(.system(size: 15, weight: .medium)).foregroundStyle(Theme.danger)
                            .fixedSize(horizontal: false, vertical: true)
                            .padding(.top, 18)
                    }
                }
                .padding(.horizontal, 24).padding(.bottom, 24)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 12) {
                Button(action: join) {
                    if busy { ProgressView().tint(.white) } else { Text("Entrar no time") }
                }
                .buttonStyle(.big)
                .disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty)
                .opacity(name.trimmingCharacters(in: .whitespaces).isEmpty ? 0.5 : 1)
                Text("Seu acesso é só seu. Dá pra sair e apagar seus dados quando quiser.")
                    .font(.system(size: 13)).foregroundStyle(Theme.text3).multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, 24).padding(.top, 10).padding(.bottom, 8)
            .background(Theme.bg)
        }
        .background(Theme.bg.ignoresSafeArea())
        .tint(Theme.actionText)
        .task {
            guard let invite = pairing.invite, let info = await Pairing.inviteInfo(origin: pairing.origin, invite: invite) else { owner = owner ?? ""; return }
            owner = info.owner
            if name.isEmpty, let n = info.name { name = n }
        }
    }

    /// Who invited, to where: the dark card.
    private var invitation: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 10) {
                if let owner, !owner.isEmpty {
                    PersonFace(person: Person(id: owner, name: owner), size: 34)
                    Text("\(owner) te chamou pro time").font(.system(size: 15)).foregroundStyle(Theme.onInk.opacity(0.78))
                } else {
                    Image("Toucan").resizable().scaledToFill().frame(width: 34, height: 34).clipShape(Circle()).accessibilityHidden(true)
                    Text(owner == nil ? String(localized: "Convite pro time") : String(localized: "Você foi convidado pro time"))
                        .font(.system(size: 15)).foregroundStyle(Theme.onInk.opacity(0.78))
                        .redacted(reason: owner == nil ? .placeholder : [])
                }
            }
            // The invite tells only who owns it: "Tucano de Eduardo", and where it runs, smaller.
            VStack(alignment: .leading, spacing: 4) {
                Text(owner.map { $0.isEmpty ? String(localized: "Um Tucano") : String(localized: "Tucano de \($0)") } ?? pairing.name)
                    .font(.display(30, .black)).foregroundStyle(Theme.onInk)
                    .lineLimit(2).minimumScaleFactor(0.55)
                if owner != nil { Text(pairing.name).font(.system(size: 14)).foregroundStyle(Theme.onInk.opacity(0.6)).lineLimit(1) }
            }
        }
        .padding(22)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.ink, in: RoundedRectangle(cornerRadius: 30, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private var about: String { (role ?? other).trimmingCharacters(in: .whitespacesAndNewlines) }

    private func join() {
        guard let invite = pairing.invite, !busy, !name.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        busy = true
        problem = nil
        focus = nil
        Task {
            do {
                let key = try await Pairing.join(origin: pairing.origin, invite: invite, name: name.trimmingCharacters(in: .whitespaces))
                let s = servers.keep(origin: pairing.origin, key: key)
                OnboardingMemo.joined(s, about: about)
                dismiss()
                joined(s)
            } catch {
                problem = (error as? Pairing.RedeemError).map {
                    $0 == .refused ? String(localized: "Esse convite já foi usado ou passou do prazo. Peça um novo a quem te convidou.") : $0.words
                } ?? error.localizedDescription
            }
            busy = false
        }
    }
}

/// The owner's first time on a server: their name, so the team and the agents know who they are.
struct NameSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var about = ""
    @State private var problem: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Seu nome", text: $name).textContentType(.name)
                    TextField("O que você faz (opcional)", text: $about, axis: .vertical)
                } footer: {
                    Text("É como as pessoas e os agentes vão te chamar. \"O que você faz\" ajuda os agentes a saber quando perguntar pra você.")
                }
                if let problem { Section { Text(problem).foregroundStyle(Theme.danger) } }
            }
            .navigationTitle("Como te chamam?").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Agora não") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Salvar") {
                        Task {
                            do { try await store.setMyName(name.trimmingCharacters(in: .whitespaces), about: about); dismiss() } catch { problem = error.localizedDescription }
                        }
                    }
                    .fontWeight(.semibold).disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
        .tint(Theme.accent)
        .presentationDetents([.medium])
        .onAppear { if name.isEmpty { name = store.me?.name ?? "" } }
    }
}
