import Foundation
import Observation

/// A lost RPC answer can be confirmed by a new message in the same thread.
/// A recent "ok" already on screen must never stand in for the one just sent.
public struct Outgoing {
    private let conversation: String
    private let thread: String?
    private let text: String
    private let since: Double
    private let previous: Set<String>

    public init(conversation: String, thread: String?, text: String, existing: some Sequence<Message>) {
        self.conversation = conversation
        self.thread = thread
        self.text = text
        since = Date().timeIntervalSince1970 * 1000 - 60_000
        previous = Set(existing.lazy.filter { $0.conversationId == conversation && $0.text == text }.map(\.id))
    }

    public func matches(_ message: Message) -> Bool {
        message.conversationId == conversation && message.threadId == thread && message.text == text
            && message.at >= since && !previous.contains(message.id)
    }
}

/// Shared by every view of this conversation and thread while the store is open.
/// Only the text goes into preferences. The client persists media separately.
@MainActor @Observable
public final class ChatDraft {
    private let save: (String) -> Void
    public var text: String { didSet { save(text) } }
    @ObservationIgnored public var mediaChanged: (() -> Void)?
    public var images: [(name: String, mime: String, data: Data)] = [] { didSet { mediaChanged?() } }
    public var docs: [(name: String, data: Data)] = [] { didSet { mediaChanged?() } }
    public var loadingPhotos = 0
    public var sending: String?
    public private(set) var posting = false
    public var busy: Bool { posting || loadingPhotos > 0 || sending != nil }
    public var hasContent: Bool { !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !images.isEmpty || !docs.isEmpty }

    public init(text: String, save: @escaping (String) -> Void) {
        self.text = text
        self.save = save
    }

    public func beginSend() -> Bool {
        guard hasContent, !busy else { return false }
        posting = true
        return true
    }

    public func finishSend(accepted: Bool) {
        defer { posting = false }
        guard accepted else { return }
        text = ""
        images = []
        docs = []
    }
}
