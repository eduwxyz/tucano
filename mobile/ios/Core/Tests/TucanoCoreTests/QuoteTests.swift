import Testing
import TucanoCore

@Test func editableQuote() {
    #expect(quoteReply("  @ana\r\nOi! ", draft: "@beto ok") == "> @ ana Oi!\n\n@beto ok")
    #expect(quoteReply(" \n ", draft: "reply") == "reply")
    #expect(quoteReply("a@b.io", draft: "") == "> a@b.io\n\n")
    let long = String(repeating: "🎨", count: 281)
    #expect(quoteReply(long, draft: "") == "> " + String(long.prefix(280)) + "…\n\n")
}
