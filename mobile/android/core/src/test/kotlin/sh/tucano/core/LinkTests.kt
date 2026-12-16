package sh.tucano.core

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import com.sun.net.httpserver.HttpsConfigurator
import com.sun.net.httpserver.HttpsServer
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.ReceiveChannel
import kotlinx.coroutines.flow.produceIn
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.net.InetSocketAddress
import java.net.URI
import java.security.KeyStore
import java.security.cert.X509Certificate
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext

/**
 * A Tucano server as the Link sees it (src/server/index.ts): GET /events with a hello and the
 * answers, POST /rpc?c=<stream>, /viewing, /upload, files. Over https with a certificate of its
 * own when given one (a computer at home).
 */
private class FakeServer(tls: SSLContext? = null) : AutoCloseable {
    val token = "secret-token-for-tests"
    @Volatile var eventsStatus = 200
    @Volatile var eventsHang = false // the line is taken and never answered (a path that swallows it)
    val opens = AtomicInteger(0) // attempts to open the line
    /** The core's answer to a method: the fields after "id" (null: it never answers). */
    @Volatile var answer: (method: String, params: JSON?) -> String? = { _, _ -> "\"result\":{\"ok\":true}" }
    val gone: MutableSet<String> = ConcurrentHashMap.newKeySet() // streams /rpc no longer knows (410)
    val calls = CopyOnWriteArrayList<Pair<String, JSON>>() // (stream, request)
    val viewing = CopyOnWriteArrayList<Pair<String, JSON>>()
    val uploads = CopyOnWriteArrayList<String>() // their queries
    @Volatile var uploadStatus = 200
    private val streams = ConcurrentHashMap<String, LinkedBlockingQueue<String>>()
    private val made = AtomicInteger(0)
    private val server: HttpServer = (if (tls != null) HttpsServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply { httpsConfigurator = HttpsConfigurator(tls) }
        else HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0))
    val origin: URI get() = URI("${if (server is HttpsServer) "https" else "http"}://127.0.0.1:${server.address.port}")

    init {
        server.executor = Executors.newCachedThreadPool()
        server.createContext("/") { x -> try { handle(x) } catch (e: Exception) {} finally { x.close() } }
        server.start()
    }

    private fun signedIn(x: HttpExchange) = x.requestHeaders.getFirst("Cookie") == "tucano=$token"
    private fun query(x: HttpExchange, name: String) = x.requestURI.rawQuery?.split('&')?.firstOrNull { it.startsWith("$name=") }?.substringAfter('=')

    private fun handle(x: HttpExchange) {
        if (!signedIn(x)) return x.sendResponseHeaders(401, -1)
        when (x.requestURI.path) {
            "/events" -> {
                opens.incrementAndGet()
                if (eventsHang) return Thread.sleep(60_000)
                if (eventsStatus != 200) return x.sendResponseHeaders(eventsStatus, -1)
                val id = "c${made.incrementAndGet()}"
                val queue = LinkedBlockingQueue<String>()
                streams[id] = queue
                x.responseHeaders.add("Content-Type", "text/event-stream")
                x.sendResponseHeaders(200, 0)
                val out = x.responseBody
                out.write("event: hello\ndata: $id\n\n".toByteArray()); out.flush()
                try {
                    while (true) {
                        val chunk = queue.take()
                        if (chunk == CLOSE) break
                        out.write(chunk.toByteArray()); out.flush()
                    }
                } finally { streams.remove(id) }
            }
            "/rpc" -> {
                val c = query(x, "c") ?: ""
                val stream = streams[c]
                if (stream == null || c in gone) return x.sendResponseHeaders(410, -1)
                val request = JSON.parse(x.requestBody.readBytes().decodeToString())
                calls.add(c to request)
                x.sendResponseHeaders(204, -1)
                val o = (request as JSON.Object).value
                val fields = answer(o["method"]!!.plain!!, o["params"]) ?: return
                stream.add("data: {\"id\":${o["id"]!!.plain},$fields}\n\n")
            }
            "/viewing" -> {
                val c = query(x, "c") ?: ""
                if (streams[c] == null || c in gone) return x.sendResponseHeaders(410, -1)
                viewing.add(c to JSON.parse(x.requestBody.readBytes().decodeToString())); x.sendResponseHeaders(204, -1)
            }
            "/upload" -> {
                uploads.add(x.requestURI.rawQuery)
                x.requestBody.readBytes()
                if (uploadStatus != 200) return x.sendResponseHeaders(uploadStatus, -1)
                val body = "{\"path\":\"~/Enviados/a.txt\"}".toByteArray()
                x.sendResponseHeaders(200, body.size.toLong()); x.responseBody.write(body)
            }
            "/artifact/a1/foto%20nova.png", "/artifact/a1/foto nova.png" -> { x.sendResponseHeaders(200, 4); x.responseBody.write(byteArrayOf(1, 2, 3, 4)) }
            else -> x.sendResponseHeaders(404, -1)
        }
    }

    /** Something down the stream, as the server writes it. */
    fun push(stream: String, chunk: String) { streams[stream]?.add(chunk) }

    override fun close() {
        streams.values.forEach { it.add(CLOSE) }
        server.stop(0)
        (server.executor as java.util.concurrent.ExecutorService).shutdownNow()
    }

    companion object { const val CLOSE = "\u0000close" }
}

