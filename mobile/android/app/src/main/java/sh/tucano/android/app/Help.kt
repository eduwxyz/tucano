package sh.tucano.android.app

import android.net.Uri
import sh.tucano.android.ui.L10n
import sh.tucano.android.ui.t
import sh.tucano.core.Message

/**
 * Where people find help, the privacy policy and a way to report something: the app's own pages on
 * tucano.sh, in the language the app is in, and an e-mail that a person answers. (Help.swift)
 */
object Help {
    const val EMAIL = "contato@tucano.sh"

    val privacy: String get() = if (L10n.isEnglish) "https://tucano.sh/en/privacy/" else "https://tucano.sh/privacidade/"
    val support: String get() = if (L10n.isEnglish) "https://tucano.sh/en/support/" else "https://tucano.sh/suporte/"

    /** Where a Tucano shows the QR code (and the link) that connects this phone. */
    val whereToConnect: String
        get() = t("No computador: Configurações › Celular › Seu iPhone › Conectar meu iPhone. Num servidor ou no Tucano Pro: no navegador, Configurações › Pessoas › Conectar um celular.")

    /** An e-mail to us about a reply or a message: what it said, who said it, where. */
    fun report(message: Message, by: String, server: String): Uri =
        mail(t("Denúncia: uma mensagem no Tucano"), t("Conte o que há de errado com esta mensagem (opcional):\n\n\n---\nDe: %@\nTucano: %@\nMensagem: %@\n\n%@", by, server, message.id, message.text))

    /** An e-mail to us about anything: abuse, a problem, a question. */
    val contact: Uri get() = mail(t("Tucano no Android"), "")

    private fun mail(subject: String, body: String): Uri =
        Uri.parse("mailto:$EMAIL?subject=${Uri.encode(subject)}&body=${Uri.encode(body.take(4000))}")
}
