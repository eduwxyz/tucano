import Foundation
import Testing
@testable import TucanoCore

@Suite("VoiceShareAttachment")
struct VoiceShareAttachmentTests {
    private struct Fixture: Decodable {
        let version: Int
        let urlCases: [UrlCase]
        let urlByteCases: [UrlByteCase]
        let textCases: [TextCase]
        let fileCases: [FileCase]
        let promptHintCases: [PromptHintCase]

        enum CodingKeys: String, CodingKey {
            case version, urlCases, urlByteCases, textCases, fileCases, promptHintCases
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            version = try c.decodeIfPresent(Int.self, forKey: .version) ?? 1
            urlCases = try c.decodeIfPresent([UrlCase].self, forKey: .urlCases) ?? []
            urlByteCases = try c.decodeIfPresent([UrlByteCase].self, forKey: .urlByteCases) ?? []
            textCases = try c.decodeIfPresent([TextCase].self, forKey: .textCases) ?? []
            fileCases = try c.decodeIfPresent([FileCase].self, forKey: .fileCases) ?? []
            promptHintCases = try c.decodeIfPresent([PromptHintCase].self, forKey: .promptHintCases) ?? []
        }
    }

    private struct UrlCase: Decodable {
        let name: String
        let input: String
        let expectedUrl: String?
        let expectedError: VoiceShareAttachmentError?