class LinkTests {
    private val closing = mutableListOf<AutoCloseable>()
    @After fun close() { closing.forEach { it.close() }; L.translate = { it } }

    private fun server(tls: SSLContext? = null) = FakeServer(tls).also { closing.add(it) }

    private suspend fun ReceiveChannel<Incoming>.next(): Incoming = withTimeout(10_000) { receive() }

    @Test
    fun `a call's answer comes down the stream, and a snapshot's is marked there`() = runBlocking {
        val s = server()
        val link = Link(s.origin, s.token)
        val events = link.incoming().produceIn(this)
        assertEquals(Incoming.Hello("c1"), events.next())
        assertEquals(JSON.Object(mapOf("ok" to JSON.Bool(true))), link.call("snapshot"))
        assertEquals(Incoming.Synced, events.next())
        s.push("c1", "event: ping\ndata: \n\n")
        assertEquals(Incoming.Ping, events.next()) // the answer itself never reaches the stream
        link.call("wiki", mapOf("x" to JSON.Number(1)))
        s.push("c1", "data: {\"event\":{\"type\":\"wiki\"}}\n\n")
        assertEquals(Incoming.Event(Event.Wiki), events.next()) // no Synced for another method
        assertEquals("""{"id":1,"method":"snapshot"}""", s.calls[0].second.encode()) // no params when there are none
        assertEquals("""{"id":2,"method":"wiki","params":{"x":1}}""", s.calls[1].second.encode())
        assertTrue(link.quiet() < 5)
        link.stop()
        assertEquals(Double.POSITIVE_INFINITY, link.quiet(), 0.0)
        events.cancel()
    }

    @Test
    fun `the core's no is refused with its words, and an empty answer as a type is refused`() = runBlocking {
        val s = server()
        val link = Link(s.origin, s.token)
        val events = link.incoming().produceIn(this)
        events.next()
        s.answer = { m, _ -> if (m == "bad") "\"error\":\"Não pode\"" else "\"x\":1" }
        try { link.call("bad"); fail() } catch (e: Link.Failure.Refused) { assertEquals("Não pode", e.why) }
        assertEquals(null, link.call("empty"))
        L.translate = { if (it == "vazio") "empty" else it }
        try { link.call("empty", type = Snapshot); fail() } catch (e: Link.Failure) { assertEquals(Link.Failure.Refused("empty"), e) }
        s.answer = { _, _ -> "\"result\":[{\"id\":\"s1\",\"name\":\"Pesquisa\"},{\"id\":\"s2\"}]" }
        assertEquals(listOf("Pesquisa", ""), link.call("skills", type = Skill.list).map { it.name })
        link.stop(); events.cancel()
    }

