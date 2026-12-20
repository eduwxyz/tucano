import XCTest

/// The app driven by taps, on a Tucano this simulator is already paired with (Debug's TUCANO_PAIR
/// once). Read-only: nothing here sends a message or changes the server. The test server has the
/// channels #tucano and #conteudo and the agents Vera and Lia.
@MainActor
final class NavigationTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() async throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchEnvironment["TUCANO_TAB"] = "1" // Conversas
        app.launch()
        XCTAssertTrue(row("# tucano").waitForExistence(timeout: 20), "the conversations list didn't load")
    }

    // MARK: helpers

    /// The one on screen: the hidden tabs stay alive, with their own bars and fields.
    private func shown(_ query: XCUIElementQuery, timeout: TimeInterval = 8) -> XCUIElement {
        let deadline = Date().addingTimeInterval(timeout)
        repeat {
            if let e = query.allElementsBoundByIndex.first(where: { $0.exists && $0.isHittable }) { return e }
            usleep(250_000)
        } while Date() < deadline
        return query.firstMatch
    }
    private func tab(_ name: String) -> XCUIElement { shown(app.buttons.matching(identifier: name)) }
    private func button(_ label: String) -> XCUIElement { shown(app.buttons.matching(identifier: label)) }
    private var field: XCUIElement { shown(app.descendants(matching: .any).matching(identifier: "composer")) }

    /// A conversation in the list, by its title ("<faces>, <title>, <when>, <last line>").
    private func row(_ title: String) -> XCUIElement {
        shown(app.buttons.matching(NSPredicate(format: "label CONTAINS %@ AND label CONTAINS ' de '", ", \(title), ")), timeout: 3)
    }

    private func clear(_ e: XCUIElement) {
        let n = (e.value as? String).map { $0 == e.placeholderValue ? 0 : $0.count } ?? 0
        guard n > 0 else { return }
        e.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.5)).tap() // the cursor at the end
        e.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: n))
    }

    private var back: XCUIElement { app.navigationBars.buttons.element(boundBy: 0) }

    private func goBack() {
        XCTAssertTrue(back.waitForExistence(timeout: 5))
        back.tap()
    }

    /// The conversation shows messages (it didn't open blank).
    private func assertMessagesShown(_ file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(field.waitForExistence(timeout: 10), "no composer", file: file, line: line)
        // A conversation with history has many texts on screen; a blank one has only the header's.
        let deadline = Date().addingTimeInterval(8)
        var count = 0
        while Date() < deadline {
            count = app.scrollViews.firstMatch.staticTexts.count
            if count >= 3 { break }
            usleep(300_000)
        }
        XCTAssertGreaterThanOrEqual(count, 3, "the conversation opened blank", file: file, line: line)
    }

    /// Still answering touches: another tab opens.
    private func assertResponsive(_ file: StaticString = #filePath, line: UInt = #line) {
        tab("Hoje").tap()
        let ask = shown(app.textFields.matching(NSPredicate(format: "placeholderValue BEGINSWITH 'Peça'")))
        XCTAssertTrue(ask.isHittable, "the app stopped answering", file: file, line: line)
        tab("Conversas").tap()
    }

    // MARK: the bug people hit: back from a conversation, then another, froze or opened blank

    func testChannelsOpenAndGoBackRepeatedly() {
        for title in ["# tucano", "# conteudo", "# tucano", "Lia", "# tucano", "Vera", "# conteudo"] {
            row(title).tap()
            assertMessagesShown()
            goBack()
            XCTAssertTrue(row("# tucano").waitForExistence(timeout: 5), "didn't come back to the list from \(title)")
        }
        assertResponsive()
    }

    func testSwipeBackFromAConversation() {
        row("# tucano").tap()
        assertMessagesShown()
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.45))
        start.press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.45)), withVelocity: .slow, thenHoldForDuration: 0.1)
        XCTAssertTrue(row("# tucano").waitForExistence(timeout: 5), "the swipe didn't go back")
        row("# conteudo").tap()
        assertMessagesShown()
        goBack()
        assertResponsive()
    }

    // MARK: threads: a page of their own, with back

    func testThreadOpensWithBackAndRightCount() {
        row("# tucano").tap()
        assertMessagesShown()
        let chip = app.buttons.matching(NSPredicate(format: "label CONTAINS 'resposta'")).firstMatch
        XCTAssertTrue(chip.waitForExistence(timeout: 10), "no thread in #tucano")
        chip.tap()
        XCTAssertTrue(app.navigationBars["Thread"].waitForExistence(timeout: 5))
        let separator = app.staticTexts.matching(NSPredicate(format: "label MATCHES '^[0-9]+ respostas?$'")).firstMatch
        XCTAssertTrue(separator.waitForExistence(timeout: 5))
        if separator.label.hasPrefix("1 ") { XCTAssertEqual(separator.label, "1 resposta") }
        goBack()
        XCTAssertFalse(app.navigationBars["Thread"].exists)
        goBack()
        assertResponsive()
    }

    // MARK: tabs reachable deep in a stack; the same screen isn't stacked twice

    func testTabBarOnPushedScreensAndBackToTop() {
        tab("Time").tap()
        let vera = shown(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Vera, Vera,'")))
        XCTAssertTrue(vera.waitForExistence(timeout: 10))
        vera.tap()
        let talk = shown(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Conversar'")), timeout: 5)
        XCTAssertTrue(talk.waitForExistence(timeout: 5), "the agent page didn't open")
        // The tab bar is there on the agent's page: tapping Time again goes back to the top.
        XCTAssertTrue(tab("Time").isHittable)
        tab("Time").tap()
        XCTAssertFalse(talk.waitForExistence(timeout: 2), "tapping the tab didn't go back to its top")
    }

    func testAgentAndConversationDontStackUp() {
        tab("Time").tap()
        let vera = shown(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Vera, Vera,'")))
        XCTAssertTrue(vera.waitForExistence(timeout: 10))
        vera.tap()
        // Agent → Conversar → the header (agent) → Conversar → header: still two deep.
        for _ in 0..<2 {
            let talk = shown(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Conversar'")), timeout: 5)
            XCTAssertTrue(talk.waitForExistence(timeout: 5))
            talk.tap()
            assertMessagesShown()
            let header = app.navigationBars.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Vera'")).firstMatch
            if header.exists { header.tap() } else { app.navigationBars.staticTexts["Vera"].firstMatch.tap() }
        }
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Conversar'")).firstMatch.waitForExistence(timeout: 5))
        goBack() // the agent's page → Time, not another copy of the conversation
        XCTAssertTrue(vera.waitForExistence(timeout: 5), "back didn't land on the team")
    }

    // MARK: the composer

    func testDraftKeptWhenLeaving() {
        row("Vera").tap()
        assertMessagesShown()
        field.tap()
        clear(field)
        field.typeText("rascunho do teste")
        goBack()
        row("Vera").tap()
        let again = field
        XCTAssertTrue(again.waitForExistence(timeout: 5))
        XCTAssertEqual(again.value as? String, "rascunho do teste")
        // Cleared, so the next run starts empty.
        again.tap()
        clear(again)
        goBack()
    }

    /// The mic button crashed the app on a phone (a permission callback off the main thread).
    /// Needs the Mac's microphone for the simulator: without it the simulator's audio stops the app
    /// when the microphone opens (AURemoteIO RPC timeout), which a phone doesn't. TUCANO_TEST_MIC=1.
    func testDictationDoesNotCrash() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["TUCANO_TEST_MIC"] != nil, "needs the Mac's microphone")
        addUIInterruptionMonitor(withDescription: "permissions") { alert in
            for title in ["Permitir", "Allow", "OK"] where alert.buttons[title].exists {
                alert.buttons[title].tap()
                return true
            }
            return false
        }
        row("Vera").tap()
        assertMessagesShown()
        let mic = button("Ditar")
        XCTAssertTrue(mic.waitForExistence(timeout: 5))
        mic.tap()
        // The system asks (speech, then microphone): answered by the monitor once the app is touched.
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for _ in 0..<3 {
            let allow = springboard.buttons.matching(NSPredicate(format: "label IN {'Permitir', 'Allow', 'OK'}")).firstMatch
            if allow.waitForExistence(timeout: 4) { allow.tap() }
        }
        sleep(2)
        XCTAssertEqual(app.state, .runningForeground, "the app crashed on the mic")
        // Listening (Parar de ditar), or saying why it can't here; either way, alive and answering.
        let stop = button("Parar de ditar")
        if stop.exists { stop.tap() }
        sleep(1)
        XCTAssertEqual(app.state, .runningForeground)
        goBack()
        assertResponsive()
    }
}
