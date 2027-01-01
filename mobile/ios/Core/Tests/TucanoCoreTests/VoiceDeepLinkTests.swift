import Foundation
import Testing
@testable import TucanoCore

@Suite("Voice deep link (tucano://speak)")
struct VoiceDeepLinkTests {
    private struct FixtureFile: Decodable {
        let parse: [ParseCase]
        let roundtrip: [RoundtripCase]

        private enum CodingKeys: String, CodingKey {
            case parse
            case roundtrip
        }

        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            self.parse = try container.decodeIfPresent([ParseCase].self, forKey: .parse) ?? []
            self.roundtrip = try container.decodeIfPresent([RoundtripCase].self, forKey: .roundtrip) ?? []
        }
    }

    private struct ParseCase: Decodable {
        let name: String
        let input: String
        let expected: VoiceDeepLink?

        private enum CodingKeys: String, CodingKey {
            case name
            case input
            case expected
        }

        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            self.name = try container.decode(String.self, forKey: .name)
            self.input = try container.decode(String.self, forKey: .input)
            self.expected = try container.decodeIfPresent(VoiceDeepLink.self, forKey: .expected)
        }
    }

    private struct RoundtripCase: Decodable {
        let name: String
        let link: VoiceDeepLink
        let expectedUrl: String
        let expectedParsed: VoiceDeepLink

        private enum CodingKeys: String, CodingKey {
            case name
            case link
            case expectedUrl
            case expectedParsed
        }

        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            self.name = try container.decode(String.self, forKey: .name)
            self.link = try container.decode(VoiceDeepLink.self, forKey: .link)
            self.expectedUrl = try container.decode(String.self, forKey: .expectedUrl)
            self.expectedParsed = try container.decode(VoiceDeepLink.self, forKey: .expectedParsed)
        }
    }

    private func loadFixture() throws -> FixtureFile {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let data = try Data(contentsOf: mobile.appendingPathComponent("fixtures/voice-deeplink.json"))
        return try JSONDecoder().decode(FixtureFile.self, from: data)
    }

    @Test("All shared fixture parse cases match expected output")
    func fixtureParseCases() throws {
        let fixture = try loadFixture()
        #expect(fixture.parse.count >= 28)
        for item in fixture.parse {
            let actual = VoiceDeepLink.parse(item.input)
            #expect(actual == item.expected, "Case \(item.name) failed for input: \(item.input)")
        }
    }

    @Test("All shared fixture roundtrip cases match canonical URL and re-parse identically")
    func fixtureRoundtripCases() throws {
        let fixture = try loadFixture()
        #expect(!fixture.roundtrip.isEmpty)
        for item in fixture.roundtrip {
            let built = VoiceDeepLink.build(item.link)
            #expect(built == item.expectedUrl, "Build mismatch in \(item.name)")
            #expect(VoiceDeepLink.parse(built) == item.expectedParsed, "Roundtrip mismatch in \(item.name)")
            #expect(item.link.urlString == item.expectedUrl)
            if let url = item.link.url {
                #expect(VoiceDeepLink.parse(url) == item.expectedParsed)
            } else {
                Issue.record("Expected valid URL for \(item.name)")
            }
        }
    }

    @Test("Text exceeding 2000 Unicode scalars is truncated cleanly without breaking surrogate/scalar boundaries")
    func truncatesLongText() throws {
        let raw = String(repeating: "é", count: 1999) + "🚀🔥"
        let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        let encoded = try #require(raw.addingPercentEncoding(withAllowedCharacters: allowed))
        let url = "tucano://speak?text=\(encoded)"
        let parsed = try #require(VoiceDeepLink.parse(url))
        let text = try #require(parsed.text)
        #expect(text.unicodeScalars.count == VoiceDeepLink.maxTextLength)
        #expect(text.hasSuffix("🚀"))
    }

    @Test("URL overload matches string parser")
    func parseURLOverload() throws {
        let url = try #require(URL(string: "tucano://speak?agent=nina&source=widget"))
        #expect(VoiceDeepLink.parse(url) == VoiceDeepLink(agent: "nina", text: nil, source: .widget))
    }

    @Test("Partial JSON decoding falls back to safe defaults")
    func partialCodableDecode() throws {
        let empty = try JSONDecoder().decode(VoiceDeepLink.self, from: Data("{}".utf8))
        #expect(empty == VoiceDeepLink(agent: nil, text: nil, source: .unknown))

        let unknownSource = try JSONDecoder().decode(
            VoiceDeepLink.self,
            from: Data(#"{"agent":"nina","source":"future_launcher","autoSend":true}"#.utf8)
        )
        #expect(unknownSource == VoiceDeepLink(agent: "nina", text: nil, source: .unknown))
    }
}
