import SwiftUI
import TucanoCore
import UIKit

/// Modular, full-screen "Peça falando" sheet inspired by the voice-first composer.
/// Self-contained over `upstream/main`: callers may optionally inject `onSuggestRecipient`
/// later (e.g., from a voice router) without coupling this view to routing internals.
struct SpeakSheet: View {
    let agents: [Agent]
    var pinnedIds: [String] = []
    var recentAgentIds: [String] = []
    var initialAgentId: String? = nil
    var initialText: String? = nil
    var onSuggestRecipient: ((String, [Agent]) -> (agentId: String?, cleanedText: String?)?)? = nil
    var onSend: @MainActor (Agent, String) async -> Bool
    var onCancel: @MainActor (Agent?, String?) -> Void

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.openURL) private var openURL

    @State private var dictation = Dictation()
    @State private var state: VoiceComposerSnapshot
    @State private var pickerPresented = false
    @State private var sendFeedbackTick = 0
    @State private var pulseActive = false
    @FocusState private var textFocused: Bool

    init(
        agents: [Agent],
        pinnedIds: [String] = [],
        recentAgentIds: [String] = [],
        initialAgentId: String? = nil,
        initialText: String? = nil,
        onSuggestRecipient: ((String, [Agent]) -> (agentId: String?, cleanedText: String?)?)? = nil,
        onSend: @escaping @MainActor (Agent, String) async -> Bool,
        onCancel: @escaping @MainActor (Agent?, String?) -> Void
    ) {
        self.agents = agents
        self.pinnedIds = pinnedIds
        self.recentAgentIds = recentAgentIds
        self.initialAgentId = initialAgentId
        self.initialText = initialText
        self.onSuggestRecipient = onSuggestRecipient
        self.onSend = onSend
        self.onCancel = onCancel
        let seeded = VoiceComposerMachine.initial(
            agents: agents,
            pinnedIds: pinnedIds,
            recentAgentIds: recentAgentIds,
            selectedAgentId: initialAgentId
        )
        var initialState = VoiceComposerMachine.reduce(
            seeded,
            .startListening(initialAgentId: initialAgentId, initialText: initialText),
            agents: agents,
            pinnedIds: pinnedIds,
            recentAgentIds: recentAgentIds
        )
        if let initialText, !initialText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            initialState = VoiceComposerMachine.reduce(
                initialState,
                .editText(text: initialText),
                agents: agents,
                pinnedIds: pinnedIds,
                recentAgentIds: recentAgentIds
            )
        }
        _state = State(initialValue: initialState)
    }

    private var selectedAgent: Agent? {
        guard let id = state.selectedAgentId else { return nil }
        return agents.first { $0.id == id && !$0.archived }
    }

    private var palette: VoiceComposerPalette {
        VoiceComposerPalette.resolve(
            colorName: selectedAgent?.color ?? "graphite",
            customColor: selectedAgent?.customColor,
            isDark: colorScheme == .dark,
            oled: Theme.appearance.oled
        )
    }

    private var surfaceColor: Color { Self.color(from: palette.surfaceHex) }
    private var accentColor: Color { Self.color(from: palette.accentHex) }
    private var buttonFillColor: Color { Self.color(from: palette.buttonFillHex) }
    private var onAccentColor: Color { Self.color(from: palette.onAccentHex) }

    private var isActivelyListening: Bool {
        dictation.listening && dictation.problem == nil
    }

    private var statusText: String {
        if state.phase == .sending { return String(localized: "Enviando…") }
        if isActivelyListening { return String(localized: "Ouvindo…") }
        if state.phase == .cancelled && state.draftSaved { return String(localized: "Rascunho guardado") }
        return String(localized: "Toque para editar")
    }

    private var sendTitle: String {
        if state.phase == .sending { return String(localized: "Enviando…") }
        if let name = selectedAgent?.name, !name.isEmpty {
            return String(localized: "Enviar para \(name)")
        }
        return String(localized: "Enviar")
    }

    private var textBinding: Binding<String> {
        Binding(
            get: { state.text },
            set: { newValue in
                if dictation.listening { dictation.stop() }
                dispatch(.editText(text: newValue))
            }
        )
    }

    var body: some View {
        ZStack {
            surfaceColor.ignoresSafeArea()

            VStack(spacing: 20) {
                header
                Spacer(minLength: 8)
                mascotStage
                transcriptArea
                recipientChip
                if let problem = dictation.problem {
                    dictationProblemBanner(problem)
                } else if let error = state.errorMessage, !error.isEmpty {
                    Text(error)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(Theme.danger)
                        .multilineTextAlignment(.center)
                        .accessibilityLabel(error)
                }
                Spacer(minLength: 8)
                footer
            }
            .padding(.horizontal, 22)
            .padding(.top, 18)
            .padding(.bottom, 16)
        }
        .sensoryFeedback(.impact(weight: .medium), trigger: sendFeedbackTick)
        .sheet(isPresented: $pickerPresented, onDismiss: {
            if state.phase == .recipientPicker {
                dispatch(.closeRecipientPicker)
            }
        }) {
            recipientPickerSheet
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
        }
        .onAppear {
            if !reduceMotion { pulseActive = true }
            if selectedAgent != nil && (initialText?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true) {
                startDictation()
            }
        }
        .onChange(of: dictation.listening) { wasListening, isListening in
            if wasListening && !isListening && state.phase == .listening {
                dispatch(
                    .updateTranscript(
                        raw: state.rawTranscript,
                        cleanedText: state.text,
                        suggestedAgentId: state.suggestedAgentId,
                        isFinal: true
                    )
                )
            }
        }
        .onChange(of: dictation.problem) { _, newProblem in
            if newProblem != nil && state.phase == .listening {
                dispatch(
                    .updateTranscript(
                        raw: state.rawTranscript,
                        cleanedText: state.text,
                        suggestedAgentId: state.suggestedAgentId,
                        isFinal: true
                    )
                )
            }
        }
        .onDisappear {
            dictation.stop()
        }
    }

    // MARK: - Sections

    private var header: some View {
        HStack {
            Text("Peça falando")
                .font(.display(20, .heavy))
                .foregroundStyle(Theme.text)
                .accessibilityAddTraits(.isHeader)

            Spacer()

            HStack(spacing: 6) {
                Circle()
                    .fill(isActivelyListening ? accentColor : Theme.text3)
                    .frame(width: 8, height: 8)
                Text(statusText)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Theme.text2)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(Theme.panel.opacity(0.85), in: Capsule())
            .accessibilityElement(children: .combine)
        }
    }

    private var mascotStage: some View {
        let level = (reduceMotion || !isActivelyListening) ? 0 : max(state.audioLevel, pulseActive ? 0.32 : 0.12)
        let outerScale = 1 + level * 0.24
        let innerScale = 1 + level * 0.12

        return ZStack {
            Circle()
                .fill(accentColor.opacity(isActivelyListening ? 0.14 : 0.08))
                .frame(width: 196, height: 196)
                .scaleEffect((reduceMotion || !isActivelyListening) ? 1 : outerScale)
                .animation(
                    (reduceMotion || !isActivelyListening) ? nil : .easeInOut(duration: 0.9).repeatForever(autoreverses: true),
                    value: pulseActive
                )

            Circle()
                .fill(accentColor.opacity(isActivelyListening ? 0.22 : 0.12))
                .frame(width: 162, height: 162)
                .scaleEffect((reduceMotion || !isActivelyListening) ? 1 : innerScale)
                .animation(
                    (reduceMotion || !isActivelyListening) ? nil : .easeInOut(duration: 0.65).repeatForever(autoreverses: true),
                    value: pulseActive
                )

            if let agent = selectedAgent, agent.inPlush {
                DrawnAgent(
                    agent: agent,
                    live: !reduceMotion,
                    mood: state.phase == .sending ? "thinking" : "idle",
                    asks: false,
                    follow: !reduceMotion
                )
                .frame(width: 148, height: 148)
                .accessibilityHidden(true)
            } else {
                AgentFace(
                    agent: selectedAgent,
                    size: 132,
                    working: state.phase == .sending
                )
                .accessibilityHidden(true)
            }

            Button(action: toggleDictation) {
                Image(systemName: dictation.listening ? "stop.fill" : "mic.fill")
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(onAccentColor)
                    .frame(width: 48, height: 48)
                    .background(buttonFillColor, in: Circle())
                    .shadow(color: .black.opacity(0.16), radius: 6, y: 3)
            }
            .offset(x: 56, y: 52)
            .disabled(state.phase == .sending || selectedAgent == nil)
            .accessibilityLabel(dictation.listening ? String(localized: "Parar de ouvir") : String(localized: "Voltar a ouvir"))
            .accessibilityHint(String(localized: "Diga o nome e o pedido, como \"Nina, escreve o post de sexta\""))
        }
        .frame(height: 204)
    }

    private var transcriptArea: some View {
        VStack(spacing: 8) {
            TextField(
                String(localized: "Nina, escreve o post de sexta"),
                text: textBinding,
                axis: .vertical
            )
            .font(.display(26, .heavy))
            .foregroundStyle(Theme.text)
            .multilineTextAlignment(.center)
            .lineLimit(2...6)
            .focused($textFocused)
            .disabled(state.phase == .sending)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .accessibilityLabel(String(localized: "Peça falando"))
            .accessibilityHint(String(localized: "Toque para editar"))

            Text(String(localized: "Diga o nome e o pedido, como \"Nina, escreve o post de sexta\""))
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(Theme.text2)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity)
    }

    private var recipientChip: some View {
        Button {
            if dictation.listening { dictation.stop() }
            textFocused = false
            dispatch(.openRecipientPicker)
            pickerPresented = true
        } label: {
            HStack(spacing: 8) {
                AgentFace(agent: selectedAgent, size: 24)
                    .accessibilityHidden(true)
                Text(String(localized: "Mandar para outra pessoa"))
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(Theme.text)
                Image(systemName: "chevron.up.chevron.down")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Theme.text2)
            }
            .padding(.horizontal, 16)
            .frame(minHeight: 48)
            .background(Theme.panel, in: Capsule())
        }
        .buttonStyle(.plain)
        .disabled(state.phase == .sending || state.candidates.isEmpty)
        .accessibilityLabel(String(localized: "Mandar para outra pessoa"))
        .accessibilityHint(String(localized: "Abre a lista de agentes para escolher quem recebe o pedido"))
    }

    private func dictationProblemBanner(_ problem: String) -> some View {
        VStack(spacing: 8) {
            Text(problem)
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(Theme.danger)
                .multilineTextAlignment(.center)
            if dictation.needsSettings, let url = URL(string: UIApplication.openSettingsURLString) {
                Button(String(localized: "Abrir configurações")) {
                    openURL(url)
                }
                .font(.system(size: 14, weight: .bold))
                .foregroundStyle(Theme.text)
                .frame(minHeight: 48)
                .padding(.horizontal, 16)
                .background(Theme.panel, in: Capsule())
            }
        }
    }

    private var footer: some View {
        HStack(spacing: 12) {
            Button(action: handleCancel) {
                Text("Cancelar")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(Theme.text)
                    .frame(maxWidth: .infinity, minHeight: 52)
                    .background(Theme.panel.opacity(0.9), in: Capsule())
            }
            .buttonStyle(.plain)
            .disabled(state.phase == .sending)
            .accessibilityLabel(String(localized: "Cancelar"))
            .accessibilityHint(String(localized: "Fecha a tela e guarda o texto como rascunho se houver conteúdo"))

            Button(action: handleSend) {
                HStack(spacing: 8) {
                    if state.phase == .sending {
                        ProgressView()
                            .tint(onAccentColor)
                    } else {
                        Image(systemName: "arrow.up")
                            .font(.system(size: 16, weight: .bold))
                    }
                    Text(sendTitle)
                        .font(.system(size: 16, weight: .bold))
                        .lineLimit(1)
                        .minimumScaleFactor(0.85)
                }
                .foregroundStyle(onAccentColor)
                .frame(maxWidth: .infinity, minHeight: 52)
                .background(buttonFillColor.opacity(state.canSend || state.phase == .sending ? 1 : 0.45), in: Capsule())
            }
            .buttonStyle(.plain)
            .disabled(!state.canSend)
            .accessibilityLabel(sendTitle)
            .accessibilityHint(String(localized: "Confirma e envia o pedido para \(selectedAgent?.name ?? "")"))
        }
    }

    private var recipientPickerSheet: some View {
        NavigationStack {
            Group {
                if state.candidates.isEmpty {
                    Text("Sem agentes disponíveis")
                        .font(.system(size: 16, weight: .medium))
                        .foregroundStyle(Theme.text2)
                } else {
                    List(state.candidates) { candidate in
                        let agent = agents.first { $0.id == candidate.agentId }
                        Button {
                            dispatch(.selectRecipient(agentId: candidate.agentId))
                            pickerPresented = false
                        } label: {
                            HStack(spacing: 12) {
                                AgentFace(agent: agent, size: 40)
                                    .accessibilityHidden(true)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(candidate.name)
                                        .font(.system(size: 16, weight: .semibold))
                                        .foregroundStyle(Theme.text)
                                    if candidate.pinned {
                                        Text("Fixado")
                                            .font(.system(size: 12, weight: .semibold))
                                            .foregroundStyle(Theme.text2)
                                    } else if candidate.recentRank != nil {
                                        Text("Recente")
                                            .font(.system(size: 12, weight: .semibold))
                                            .foregroundStyle(Theme.text2)
                                    }
                                }
                                Spacer()
                                if candidate.selected {
                                    Image(systemName: "checkmark.circle.fill")
                                        .font(.system(size: 20))
                                        .foregroundStyle(Theme.text)
                                }
                            }
                            .frame(minHeight: 48)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(candidate.selected ? .isSelected : [])
                    }
                    .listStyle(.insetGrouped)
                }
            }
            .navigationTitle("Quem recebe este pedido?")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Fechar") {
                        pickerPresented = false
                        if state.phase == .recipientPicker {
                            dispatch(.closeRecipientPicker)
                        }
                    }
                }
            }
        }
    }

    // MARK: - Actions

    private func dispatch(_ event: VoiceComposerEvent) {
        state = VoiceComposerMachine.reduce(
            state,
            event,
            agents: agents,
            pinnedIds: pinnedIds,
            recentAgentIds: recentAgentIds
        )
    }

    private func toggleDictation() {
        if dictation.listening {
            dictation.stop()
            dispatch(.editText(text: state.text))
            return
        }
        startDictation()
    }

    private func startDictation() {
        textFocused = false
        let existingText = state.text.isEmpty ? nil : state.text
        dispatch(.startListening(initialAgentId: state.manualOverride ? state.selectedAgentId : nil, initialText: existingText))
        dictation.toggle { said in
            let suggestion = onSuggestRecipient?(said, agents)
            dispatch(
                .updateTranscript(
                    raw: said,
                    cleanedText: suggestion?.cleanedText,
                    suggestedAgentId: suggestion?.agentId,
                    isFinal: false
                )
            )
        }
    }

    private func handleCancel() {
        dictation.stop()
        textFocused = false
        let snapshotAgent = selectedAgent
        let draftText = state.trimmedText
        let next = VoiceComposerMachine.reduce(
            state,
            .cancel,
            agents: agents,
            pinnedIds: pinnedIds,
            recentAgentIds: recentAgentIds
        )
        state = next
        onCancel(snapshotAgent, next.draftSaved ? draftText : nil)
    }

    private func handleSend() {
        guard state.canSend, let agent = selectedAgent else { return }
        dictation.stop()
        textFocused = false
        let payload = state.trimmedText
        let messageId = UUID().uuidString
        dispatch(.confirmSend(clientMessageId: messageId))
        sendFeedbackTick += 1
        Task {
            let ok = await onSend(agent, payload)
            if ok {
                dispatch(.sendSucceeded)
            } else {
                dispatch(.sendFailed(message: String(localized: "Não foi possível enviar. Tente de novo.")))
            }
        }
    }

    private static func color(from hex: String) -> Color {
        guard let normalized = VoiceComposerPalette.normalizeHex(hex),
              let value = UInt32(normalized.dropFirst(), radix: 16)
        else {
            return Color(hex: 0x5D6470)
        }
        return Color(hex: value)
    }
}
