import AVFoundation
import Observation
import Speech
import UIKit

/// Speaking instead of typing, turned into text on the phone itself: the audio never leaves it.
///
/// Speech and the microphone call back on their own queues. Under Swift 6 a closure written inside this
/// main-actor class is main-actor too, and running it on another queue stops the app, so every callback
/// handed to them is built in a `nonisolated` function and hops back to the main actor itself.
@MainActor @Observable
final class Dictation {
    private(set) var listening = false
    /// Why the last try didn't start, for the screen to show; nil when there's nothing to say.
    var problem: String?
    /// The problem is a permission said no to: only the iPhone's Settings change it.
    private(set) var needsSettings = false
    // In the language the app is in: English or Portuguese, as the person set it.
    private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: Bundle.main.preferredLocalizations.first?.hasPrefix("en") == true ? "en-US" : "pt-BR"))
    private var engine: AVAudioEngine?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    /// Bumped on every start and stop: a result that arrives for an older session is dropped, so text
    /// already sent never comes back into the field.
    private var session = 0

    func toggle(_ text: @escaping @MainActor (String) -> Void) {
        if listening { stop(); return }
        problem = nil
        needsSettings = false
        Task {
            guard await Self.speechAllowed() else {
                problem = String(localized: "Pra ditar, libere o Reconhecimento de fala pro Tucano nos Ajustes do iPhone.")
                needsSettings = true
                return
            }
            guard await AVAudioApplication.requestRecordPermission() else {
                problem = String(localized: "Pra ditar, libere o Microfone pro Tucano nos Ajustes do iPhone.")
                needsSettings = true
                return
            }
            start(text)
        }
    }

    private nonisolated static func speechAllowed() async -> Bool {
        await withCheckedContinuation { done in
            SFSpeechRecognizer.requestAuthorization { done.resume(returning: $0 == .authorized) }
        }
    }

    private func start(_ text: @escaping @MainActor (String) -> Void) {
        guard !listening else { return }
        guard let recognizer, recognizer.isAvailable else {
            problem = String(localized: "O ditado não está disponível agora. Tente de novo em instantes.")
            return
        }
        let audio = AVAudioSession.sharedInstance()
        do {
            try audio.setCategory(.record, mode: .measurement, options: .duckOthers)
            try audio.setActive(true, options: .notifyOthersOnDeactivation)
        } catch {
            problem = String(localized: "Não consegui usar o microfone agora. Ele pode estar em uso numa ligação.")
            return
        }
        let engine = AVAudioEngine()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        // No microphone (or one taken by a call) reports a format with no channels; tapping it raises.
        guard format.channelCount > 0, format.sampleRate > 0 else {
            try? audio.setActive(false, options: .notifyOthersOnDeactivation)
            problem = String(localized: "Não consegui usar o microfone agora. Ele pode estar em uso numa ligação.")
            return
        }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        if recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
        input.installTap(onBus: 0, bufferSize: 1024, format: format, block: Self.feed(request))
        engine.prepare()
        do { try engine.start() } catch {
            input.removeTap(onBus: 0)
            try? audio.setActive(false, options: .notifyOthersOnDeactivation)
            problem = String(localized: "Não consegui usar o microfone agora. Ele pode estar em uso numa ligação.")
            return
        }
        session += 1
        self.engine = engine
        self.request = request
        listening = true
        UIApplication.shared.isIdleTimerDisabled = true
        task = recognizer.recognitionTask(with: request, resultHandler: Self.results(for: session, to: self, text))
    }

    /// The audio tap runs on the audio thread: it only hands the buffer on.
    private nonisolated static func feed(_ request: SFSpeechAudioBufferRecognitionRequest) -> AVAudioNodeTapBlock {
        { buffer, _ in request.append(buffer) }
    }

    private nonisolated static func results(for session: Int, to dictation: Dictation, _ text: @escaping @MainActor (String) -> Void) -> (SFSpeechRecognitionResult?, Error?) -> Void {
        { [weak dictation] result, error in
            let said = result?.bestTranscription.formattedString
            let final = result?.isFinal ?? false
            let failed = error != nil
            Task { @MainActor in
                guard let dictation, dictation.session == session, dictation.listening else { return }
                if let said { text(said) }
                if failed || final { dictation.stop() }
            }
        }
    }

    func stop() {
        session += 1
        guard listening || engine != nil else { return }
        engine?.stop()
        engine?.inputNode.removeTap(onBus: 0)
        request?.endAudio()
        task?.cancel()
        engine = nil
        request = nil
        task = nil
        listening = false
        UIApplication.shared.isIdleTimerDisabled = false
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}

/// Read only on explicit request. Stop immediately on leaving the chat or starting dictation.
@MainActor @Observable final class ReplyReader: NSObject, AVSpeechSynthesizerDelegate {
    static let shared = ReplyReader()
    private let synth = AVSpeechSynthesizer()
    private(set) var current: AVSpeechUtterance?
    func read(_ text: String) {
        stop()
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = AVSpeechSynthesisVoice(language: Bundle.main.preferredLocalizations.first?.hasPrefix("en") == true ? "en-US" : "pt-BR")
        current = utterance
        synth.delegate = self
        synth.speak(utterance)
    }
    func stop() {
        current = nil
        synth.stopSpeaking(at: .immediate)
    }
    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        let id = ObjectIdentifier(utterance)
        Task { @MainActor in
            if let current, ObjectIdentifier(current) == id { self.current = nil }
        }
    }
}