    @Test
    fun `a call on a line that's gone opens a new one and goes once more there`() = runBlocking {
        val s = server()
        val link = Link(s.origin, s.token)
        val events = link.incoming().produceIn(this)
        assertEquals(Incoming.Hello("c1"), events.next())
        s.gone.add("c1")
        assertEquals(JSON.Object(mapOf("ok" to JSON.Bool(true))), link.call("snapshot"))
        assertEquals(listOf("c2"), s.calls.map { it.first })
        assertEquals(Incoming.Hello("c2"), events.next())
        // Gone twice: offline, not a third try.
        s.gone.add("c2"); s.gone.add("c3")
        try { link.call("x"); fail() } catch (e: Link.Failure) { assertEquals(Link.Failure.Offline(), e) }
        link.stop(); events.cancel()
    }

    @Test
    fun `what's waiting fails when the line stops, and reconnect opens a new one on the same stream`() = runBlocking {
        val s = server()
        s.answer = { _, _ -> null }
        val link = Link(s.origin, s.token)
        val events = link.incoming().produceIn(this)
        assertEquals(Incoming.Hello("c1"), events.next())
        val waiting = async { runCatching { link.call("slow") } }
        while (s.calls.isEmpty()) kotlinx.coroutines.delay(10)
        link.reconnect()
        assertEquals(Link.Failure.Offline(), waiting.await().exceptionOrNull())
        assertEquals(Incoming.Hello("c2"), events.next())
        link.viewing("conv-1")
        link.viewing(null)
        assertEquals(listOf("c2" to """{"conversationId":"conv-1"}""", "c2" to """{"conversationId":null}"""), s.viewing.map { it.first to it.second.encode() })
        link.stop(); events.cancel()
    }

    @Test
    fun `coming back, a line is taken for dead after more than a moment away or a beat without a word`() {
        assertEquals(false, Link.stale(away = 0.0, quiet = 3.0))
        assertEquals(false, Link.stale(away = 4.0, quiet = 24.0))
        assertEquals(true, Link.stale(away = 6.0, quiet = 1.0)) // frozen by the system: quiet says nothing yet
        assertEquals(true, Link.stale(away = 0.0, quiet = 26.0))
        assertEquals(true, Link.stale(away = 0.0, quiet = Double.POSITIVE_INFINITY)) // no line at all
    }

    @Test
    fun `viewing says whether the server still has the line`() = runBlocking {
        val s = server()
        val link = Link(s.origin, s.token)
        val events = link.incoming().produceIn(this)
        assertEquals(Incoming.Hello("c1"), events.next())
        assertEquals(true, link.viewing("conv-1", now = true))
        s.gone.add("c1")
        assertEquals(false, link.viewing("conv-1", now = true))
        assertEquals(false, link.viewing("conv-1"))
        link.stop(); events.cancel()
        assertEquals(false, link.viewing("conv-1")) // no line: nothing to tell
    }

    @Test
    fun `an attempt to open the line that gets no answer is dropped and made again`() = runBlocking {
        val s = server()
        s.eventsHang = true
        val link = Link(s.origin, s.token, opening = 300)
        val events = link.incoming().produceIn(this)
        assertEquals(Incoming.Down, events.next())
        withTimeout(10_000) { while (s.opens.get() < 2) kotlinx.coroutines.delay(20) }
        // The path answers again: the next attempt is the line.
        s.eventsHang = false
        withTimeout(10_000) { while (events.next() !is Incoming.Hello) Unit }
        link.stop(); events.cancel()
    }

    @Test
    fun `a key the server doesn't take says signed-out, and a server not there says down`() = runBlocking {
        val s = server()
        val wrong = Link(s.origin, "not-the-key")
        val events = wrong.incoming().produceIn(this)
        assertEquals(Incoming.Notify("", "signed-out", null), events.next())
        wrong.stop(); events.cancel()

        val nowhere = Link(URI("http://127.0.0.1:1"), "k")
        val down = nowhere.incoming().produceIn(this)
        assertEquals(Incoming.Down, down.next())
        try { nowhere.call("x"); fail() } catch (e: Link.Failure) { assertEquals(Link.Failure.Offline(), e) }
        nowhere.stop(); down.cancel()
    }

    @Test
    fun `no one reading any more stops the line`() = runBlocking {
        val s = server()
        val link = Link(s.origin, s.token)
        val events = link.incoming().produceIn(this)
        events.next()
        events.cancel()
        withTimeout(5_000) { while (link.quiet() != Double.POSITIVE_INFINITY) kotlinx.coroutines.delay(10) }
    }

