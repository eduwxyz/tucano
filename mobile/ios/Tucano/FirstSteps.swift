import SwiftUI
import TucanoCore
import UIKit
import UserNotifications

/// An owner's first days: what's left to set the Tucano up, on Today until done or hidden.
/// Members see only the notification step.
struct FirstSteps: View {
    @Environment(Store.self) private var store
    var body: some View {
        if store.phase != .connecting {
            FirstStepsCard(hiddenKey: "first-steps-hidden-\(store.server.id.uuidString)")
        }
    }
}

private struct FirstStepsCard: View {
    @Environment(Store.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage private var hidden: Bool
    @State private var alerts: UNAuthorizationStatus?
    @State private var inviting = false
    @State private var makingAgent = false

    init(hiddenKey: String) { _hidden = AppStorage(wrappedValue: false, hiddenKey) }

    private enum Step: CaseIterable { case ai, agent, task, invite, tool, alerts }

    var body: some View {
        // An older server has no one else to invite; a Tucano whose AI comes with it has nothing to connect.
        let steps: [Step] = store.isAdmin ? Step.allCases.filter { ($0 != .invite || store.you != nil) && ($0 != .ai || needsAi) } : [.alerts]
        let done = steps.filter(isDone)
        let next = steps.first { !isDone($0) }
        VStack(spacing: 0) { // a container even when empty, so the checks below still run
            if !hidden, alerts != nil, next != nil {
                card(steps: steps, done: done.count, next: next)
                    .transition(.opacity.combined(with: .scale(scale: 0.98)))
            }
        }
        .task { await readAlerts() }
        .onChange(of: scenePhase) { if $1 == .active { Task { await readAlerts() } } }
        .sheet(isPresented: $inviting) { InviteMaker() }
        .sheet(isPresented: $makingAgent) { FirstAgentFlow { makingAgent = false } }
    }

    private func card(steps: [Step], done: Int, next: Step?) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Text("Primeiros passos").font(.display(21, .black)).foregroundStyle(Theme.text)
                Spacer()
                Text("\(done) de \(steps.count)").font(.system(size: 14, weight: .bold)).foregroundStyle(Theme.actionText)
                Button { withAnimation(.spring(duration: 0.35)) { hidden = true } } label: {
                    Image(systemName: "xmark").font(.system(size: 12, weight: .bold)).foregroundStyle(Theme.text3)
                        .frame(width: 28, height: 28).background(Theme.chip, in: Circle())
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .padding(.trailing, -10)
                .accessibilityLabel("Esconder")
            }
            .frame(minHeight: 44)
            GeometryReader { g in
                Capsule().fill(Theme.chip)
                    .overlay(alignment: .leading) { Capsule().fill(Theme.action).frame(width: g.size.width * CGFloat(done) / CGFloat(max(steps.count, 1))) }
            }
            .frame(height: 6)
            .padding(.top, 4)
            .accessibilityHidden(true)
            VStack(spacing: 0) {
                ForEach(steps, id: \.self) { s in row(s, done: isDone(s), next: s == next) }
            }
            .padding(.top, 10)
        }
        .padding(18)
        .background(Theme.panel, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .animation(.spring(duration: 0.4), value: done)
    }

