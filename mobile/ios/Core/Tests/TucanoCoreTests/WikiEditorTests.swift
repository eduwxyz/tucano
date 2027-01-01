import Foundation
import Testing

// The parent page outlives the sheet. A notification can dismiss it while a save is waiting.
@Test("the wiki editor checks its visit before updating the page or dismissing the sheet")
func wikiEditorVisit() throws {
    let app = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "../../../Tucano")
    let source = try String(contentsOf: app.appending(path: "WikiReview.swift").standardizedFileURL, encoding: .utf8)
    let start = try #require(source.range(of: "struct WikiEditor: View {"))
    let editor = source[start.upperBound...]
    #expect(editor.contains(".onDisappear { visit += 1 }"))
    let send = try #require(editor.range(of: "await store.saveWikiPage("))
    #expect(editor[..<send.lowerBound].contains("let opened = visit"))
    let apply = try #require(editor.range(of: "saved(p)"))
    #expect(editor[send.upperBound..<apply.lowerBound].contains("guard visit == opened else { return }"))
    #expect(editor[apply.upperBound...].contains("dismiss()"))
}
