import XCTest

/// More flows, still read-only on the paired test server: nothing saved, sent or deleted.
@MainActor
final class MoreTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() async throws {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    private func launch(tab: Int, language: String? = nil) {
        app.launchEnvironment["TUCANO_TAB"] = "\(tab)"
        if let language { app.launchArguments += ["-AppleLanguages", "(\(language))", "-AppleLocale", language == "en" ? "en_US" : "pt_BR"] }
        app.launch()
    }

    private func shown(_ query: XCUIElementQuery, timeout: TimeInterval = 8) -> XCUIElement {
        let deadline = Date().addingTimeInterval(timeout)
        repeat {
            if let e = query.allElementsBoundByIndex.first(where: { $0.exists && $0.isHittable }) { return e }
            usleep(250_000)
        } while Date() < deadline
        return query.firstMatch
    }

    /// Searching hides the tab bar for the keyboard; Cancelar brings it back.
    func testSearchHasCancel() {
        launch(tab: 1)
        let search = shown(app.textFields.matching(NSPredicate(format: "placeholderValue == 'Buscar conversas'")), timeout: 20)
        XCTAssertTrue(search.exists)
        search.tap()
        search.typeText("tuc")
        let cancel = shown(app.buttons.matching(identifier: "Cancelar"), timeout: 4)
        XCTAssertTrue(cancel.isHittable, "no Cancelar while searching")
        cancel.tap()
        XCTAssertTrue(shown(app.buttons.matching(identifier: "Hoje"), timeout: 4).isHittable, "the tab bar didn't come back")
        XCTAssertEqual(search.value as? String, "Buscar conversas") // emptied (the placeholder shows)
    }

    /// An edited agent isn't lost to a swipe or Cancelar: it asks first.
    func testAgentEditorAsksBeforeDiscarding() {
        launch(tab: 2)
        let vera = shown(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Vera, Vera,'")), timeout: 20)
        vera.tap()
        let pencil = shown(app.buttons.matching(identifier: "Editar Vera"), timeout: 8)
        XCTAssertTrue(pencil.isHittable, "no edit button (admin only)")
        pencil.tap()
        let cancel = shown(app.buttons.matching(identifier: "Cancelar"), timeout: 8)
        XCTAssertTrue(cancel.exists)
        // Something changed: the name gets a letter.
        let name = shown(app.textFields.matching(NSPredicate(format: "value == 'Vera'")), timeout: 5)
        XCTAssertTrue(name.exists, "no name field")
        name.tap()
        name.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
        name.typeText("x")
        // A swipe down doesn't close it.
        let top = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.12))
        top.press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.9)), withVelocity: .fast, thenHoldForDuration: 0)
        sleep(1)
        XCTAssertTrue(cancel.exists, "a swipe closed the editor with changes")
        cancel.tap()
        let discard = shown(app.buttons.matching(identifier: "Descartar"), timeout: 4)
        XCTAssertTrue(discard.exists, "Cancelar didn't ask")
        discard.tap()
        XCTAssertFalse(cancel.waitForExistence(timeout: 2) && cancel.isHittable, "the editor stayed open")
        XCTAssertTrue(shown(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Conversar'"))).exists)
    }

    /// A link that isn't a pairing one says so, with where to find the right one.
    func testWrongLinkSaysSo() {
        launch(tab: 0)
        sleep(3)
        app.open(URL(string: "tucano://artifact/x")!)
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let open = springboard.buttons.matching(NSPredicate(format: "label IN {'Abrir', 'Open'}")).firstMatch
        if open.waitForExistence(timeout: 3) { open.tap() }
        XCTAssertTrue(app.staticTexts["Esse não é um link de conexão do Tucano"].waitForExistence(timeout: 8))
        let ok = shown(app.buttons.matching(NSPredicate(format: "label IN {'OK', 'Ok', 'Fechar'}")), timeout: 3)
        if ok.exists { ok.tap() }
    }

    /// In English, the new texts are English too.
    func testEnglish() {
        launch(tab: 1, language: "en")
        XCTAssertTrue(app.staticTexts["Chats"].waitForExistence(timeout: 20))
        let channel = shown(app.buttons.matching(NSPredicate(format: "label CONTAINS ', # tucano, '")), timeout: 10)
        channel.tap()
        let chip = shown(app.buttons.matching(NSPredicate(format: "label CONTAINS 'repl'")), timeout: 10)
        XCTAssertTrue(chip.exists, "the thread chip isn't in English")
        chip.tap()
        let separator = app.staticTexts.matching(NSPredicate(format: "label MATCHES '^[0-9]+ repl(y|ies)$'")).firstMatch
        XCTAssertTrue(separator.waitForExistence(timeout: 5), "the thread's count isn't in English")
    }
}

@MainActor
final class OverSheetsTests: XCTestCase {
    /// An error shows above a sheet, and goes away with its ×.
    func testProblemBannerOverASheet() {
        let app = XCUIApplication()
        app.launchEnvironment["TUCANO_TAB"] = "1"
        app.launchEnvironment["TUCANO_PROBLEM"] = "Problema de teste"
        app.launch()
        // A sheet up (Nova conversa) before the problem comes.
        let plus = app.buttons.matching(identifier: "Nova conversa").allElementsBoundByIndex.first { $0.isHittable }
        XCTAssertNotNil(plus)
        plus?.tap()
        let item = app.buttons.matching(identifier: "Nova conversa").allElementsBoundByIndex.first { $0.isHittable && $0.label == "Nova conversa" && $0.frame.minY > 100 }
        item?.tap()
        let banner = app.staticTexts["Problema de teste"]
        XCTAssertTrue(banner.waitForExistence(timeout: 10), "the problem didn't show over the sheet")
        app.buttons.matching(identifier: "Fechar").allElementsBoundByIndex.first { $0.isHittable }?.tap()
        XCTAssertFalse(banner.waitForExistence(timeout: 2) && banner.isHittable)
    }

    /// A tapped notification opens its conversation on Conversas, over a sheet and from another tab,
    /// and once: back goes to the list.
    func testNotificationOpensOnConversas() {
        let app = XCUIApplication()
        app.launchEnvironment["TUCANO_TAB"] = "3" // Você
        app.launchEnvironment["TUCANO_NOTIFY"] = "conteudo"
        app.launch()
        let field = app.descendants(matching: .any).matching(identifier: "composer").firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 20), "the notification didn't open the conversation")
        XCTAssertTrue(app.navigationBars.staticTexts["# conteudo"].exists || app.staticTexts["# conteudo"].exists)
        app.navigationBars.buttons.element(boundBy: 0).tap()
        let list = app.textFields.matching(NSPredicate(format: "placeholderValue == 'Buscar conversas'")).allElementsBoundByIndex.first { $0.isHittable }
        XCTAssertNotNil(list, "back didn't land on Conversas' list")
    }
}
