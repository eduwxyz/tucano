import Foundation
import Testing
@testable import TucanoCore

@Suite("A connector's views under a reply")
struct ConnectorViewsTests {
    @Test("a reply and a connector say what they have, and an older server says nothing")
    func models() throws {
        let read = { (s: String) in try JSONDecoder().decode(Run.self, from: Data(s.utf8)) }
        #expect(try read(#"{"status":"done","views":["v1","v2"]}"#).views == ["v1", "v2"])
        #expect(try read(#"{"status":"done"}"#).views.isEmpty)
        let connector = { (s: String) in try JSONDecoder().decode(Connector.self, from: Data(s.utf8)) }
        #expect(try connector(#"{"id":"c","views":{"on":true,"domains":["https://esm.sh"]}}"#).views?.domains == ["https://esm.sh"])
        #expect(try connector(#"{"id":"c","views":{"on":false,"domains":[]}}"#).views?.on == false)
        #expect(try connector(#"{"id":"c"}"#).views == nil)
    }

    @Test("asks once per connector, on its newest view")
    func cards() throws {
        let all = try JSONDecoder().decode([ConnectorView].self, from: Data(#"[{"id":"v1","connectorId":"c1","name":"Board","domains":[],"state":"on","page":"ab","input":{},"result":{}},{"id":"v2","connectorId":"c2","name":"Mapa","domains":["https://esm.sh"],"state":"ask"},{"id":"v3","connectorId":"c2","name":"Mapa","domains":["https://esm.sh","https://mapa.example"],"state":"ask"}]"#.utf8))
        let cards = ConnectorView.cards(all)
        #expect(cards.map(\.id) == ["v1", "v3"])
        #expect(cards.map(\.asking) == [false, true])
    }

    @Test("opens on the server's own address")
    func page() throws {
        let v = try JSONDecoder().decode(ConnectorView.self, from: Data(#"{"id":"0f8fad5b-d9cb-469f-a165-70867728950e","state":"on"}"#.utf8))
        for origin in ["https://ana.example.com", "https://192.168.0.7:47800"] {
            let url = try #require(v.page(on: URL(string: origin)!))
            #expect(url.absoluteString == origin + "/?view=0f8fad5b-d9cb-469f-a165-70867728950e")
            #expect(Navigation.decide(url, server: URL(string: origin)!) == .stay)
        }
    }
}