        enum CodingKeys: String, CodingKey { case name, input, expectedUrl, expectedError }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
            input = try c.decodeIfPresent(String.self, forKey: .input) ?? ""
            expectedUrl = try c.decodeIfPresent(String.self, forKey: .expectedUrl)
            expectedError = try c.decodeIfPresent(VoiceShareAttachmentError.self, forKey: .expectedError)
        }
    }

    private struct UrlByteCase: Decodable {
        let name: String
        let bytes: [UInt8]
        let expectedError: VoiceShareAttachmentError

        enum CodingKeys: String, CodingKey { case name, bytes, expectedError }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
            bytes = try c.decodeIfPresent([UInt8].self, forKey: .bytes) ?? []
            expectedError = try c.decodeIfPresent(VoiceShareAttachmentError.self, forKey: .expectedError) ?? .forbiddenCharacters
        }
    }

    private struct TextCase: Decodable {
        let name: String
        let input: String
        let expectedText: String?
        let expectedTruncated: Bool?
        let expectedError: VoiceShareAttachmentError?

        enum CodingKeys: String, CodingKey { case name, input, expectedText, expectedTruncated, expectedError }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
            input = try c.decodeIfPresent(String.self, forKey: .input) ?? ""
            expectedText = try c.decodeIfPresent(String.self, forKey: .expectedText)
            expectedTruncated = try c.decodeIfPresent(Bool.self, forKey: .expectedTruncated)
            expectedError = try c.decodeIfPresent(VoiceShareAttachmentError.self, forKey: .expectedError)
        }
    }

    private struct FileCase: Decodable {
        let name: String
        let mimeType: String
        let filename: String?
        let byteSize: Int64
        let expectedKind: VoiceShareKind?
        let expectedMime: String?
        let expectedFilename: String?
        let expectedError: VoiceShareAttachmentError?

        enum CodingKeys: String, CodingKey {
            case name, mimeType, filename, byteSize
            case expectedKind, expectedMime, expectedFilename, expectedError
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
            mimeType = try c.decodeIfPresent(String.self, forKey: .mimeType) ?? ""
            filename = try c.decodeIfPresent(String.self, forKey: .filename)
            byteSize = try c.decodeIfPresent(Int64.self, forKey: .byteSize) ?? 0
            expectedKind = try c.decodeIfPresent(VoiceShareKind.self, forKey: .expectedKind)
            expectedMime = try c.decodeIfPresent(String.self, forKey: .expectedMime)
            expectedFilename = try c.decodeIfPresent(String.self, forKey: .expectedFilename)
            expectedError = try c.decodeIfPresent(VoiceShareAttachmentError.self, forKey: .expectedError)
        }
    }

    private struct PromptHintCase: Decodable {
        let name: String
        let attachment: VoiceShareAttachment
        let locale: String
        let expected: String

        enum CodingKeys: String, CodingKey { case name, attachment, locale, expected }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
            attachment = try c.decode(VoiceShareAttachment.self, forKey: .attachment)
            locale = try c.decodeIfPresent(String.self, forKey: .locale) ?? "pt-BR"
            expected = try c.decodeIfPresent(String.self, forKey: .expected) ?? ""
        }
    }

    private func loadFixture() throws -> Fixture {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let data = try Data(contentsOf: mobile.appendingPathComponent("fixtures/voice-share-attachment.json"))
        return try JSONDecoder().decode(Fixture.self, from: data)
    }

    @Test("URL string and UTF-8 byte validation fixtures")
    func urlFixtures() throws {
        let fixture = try loadFixture()
        #expect(fixture.urlCases.count >= 15)
        for tc in fixture.urlCases {
            switch VoiceShareValidator.validateUrl(tc.input) {
            case .success(let value):
                #expect(tc.expectedError == nil, "\(tc.name)")
                #expect(value.kind == .url, "\(tc.name)")
                #expect(value.url == tc.expectedUrl, "\(tc.name)")
            case .failure(let err):
                #expect(err == tc.expectedError, "\(tc.name)")
            }
        }
        for tc in fixture.urlByteCases {
            switch VoiceShareValidator.validateUrlBytes(tc.bytes) {
            case .success:
                Issue.record("Expected failure \(tc.expectedError) for \(tc.name)")
            case .failure(let err):
                #expect(err == tc.expectedError, "\(tc.name)")
            }
        }
    }

    @Test("Text validation and scalar truncation")
    func textFixtures() throws {
        let fixture = try loadFixture()
        for tc in fixture.textCases {
            switch VoiceShareValidator.validateText(tc.input) {
            case .success(let value):
                #expect(tc.expectedError == nil, "\(tc.name)")
                #expect(value.text == tc.expectedText, "\(tc.name)")
                #expect(value.truncated == tc.expectedTruncated, "\(tc.name)")
            case .failure(let err):
                #expect(err == tc.expectedError, "\(tc.name)")
            }
        }

        let longInput = String(repeating: "a", count: VoiceShareLimits.default.maxTextScalars + 25)
        if case .success(let truncated) = VoiceShareValidator.validateText(longInput) {
            #expect(truncated.truncated == true)
            #expect(truncated.text?.unicodeScalars.count == VoiceShareLimits.default.maxTextScalars)
        } else {
            Issue.record("Expected truncated success for long text")
        }
    }

    @Test("File allowlist, limits, filename sanitization, and prompt hints")
    func fileAndPromptFixtures() throws {
        let fixture = try loadFixture()
        for tc in fixture.fileCases {
            switch VoiceShareValidator.validateFile(mimeType: tc.mimeType, filename: tc.filename, byteSize: tc.byteSize) {
            case .success(let value):
                #expect(tc.expectedError == nil, "\(tc.name)")
                #expect(value.kind == tc.expectedKind, "\(tc.name)")
                #expect(value.mimeType == tc.expectedMime, "\(tc.name)")
                #expect(value.filename == tc.expectedFilename, "\(tc.name)")
            case .failure(let err):
                #expect(err == tc.expectedError, "\(tc.name)")
            }
        }
        for tc in fixture.promptHintCases {
            #expect(tc.attachment.promptHint(locale: tc.locale) == tc.expected, "\(tc.name)")
        }
    }

    @Test("UTF-8 decoder preserves leading BOM bytes")
    func bomPreservation() {
        let bom = VoiceShareValidator.decodeUTF8PreservingBOM([0xEF, 0xBB, 0xBF, 0x61])
        #expect(bom == "\u{FEFF}a")
        #expect(VoiceShareValidator.decodeUTF8PreservingBOM([0xEF, 0xBB, 0xBF]) == "\u{FEFF}")
        #expect(VoiceShareValidator.decodeUTF8PreservingBOM([0xEF, 0xBB, 0xBF, 0xEF, 0xBB, 0xBF, 0x61]) == "\u{FEFF}\u{FEFF}a")
        #expect(VoiceShareValidator.decodeUTF8PreservingBOM([0xC0, 0xAF]) == nil)
        #expect(VoiceShareValidator.decodeUTF8PreservingBOM([0xED, 0xA0, 0x80]) == nil)
    }
}
