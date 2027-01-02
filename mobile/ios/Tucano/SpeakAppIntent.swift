import AppIntents
import Foundation
import TucanoCore

extension Notification.Name {
    /// Posted on the main actor when a Siri / Action Button / Shortcuts intent asks to open
    /// the voice preview with a `VoiceDeepLink` in `userInfo[SpeakIntentBridge.linkUserInfoKey]`.
    static let tucanoVoiceDeepLink = Notification.Name("sh.tucano.voiceDeepLink")
}

/// Thread-safe handoff bridge between `SpeakWithTucanoIntent` and the app UI.
///
/// The intent only delivers a `VoiceDeepLink` to prefill a preview screen — it never sends a
/// message automatically. Keeping this isolated avoids touching SwiftUI screens until wiring.
@MainActor
final class SpeakIntentBridge {
    static let shared = SpeakIntentBridge()
    static let linkUserInfoKey = "link"

    private(set) var pending: VoiceDeepLink?

    private init() {}

    func deliver(_ link: VoiceDeepLink) {
        let sanitized = VoiceDeepLink.sanitize(link)
        pending = sanitized
        NotificationCenter.default.post(
            name: .tucanoVoiceDeepLink,
            object: nil,
            userInfo: [Self.linkUserInfoKey: sanitized]
        )
    }

    func consume() -> VoiceDeepLink? {
        defer { pending = nil }
        return pending
    }
}

/// Opens Tucano straight into the voice preview for Action Button, Siri, and Shortcuts.
///
/// Compatible with iOS 17.0+ and Swift 6.0 strict concurrency (avoids iOS 18-only `OpenURLIntent`).
struct SpeakWithTucanoIntent: AppIntent {
    static let title: LocalizedStringResource = "Falar com o Tucano"
    static let description = IntentDescription("Abre o Tucano pronto para você falar com seus agentes.")
    static let openAppWhenRun: Bool = true

    @Parameter(title: "Agente")
    var agent: String?

    init() {}

    init(agent: String?) {
        self.agent = agent
    }

    func perform() async throws -> some IntentResult {
        let link = VoiceDeepLink.sanitize(
            VoiceDeepLink(agent: agent, source: .actionButton)
        )
        await MainActor.run {
            SpeakIntentBridge.shared.deliver(link)
        }
        return .result()
    }
}

/// Registers the voice launcher phrase with iOS App Shortcuts / Action Button / Siri.
struct TucanoAppShortcuts: AppShortcutsProvider {
    @AppShortcutsBuilder
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: SpeakWithTucanoIntent(),
            phrases: [
                "Falar com \(.applicationName)",
                "Ask \(.applicationName)",
            ],
            shortTitle: "Falar com o Tucano",
            systemImageName: "mic.fill"
        )
    }
}
