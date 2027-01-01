import Foundation
import Testing
@testable import TucanoCore

@Suite("Plush")
struct PlushTests {
    @Test("parses avatar finishes strictly and maps legacy fluffy to felt")
    func parseFinish() {
        #expect(AvatarFinish.parse("felt") == .felt)
        #expect(AvatarFinish.parse("fluffy") == .felt)
        #expect(AvatarFinish.parse("glass") == .glass)
        #expect(AvatarFinish.parse(nil) == nil)
        #expect(AvatarFinish.parse("") == nil)
        #expect(AvatarFinish.parse("paper") == nil)
    }

    @Test("decodes Agent.avatarFinish while preserving raw JSON")
    func agentDecode() throws {
        let felt = try JSONDecoder().decode(Agent.self, from: Data(#"{"id":"a1","name":"Lia","avatarFinish":"felt","extra":2}"#.utf8))
        #expect(felt.avatarFinish == .felt)
        #expect(felt.raw["extra"] == .number(2))

        let fluffy = try JSONDecoder().decode(Agent.self, from: Data(#"{"id":"a2","name":"Bia","avatarFinish":"fluffy"}"#.utf8))
        #expect(fluffy.avatarFinish == .felt)
        #expect(fluffy.raw["avatarFinish"] == .string("fluffy"))

        let glass = try JSONDecoder().decode(Agent.self, from: Data(#"{"id":"a3","name":"Cia","avatarFinish":"glass"}"#.utf8))
        #expect(glass.avatarFinish == .glass)

        let invalid = try JSONDecoder().decode(Agent.self, from: Data(#"{"id":"a4","name":"Dia","avatarFinish":"velvet"}"#.utf8))
        #expect(invalid.avatarFinish == nil)
        #expect(invalid.raw["avatarFinish"] == .string("velvet"))
    }

    @Test("contains all 23 plush ids including default tucano-face")
    func metadata() {
        #expect(Plush.ids.count == 23)
        #expect(Plush.has("tucano-face"))
        #expect(Plush.has("rocket"))
        #expect(!Plush.has("unknown"))
        #expect(!Plush.has(nil))
        #expect(Plush.avatarId(Plush.defaultFace) == "tucano-face")
    }
}
