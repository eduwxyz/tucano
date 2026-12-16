package sh.tucano.core

import kotlinx.coroutines.runBlocking
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.net.URI

private const val token = "Zx9-abc_DEF0123456789xyzQ"

/** Pairing with a Tucano on a server. */
class PairingTests {
    @Test
    fun `reads the link tucano-ctl prints, down to the origin`() {
        val p = Pairing.parse("tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&token=$token")
        assertEquals(Pairing(URI("https://ana.pro.tucano.sh"), token = token), p)
        assertEquals("ana.pro.tucano.sh", p?.name)
        val withPath = Pairing.parse("tucano://connect?url=https%3A%2F%2FAna.Pro.Tucano.sh%3A443%2Fsome%2Fpath%3Fx%3D1&token=$token")
        assertEquals("https://ana.pro.tucano.sh", withPath?.origin.toString())
        assertEquals("http://127.0.0.1:7400", Pairing.parse("tucano://connect?url=http%3A%2F%2F127.0.0.1%3A7400&token=$token")?.origin.toString())
    }

    @Test
    fun `reads the link that signs a browser in, too`() {
        assertEquals("https://ana.pro.tucano.sh", Pairing.parse("https://ana.pro.tucano.sh/?token=$token")?.origin.toString())
        assertEquals(token, Pairing.parse("  https://ana.pro.tucano.sh?token=$token\n")?.token)
    }

    @Test
    fun `reads a one-time code, from the app's link and the browser's, and never both at once`() {
        val code = "Qm8x_one-time-code-01"
        assertEquals(Pairing(URI("https://ana.pro.tucano.sh"), code = code), Pairing.parse("tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&code=$code"))
        assertEquals(code, Pairing.parse("https://ana.pro.tucano.sh/?code=$code")?.code)
        assertNull(Pairing.parse("tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&code=$code&token=$token"))
        assertNull(Pairing.parse("tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&code=short"))
    }

    @Test
    fun `a computer at home - its certificate's fingerprint comes with the code, and only of the right shape`() {
        val fp = "A".repeat(43)
        val p = Pairing.parse("tucano://connect?url=https%3A%2F%2Fmy-mac.local%3A7412&code=Qm8x_one-time-code-01&fp=$fp")
        assertTrue(p?.pin == fp && p.origin.toString() == "https://my-mac.local:7412")
        assertNull(Pairing.parse("tucano://connect?url=https%3A%2F%2F192.168.0.12%3A7412&code=Qm8x_one-time-code-01&fp=short"))
    }

    @Test
    fun `refuses what a page or a QR code could send to take the app somewhere else`() {
        for (link in listOf(
            "tucano://connect?url=http%3A%2F%2Fana.pro.tucano.sh&token=$token", // plain http on the internet
            "tucano://connect?url=file%3A%2F%2F%2Fetc%2Fpasswd&token=$token",
            "tucano://connect?url=javascript%3Aalert(1)&token=$token",
            "tucano://connect?url=https%3A%2F%2Fuser%3Apw%40ana.pro.tucano.sh&token=$token",
            "tucano://artifact/x?url=https%3A%2F%2Fana.pro.tucano.sh&token=$token",
            "http://ana.pro.tucano.sh/?token=$token",
            "https://ana.pro.tucano.sh/somewhere?token=$token",
            "tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&token=short",
            "tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&token=has%20spaces%3Ctags%3E",
            "tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh",
            "not a link",
        )) assertNull(link, Pairing.parse(link))
    }
}

/** A pasted link, with whatever came around it. */
class PastedLinkTests {
    private val code = "Qm8x_one-time-code-01"
    private val expected get() = Pairing(URI("https://ana.pro.tucano.sh"), code = code)

    @Test
    fun `finds the link in a whole message, in brackets, or with the sentence's punctuation after it`() {
        for (text in listOf(
            "Seu link: https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01",
            "Oi! Conecta por aqui https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01. Vale por 10 minutos.",
            "<https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01>",
            "(https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01)",
            "“https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01”",
            "o link é https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01, abre no iPhone",
            "Abra tucano://connect?url=https%3A%2F%2Fana.pro.tucano.sh&code=Qm8x_one-time-code-01!",
            "Site: https://tucano.sh\nConectar: https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01",
        )) assertEquals(text, expected, Pairing.parse(text))
    }

