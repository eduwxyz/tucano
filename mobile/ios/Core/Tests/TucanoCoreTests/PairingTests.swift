import Foundation
import Testing
@testable import TucanoCore

private let token = "Zx9-abc_DEF0123456789xyzQ"

@Suite("Pairing with a Tucano on a server")
struct PairingTests {
    @Test("reads the link tucano-ctl prints, down to the origin")
    func tucanoLink() {
        let p = Pairing.parse("tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&token=\(token)")
        #expect(p == Pairing(origin: URL(string: "https://ana.pro.tucano.sh")!, token: token))
        #expect(p?.name == "ana.pro.tucano.sh")
        let withPath = Pairing.parse("tucano://connect?url=https%3A%2F%2FAna.Pro.Tucano.sh%3A443%2Fsome%2Fpath%3Fx%3D1&token=\(token)")
        #expect(withPath?.origin.absoluteString == "https://ana.pro.tucano.sh")
        #expect(Pairing.parse("tucano://connect?url=http%3A%2F%2F127.0.0.1%3A7400&token=\(token)")?.origin.absoluteString == "http://127.0.0.1:7400")
    }

    @Test("reads the link that signs a browser in, too")
    func browserLink() {
        #expect(Pairing.parse("https://ana.pro.tucano.sh/?token=\(token)")?.origin.absoluteString == "https://ana.pro.tucano.sh")
        #expect(Pairing.parse("  https://ana.pro.tucano.sh?token=\(token)\n")?.token == token)
    }

    @Test("reads a one-time code, from the app's link and the browser's, and never both at once")
    func codeLinks() {
        let code = "Qm8x_one-time-code-01"
        #expect(Pairing.parse("tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&code=\(code)") == Pairing(origin: URL(string: "https://ana.pro.tucano.sh")!, code: code))
        #expect(Pairing.parse("https://ana.pro.tucano.sh/?code=\(code)")?.code == code)
        #expect(Pairing.parse("tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&code=\(code)&token=\(token)") == nil)
        #expect(Pairing.parse("tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&code=short") == nil)
    }

    @Test("a computer at home: its certificate's fingerprint comes with the code, and only of the right shape")
    func pinned() {
        let fp = String(repeating: "A", count: 43)
        let p = Pairing.parse("tucano://connect?url=https%3A%2F%2Fmy-mac.local%3A7412&code=Qm8x_one-time-code-01&fp=\(fp)")
        #expect(p?.pin == fp && p?.origin.absoluteString == "https://my-mac.local:7412")
        #expect(Pairing.parse("tucano://connect?url=https%3A%2F%2F192.168.0.12%3A7412&code=Qm8x_one-time-code-01&fp=short") == nil)
    }

    @Test("refuses what a page or a QR code could send to take the app somewhere else", arguments: [
        "tucano://connect?url=http%3A%2F%2Fana.pro.tucano.sh&token=\(token)", // plain http on the internet
        "tucano://connect?url=file%3A%2F%2F%2Fetc%2Fpasswd&token=\(token)",
        "tucano://connect?url=javascript%3Aalert(1)&token=\(token)",
        "tucano://connect?url=https%3A%2F%2Fuser%3Apw%40ana.pro.tucano.sh&token=\(token)",
        "tucano://artifact/x?url=https%3A%2F%2Fana.pro.tucano.sh&token=\(token)",
        "http://ana.pro.tucano.sh/?token=\(token)",
        "https://ana.pro.tucano.sh/somewhere?token=\(token)",
        "tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&token=short",
        "tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&token=has%20spaces%3Ctags%3E",
        "tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh",
        "not a link",
    ])
    func refuses(_ link: String) {
        #expect(Pairing.parse(link) == nil)
    }
}

@Suite("A pasted link, with whatever came around it")
struct PastedLinkTests {
    let code = "Qm8x_one-time-code-01"
    var expected: Pairing { Pairing(origin: URL(string: "https://ana.pro.tucano.sh")!, code: code) }

    @Test("finds the link in a whole message, in brackets, or with the sentence's punctuation after it", arguments: [
        "Seu link: https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01",
        "Oi! Conecta por aqui https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01. Vale por 10 minutos.",
        "<https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01>",
        "(https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01)",
        "“https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01”",
        "o link é https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01, abre no iPhone",
        "Abra tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&code=Qm8x_one-time-code-01!",
        "Site: https://tucano.sh\nConectar: https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01",
    ])
    func findsIt(_ text: String) {
        #expect(Pairing.parse(text) == expected)
    }

