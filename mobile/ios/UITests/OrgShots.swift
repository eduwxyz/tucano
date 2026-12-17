import XCTest

/// Opens the organogram on a demo Tucano and keeps a picture of each state (TUCANO_PAIR: a one-time
/// link; TUCANO_OUT: a folder on the Mac for the pictures). Not part of the suite: run by name.
@MainActor
final class OrgShots: XCTestCase {
    private var app: XCUIApplication!
    private let env = ProcessInfo.processInfo.environment
    private var out: String { env["TUCANO_OUT"] ?? "/tmp" }

    private func shot(_ name: String) {
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(out)/\(name).png"))
        try? app.debugDescription.write(toFile: "\(out)/\(name).txt", atomically: true, encoding: .utf8)
    }

    /// The one on screen: hidden tabs keep their own buttons alive.
    private func hit(_ label: String, timeout: TimeInterval = 8) -> XCUIElement {
        let q = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", label))
        let deadline = Date().addingTimeInterval(timeout)
        repeat {
            if let e = q.allElementsBoundByIndex.first(where: { $0.exists && $0.isHittable }) { return e }
            usleep(200_000)
        } while Date() < deadline
        return q.firstMatch
    }

    func testOrganogram() {
        continueAfterFailure = true
        app = XCUIApplication()
        if let link = env["TUCANO_PAIR"], !link.isEmpty { app.launchEnvironment["TUCANO_PAIR"] = link }
        app.launchArguments += ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR"]
        app.launch()
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        // Through the introduction, whatever it asks.
        for i in 0..<16 {
            sleep(2)
            if app.buttons["Hoje"].exists { break }
            if springboard.buttons["Allow"].exists { springboard.buttons["Allow"].tap(); continue }
            if springboard.buttons["Permitir"].exists { springboard.buttons["Permitir"].tap(); continue }
            for label in ["Conectar", "Combinado, continuar", "Combinado", "Continuar", "Meu trabalho", "Agora não", "Pular", "Concluir", "Começar"] where app.buttons[label].exists && app.buttons[label].isHittable {
                app.buttons[label].tap(); break
            }
            if i == 15 { shot("stuck") }
        }
        XCTAssertTrue(app.buttons["Hoje"].waitForExistence(timeout: 10), "never got to Today")
        hit("Time").tap()
        sleep(2); shot("1-time")
        hit("Organograma").tap()
        sleep(2); shot("2-organograma")

        // A sector, from its name on the board.
        if let name = app.buttons.matching(identifier: "setor").allElementsBoundByIndex.first(where: { $0.isHittable }) {
            name.tap()
            sleep(2); shot("2b-setor")
            app.swipeDown(velocity: .fast)
            sleep(1)
        }

        // An agent's details.
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Theo'")).allElementsBoundByIndex.first(where: { $0.isHittable })?.tap()
        sleep(2); shot("3-agente")
        app.swipeDown(velocity: .fast)
        sleep(1)

        // Asked from the board itself: the work goes down, and shows. (While a line is lit the app is
        // never idle, so what comes next waits for the work to end.)
        let field = app.descendants(matching: .any).matching(NSPredicate(format: "placeholderValue CONTAINS 'Pedir algo'")).firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5), "no field to ask")
        field.tap()
        field.typeText("delegue a theo em #dados: demore 14 s")
        hit("Enviar na conversa").tap()
        sleep(4); shot("4-em-andamento")
        sleep(14)

        // What came back, where it was asked; and the request itself, where it was done.
        app.navigationBars.buttons.firstMatch.tap()
        sleep(1)
        hit("Conversas").tap()
        sleep(1)
        hit("Lia").tap()
        sleep(3); shot("5-de-volta")
        hit("Pediu a").tap()
        sleep(3); shot("6-pedido")
    }
}
