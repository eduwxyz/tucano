import Testing
import TucanoCore

@Test func emojiReply() {
    #expect(reaction("👍", message: "  Oi\n@ana ") == "👍 «Oi ＠ana»")
    let long = String(repeating: "🦜", count: 91)
    #expect(reaction("🎉", message: long) == "🎉 «" + String(long.prefix(90)) + "…»")
}