    @Test
    fun `a code that ends in - or _ keeps it`() {
        assertEquals("Qm8x_one-time-code-_", Pairing.parse("Link: https://ana.pro.tucano.sh/?code=Qm8x_one-time-code-_.")?.code)
    }

    @Test
    fun `still refuses a message whose links aren't pairings`() {
        for (text in listOf(
            "Conheça o Tucano em https://tucano.sh.",
            "Link: http://ana.pro.tucano.sh/?code=Qm8x_one-time-code-01",
            "Link: https://ana.pro.tucano.sh/somewhere?code=Qm8x_one-time-code-01",
            "Link: https://ana.pro.tucano.sh/?code=short",
        )) assertNull(text, Pairing.parse(text))
    }
}

/** Answers every request with the status the test set, for the calls that trade a code. */
internal class Stub(var status: Int = 200, var body: String = "") {
    val client: OkHttpClient = OkHttpClient.Builder().addInterceptor(Interceptor { chain ->
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(status).message("stub")
            .body(body.toResponseBody("application/json".toMediaType())).build()
    }).build()
}

/** Trading a one-time code. */
class RedeemTests {
    private val origin = URI("https://ana.pro.tucano.sh")
    private val stub = Stub()

    private fun redeem(status: Int, body: String = ""): Result<String> = runBlocking {
        stub.status = status
        stub.body = body
        runCatching { Pairing.redeem(origin, "Qm8x_one-time-code-01", "Android", client = stub.client) }
    }

    @Test
    fun `a key comes back, a used code is refused, too many tries say so, not check the internet`() {
        assertEquals(Result.success("p_abcdefghijklmnopqrstuvwxyz"), redeem(200, """{"key":"p_abcdefghijklmnopqrstuvwxyz"}"""))
        assertEquals(Pairing.RedeemError.Refused(), redeem(410, """{"error":"used"}""").exceptionOrNull())
        if (redeem(429).exceptionOrNull() !is Pairing.RedeemError.Said) fail("429 should be said")
        assertEquals(Pairing.RedeemError.Unreachable(), redeem(500).exceptionOrNull())
    }
}

/** Where a server's page may go. */
class NavigationTests {
    private val server = URI("https://ana.pro.tucano.sh")

    @Test
    fun `its own pages and its previews stay, the web and mail leave, the rest goes nowhere`() {
        assertEquals(Navigation.Stay, Navigation.decide(URI("https://ana.pro.tucano.sh/#/agent/1"), server))
        assertEquals(Navigation.Stay, Navigation.decide(URI("https://5173-ana.pro.tucano.sh/app"), server))
        assertEquals(Navigation.Outside, Navigation.decide(URI("https://example.com/x"), server))
        assertEquals(Navigation.Outside, Navigation.decide(URI("mailto:a@b.com"), server))
        assertEquals(Navigation.Outside, Navigation.decide(URI("https://bruno.pro.tucano.sh/"), server)) // another person's: not inside this app
        assertEquals(Navigation.Refuse, Navigation.decide(URI("file:///etc/hosts"), server))
        assertEquals(Navigation.Refuse, Navigation.decide(URI("tucano://artifact/x"), server))
        assertEquals(Navigation.Refuse, Navigation.decide(URI("javascript:alert(1)"), server))
    }

    @Test
    fun `knows its previews from look-alikes`() {
        assertTrue(Navigation.isPreview(URI("https://5173-ana.pro.tucano.sh/"), server))
        assertTrue(!Navigation.isPreview(URI("https://5173-bruno.pro.tucano.sh/"), server))
        assertTrue(!Navigation.isPreview(URI("http://5173-ana.pro.tucano.sh/"), server))
        assertTrue(!Navigation.isPreview(URI("https://evil-ana.pro.tucano.sh/"), server))
        assertTrue(!Navigation.isPreview(URI("https://123456-ana.pro.tucano.sh/"), server))
        assertTrue(!Navigation.isPreview(URI("https://5173-anaxpro.tucano.sh/"), server))
    }
}