    @Test("a code that ends in - or _ keeps it")
    func keepsCodeEnd() {
        #expect(Pairing.parse("Link: https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-_.")?.code == "Qm8x_one-time-code-_")
    }

    @Test("still refuses a message whose links aren't pairings", arguments: [
        "Conheça o Tucano em https://tucano.sh.",
        "Link: http://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01",
        "Link: https://ana.pro.tucano.sh/somewhere?code=Qm8x_one-time-code-01",
        "Link: https://ana.pro.tucano.sh/?code=short",
    ])
    func refuses(_ text: String) {
        #expect(Pairing.parse(text) == nil)
    }
}

/// Answers every request with the status the test set, for the calls that trade a code.
final class StubProtocol: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var status = 200
    nonisolated(unsafe) static var body = Data()
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        let response = HTTPURLResponse(url: request.url!, statusCode: Self.status, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Self.body)
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

@Suite("Trading a one-time code", .serialized)
struct RedeemTests {
    let origin = URL(string: "https://ana.pro.tucano.sh")!
    var session: URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return URLSession(configuration: config)
    }

    func redeem(_ status: Int, _ body: String = "") async -> Result<String, Pairing.RedeemError> {
        StubProtocol.status = status
        StubProtocol.body = Data(body.utf8)
        do { return .success(try await Pairing.redeem(origin: origin, code: "Qm8x_one-time-code-01", name: "iPhone", session: session)) } catch { return .failure(error as! Pairing.RedeemError) }
    }

    @Test("a key comes back; a used code is refused; too many tries say so, not \"check the internet\"")
    func statuses() async {
        #expect(await redeem(200, #"{"key":"p_abcdefghijklmnopqrstuvwxyz"}"#) == .success("p_abcdefghijklmnopqrstuvwxyz"))
        #expect(await redeem(410, #"{"error":"used"}"#) == .failure(.refused))
        guard case .failure(.said) = await redeem(429) else { Issue.record("429 should be said"); return }
        #expect(await redeem(500) == .failure(.unreachable))
    }
}

@Suite("Where a server's page may go")
struct NavigationTests {
    let server = URL(string: "https://ana.pro.tucano.sh")!

    @Test("its own pages and its previews stay; the web and mail leave; the rest goes nowhere")
    func decides() {
        #expect(Navigation.decide(URL(string: "https://ana.pro.tucano.sh/#/agent/1")!, server: server) == .stay)
        #expect(Navigation.decide(URL(string: "https://5173-ana.pro.tucano.sh/app")!, server: server) == .stay)
        #expect(Navigation.decide(URL(string: "https://example.com/x")!, server: server) == .outside)
        #expect(Navigation.decide(URL(string: "mailto:a@b.com")!, server: server) == .outside)
        #expect(Navigation.decide(URL(string: "https://bruno.pro.tucano.sh/")!, server: server) == .outside) // another person's: not inside this app
        #expect(Navigation.decide(URL(string: "file:///etc/hosts")!, server: server) == .refuse)
        #expect(Navigation.decide(URL(string: "tucano://artifact/x")!, server: server) == .refuse)
        #expect(Navigation.decide(URL(string: "javascript:alert(1)")!, server: server) == .refuse)
    }

    @Test("has no previews beside a domain anyone may register the like of", arguments: ["ana.com", "ana.com.br", "ana.co.uk"])
    func noPreviews(host: String) {
        #expect(!Navigation.isPreview(URL(string: "https://5173-\(host)/")!, of: URL(string: "https://\(host)")!))
        #expect(Navigation.isPreview(URL(string: "https://5173-tucano.\(host)/")!, of: URL(string: "https://tucano.\(host)")!))
    }

    @Test("knows its previews from look-alikes")
    func previews() {
        #expect(Navigation.isPreview(URL(string: "https://5173-ana.pro.tucano.sh/")!, of: server))
        #expect(!Navigation.isPreview(URL(string: "https://5173-bruno.pro.tucano.sh/")!, of: server))
        #expect(!Navigation.isPreview(URL(string: "http://5173-ana.pro.tucano.sh/")!, of: server))
        #expect(!Navigation.isPreview(URL(string: "https://evil-ana.pro.tucano.sh/")!, of: server))
        #expect(!Navigation.isPreview(URL(string: "https://123456-ana.pro.tucano.sh/")!, of: server))
        #expect(!Navigation.isPreview(URL(string: "https://5173-anaxpro.tucano.sh/")!, of: server))
    }
}