    @Test
    fun `files come and go with the cookie`() = runBlocking {
        val s = server()
        val link = Link(s.origin, s.token)
        assertArrayEquals(byteArrayOf(1, 2, 3, 4), link.fetch(Artifact(id = "a1", name = "foto nova.png").path))
        try { link.fetch("nothing"); fail() } catch (e: Link.Failure) { assertEquals(Link.Failure.Refused("HTTP 404"), e) }
        assertEquals("~/Enviados/a.txt", link.upload("oi".toByteArray(), "nota 1+1.txt", forMessage = true))
        assertEquals("name=nota%201%2B1.txt&for=message", s.uploads.last())
        assertEquals("~/Enviados/a.txt", link.uploadStream("stream.txt") { "oi".byteInputStream() })
        assertEquals("name=stream.txt&for=message", s.uploads.last())
        s.uploadStatus = 413
        try { link.upload(ByteArray(1), "big", forMessage = false); fail() } catch (e: Link.Failure) { assertEquals(Link.Failure.Refused("O arquivo passa de 1 GB."), e) }
        s.uploadStatus = 500
        try { link.upload(ByteArray(1), "x", forMessage = false); fail() } catch (e: Link.Failure) { assertEquals(Link.Failure.Refused("Não consegui enviar o arquivo."), e) }
        try { Link(s.origin, "wrong").fetch("artifact/a1/x"); fail() } catch (e: Link.Failure) { assertEquals(Link.Failure.SignedOut(), e) }
    }

    @Test
    fun `a computer at home - its own certificate is the only one taken`() = runBlocking {
        val (tls, cert) = selfSigned()
        val s = server(tls)
        val pin = Pin.fingerprint(cert)
        assertTrue(Regex("^[A-Za-z0-9_-]{43}$").matches(pin)) // the shape a QR code's fp has
        val link = Link(s.origin, s.token, pin)
        val events = link.incoming().produceIn(this)
        assertEquals(Incoming.Hello("c1"), events.next())
        assertEquals(JSON.Object(mapOf("ok" to JSON.Bool(true))), link.call("snapshot"))
        link.stop(); events.cancel()

        val other = Link(s.origin, s.token, "A".repeat(43))
        val refused = other.incoming().produceIn(this)
        assertEquals(Incoming.Down, refused.next())
        other.stop(); refused.cancel()
        val unpinned = Link(s.origin, s.token) // as any server: no authority vouches for it
        val untrusted = unpinned.incoming().produceIn(this)
        assertEquals(Incoming.Down, untrusted.next())
        unpinned.stop(); untrusted.cancel()
        assertTrue(Pin.answer(cert, pin) && !Pin.answer(cert, "A".repeat(43)) && !Pin.answer(cert, null))
    }

    /** A certificate of its own, as the desktop app makes for the phone link (made with the JDK's keytool). */
    private fun selfSigned(): Pair<SSLContext, X509Certificate> {
        val dir = File(System.getProperty("java.io.tmpdir"), "tucano-link-tests-${ProcessHandle.current().pid()}").apply { mkdirs() }
        val store = File(dir, "home.p12").apply { delete() }
        val keytool = File(System.getProperty("java.home"), "bin/keytool").path
        val p = ProcessBuilder(keytool, "-genkeypair", "-alias", "home", "-keyalg", "EC", "-groupname", "secp256r1", "-dname", "CN=my-mac.local",
            "-validity", "2", "-keystore", store.path, "-storetype", "PKCS12", "-storepass", "changeit", "-keypass", "changeit", "-noprompt")
            .redirectErrorStream(true).start()
        val out = p.inputStream.readBytes().decodeToString()
        check(p.waitFor() == 0) { out }
        val ks = KeyStore.getInstance("PKCS12").apply { store.inputStream().use { load(it, "changeit".toCharArray()) } }
        val kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply { init(ks, "changeit".toCharArray()) }
        val ctx = SSLContext.getInstance("TLS").apply { init(kmf.keyManagers, null, null) }
        dir.deleteRecursively()
        return ctx to ks.getCertificate("home") as X509Certificate
    }
}
