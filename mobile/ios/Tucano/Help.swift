import Foundation
import TucanoCore

/// Where people find help, the privacy policy and a way to report something: the app's own
/// pages on tucano.sh, in the language the app is in, and an e-mail that a person answers
/// (App Review guideline 1.2: a report gets an answer within 24 hours).
enum Help {
    static let email = "contato@tucano.sh"

    private static var english: Bool { Bundle.main.preferredLocalizations.first?.hasPrefix("en") == true }
    static var privacy: URL { URL(string: english ? "https://tucano.sh/en/privacy/" : "https://tucano.sh/privacidade/")! }
    static var support: URL { URL(string: english ? "https://tucano.sh/en/support/" : "https://tucano.sh/suporte/")! }

    /// Where a Tucano shows the QR code (and the link) that connects this phone: on the desktop app,
    /// and on a server's page (a server of one's own, or Tucano Pro).
    static var whereToConnect: String {
        String(localized: "No computador: Configurações › Celular › Seu iPhone › Conectar meu iPhone. Num servidor ou no Tucano Pro: no navegador, Configurações › Pessoas › Conectar um celular.")
    }

    /// An e-mail to us about a reply or a message: what it said, who said it, where.
    static func report(_ message: Message, by author: String, server: String) -> URL {
        mail(subject: String(localized: "Denúncia: uma mensagem no Tucano"), body: String(localized: """
        Conte o que há de errado com esta mensagem (opcional):


        ---
        De: \(author)
        Tucano: \(server)
        Mensagem: \(message.id)

        \(message.text)
        """))
    }

    /// An e-mail to us about anything: abuse, a problem, a question.
    static var contact: URL { mail(subject: String(localized: "Tucano no iPhone"), body: "") }

    private static func mail(subject: String, body: String) -> URL {
        var c = URLComponents()
        c.scheme = "mailto"
        c.path = email
        c.queryItems = [URLQueryItem(name: "subject", value: subject), URLQueryItem(name: "body", value: String(body.prefix(4000)))]
        return c.url ?? URL(string: "mailto:\(email)")!
    }
}