    @ViewBuilder private func row(_ s: Step, done: Bool, next: Bool) -> some View {
        if done {
            HStack(spacing: 12) {
                Image(systemName: "checkmark").font(.system(size: 12, weight: .heavy)).foregroundStyle(.white)
                    .frame(width: 26, height: 26).background(Theme.good, in: Circle())
                Text(title(s)).font(.system(size: 15)).strikethrough().foregroundStyle(Theme.text3)
                Spacer(minLength: 0)
            }
            .frame(minHeight: 46)
            .accessibilityElement(children: .combine)
            .accessibilityValue(Text("Feito"))
        } else {
            Button { go(s) } label: {
                HStack(spacing: 12) {
                    Circle().strokeBorder(next ? Theme.action : Theme.track, lineWidth: 2.5).frame(width: 26, height: 26)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(title(s)).font(.system(size: 15, weight: next ? .bold : .semibold)).foregroundStyle(Theme.text)
                        if next { Text(subtitle(s)).font(.system(size: 13)).foregroundStyle(Theme.text2) }
                    }
                    .multilineTextAlignment(.leading)
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.right").font(.system(size: 14, weight: .bold)).foregroundStyle(next ? Theme.actionText : Theme.text3)
                }
                .padding(.horizontal, next ? 10 : 0).padding(.vertical, next ? 8 : 0)
                .frame(minHeight: next ? 58 : 50)
                .background { if next { RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Theme.accentSoft) } }
                .padding(.horizontal, next ? -10 : 0).padding(.vertical, next ? 2 : 0)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }

    private func title(_ s: Step) -> String {
        switch s {
        case .ai: String(localized: "Conectar a sua IA")
        case .agent: String(localized: "Montar o primeiro agente")
        case .task: String(localized: "Pedir a primeira tarefa")
        case .invite: String(localized: "Chamar alguém do time")
        case .tool: String(localized: "Ligar uma ferramenta: Gmail, Drive, Agenda")
        case .alerts: String(localized: "Saber quando um agente terminar")
        }
    }

    private func subtitle(_ s: Step) -> String {
        switch s {
        case .ai: String(localized: "Claude, ChatGPT, Gemini…: os agentes pensam com a assinatura que você já tem")
        case .agent: String(localized: "Você escolhe o que ele faz, a Tuca monta")
        case .task: String(localized: "Peça algo a um agente, ele começa na hora")
        case .invite: String(localized: "Cada pessoa ganha conversas próprias")
        case .tool: String(localized: "Os agentes passam a usar seus e-mails, arquivos e a agenda")
        case .alerts: String(localized: "Um aviso no iPhone quando a resposta chegar")
        }
    }

    private func isDone(_ s: Step) -> Bool {
        switch s {
        case .ai: aiConnected
        case .agent: !store.team.isEmpty
        case .task: askedSomething
        case .invite: store.people.count > 1
        case .tool: store.connectors.contains { $0.status == "connected" }
        case .alerts: alerts == .authorized || alerts == .provisional || alerts == .ephemeral
        }
    }

    /// The AI is the person's own (not one that comes with the Tucano), on a server that says which harnesses it has.
    private var needsAi: Bool {
        guard store.settings.raw["managedLlm"] != .bool(true), case .object? = store.settings.raw["engines"] else { return false }
        return true
    }

    /// Some harness is signed in, so the agents have an AI to think with.
    private var aiConnected: Bool {
        guard case .object(let o)? = store.settings.raw["engines"] else { return true }
        return o.values.contains { (try? $0.decode(EngineStatus.self))?.loggedIn == true }
    }

    /// Something I wrote in a conversation with the team (the Tuca's, where agents get made, doesn't count).
    private var askedSomething: Bool {
        _ = store.revision
        let tuca = Set(store.conversations.filter { !$0.isChannel && store.agent($0.name)?.kind == "tuca" }.map(\.id))
        return store.messages.values.contains { store.isMine($0.author) && !tuca.contains($0.conversationId) }
    }

    private func go(_ s: Step) {
        switch s {
        case .ai: store.go(.advanced)
        case .agent: makingAgent = true
        case .task:
            Task {
                if let a = store.team.first, let c = await store.dm(with: a) { store.go(.chat(c)) } else { makingAgent = true }
            }
        case .invite: inviting = true
        case .tool: store.go(.connectors)
        case .alerts:
            Task {
                await PushCenter.shared.askOrOpenSettings()
                await readAlerts()
            }
        }
    }

    private func readAlerts() async {
        let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        withAnimation(.spring(duration: 0.4)) { alerts = status }
    }
}
