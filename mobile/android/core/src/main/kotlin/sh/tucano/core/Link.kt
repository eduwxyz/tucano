package sh.tucano.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.consumeAsFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.DeserializationStrategy
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Dispatcher
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okio.source
import java.io.IOException
import java.net.URI
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resumeWithException
import okhttp3.Request as HttpRequest

/**
 * The line to a Tucano on a server, as its own page talks to it (src/server): the core's events
 * come down GET /events, requests go up POST /rpc?c=<connection>, their answers come down the
 * stream. Signed in with the server's cookie. A line that goes quiet (the phone slept, the network
 * changed) is noticed by the beat the server sends every 25 s, and opened again.
 *
 * pin: the certificate's fingerprint, for a computer at home (Pin); null for a server with a real certificate.
 */
class Link(val origin: URI, private val token: String, pin: String? = null, private val opening: Long = OPENING) {
    sealed class Failure(message: String) : Exception(message) {
        class Offline : Failure("offline")
        class Refused(val why: String) : Failure(why)
        class Timeout : Failure("timeout")
        class SignedOut : Failure("signed out")
        class Gone : Failure("gone")

        override fun equals(other: Any?) = other is Failure && other::class == this::class && other.message == message
        override fun hashCode() = this::class.hashCode() * 31 + (message?.hashCode() ?: 0)
        override fun toString() = "Link.Failure.${this::class.simpleName}" + if (this is Refused) "($why)" else ""
    }

    private val home = pin != null // a computer at home (pinned): reached on its Wi-Fi only, or not at all
    private val lock = Any()
    private var client: String? = null
    private var seq = 0
    private val waiting = HashMap<Int, CompletableDeferred<JSON?>>()
    private var stream: Job? = null
    private var heard = System.nanoTime()
    private var channel: Channel<Incoming>? = null
    private var generation = 0 // which run() is the current one: an old one, cancelled, leaves the state alone
    private val snapshots = HashSet<Int>() // requests for a snapshot, whose answer is marked in the stream (Synced)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val base: HttpUrl = (origin.toString().trimEnd('/') + "/").toHttpUrl()
    private val http: OkHttpClient = Pin.pinned(OkHttpClient.Builder(), pin)
        .dispatcher(Dispatcher().apply { maxRequestsPerHost = 16 })
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(3600, TimeUnit.SECONDS) // the stream stays open; requests have their own timeout below
        .writeTimeout(3600, TimeUnit.SECONDS)
        .build()
    // A line that gets nothing gives up in under a minute, not an hour: the server beats every
    // 25 s, so a line that's open never goes this long without a word.
    private val listening = http.within(45)
    private val requests = http.within(30)
    private val viewer = http.within(20)
    private val asking = http.newBuilder().callTimeout(5, TimeUnit.SECONDS).build() // coming back to the app: an answer now, or none
    private val uploads = http.within(600)

    /** Everything that comes down, for as long as it's read (once). Reconnects on its own. */
    fun incoming(): Flow<Incoming> {
        val ch = Channel<Incoming>(Channel.UNLIMITED)
        synchronized(lock) {
            stream?.cancel()
            channel = ch
            generation += 1
            val g = generation
            stream = scope.launch { run(g) }
        }
        // No one reads it any more: the line closes (only if it's still this one's).
        ch.invokeOnClose {
            val current = synchronized(lock) { (channel === ch).also { if (it) channel = null } }
            if (current) stop()
        }
        return ch.consumeAsFlow()
    }

    /**
     * Opens the line again now, on the same stream: when the app comes back after a while, the
     * line it had is likely dead, and waiting for the watchdog leaves a minute of stale screens.
     */
    fun reconnect() {
        synchronized(lock) {
            if (channel == null) return
            stream?.cancel()
            client = null
            failAll(Failure.Offline())
            generation += 1
            val g = generation
            stream = scope.launch { run(g) }
        }
        // The connections it kept may be as dead as the line (the phone slept, the network or a VPN
        // changed under them): the new line opens on a new one, not on one that never answers.
        http.connectionPool.evictAll()
    }

    /** How long since the server last said anything on the line, in seconds. */
    fun quiet(): Double = synchronized(lock) { if (client == null) Double.POSITIVE_INFINITY else quietFor() }

    /**
     * The conversation this phone has open (or null): the server keeps it read and its
     * notifications quiet, as for its own page. False when the server didn't take it: it no longer
     * has this line (410), or didn't answer in time (now: within 5 s). Coming back to the app, that
     * is the sign to open a new line now instead of waiting for the watchdog.
     */
    suspend fun viewing(conversationId: String?, now: Boolean = false): Boolean {
        val client = synchronized(lock) { client } ?: return false
        val url = base.newBuilder().addPathSegment("viewing").addQueryParameter("c", client).build()
        val body = JSON.Object(mapOf("conversationId" to (conversationId?.let { JSON.String(it) } ?: JSON.Null))).encode()
        val req = signed(url).post(body.toRequestBody(JSON_TYPE)).build()
        return try { (if (now) asking else viewer).newCall(req).await().use { it.code == 204 } } catch (e: CancellationException) { throw e } catch (_: Exception) { false }
    }

    fun stop() {
        synchronized(lock) {
            stream?.cancel()
            stream = null
            generation += 1
            client = null
            failAll(Failure.Offline())
        }
    }

    private suspend fun run(g: Int) = coroutineScope {
        var wait = 1L
        while (isActive && current(g)) {
            // A computer at home that hasn't answered in a few seconds is out of reach (another
            // Wi-Fi, asleep): said, so the app shows it, while this attempt goes on.
            val slow = if (home) launch { delay(10_000); stillConnecting(g) } else null
            try {
                listen(g)
                slow?.cancel()
                wait = 1
            } catch (e: CancellationException) {
                throw e
            } catch (e: Failure.SignedOut) {
                slow?.cancel()
                send(g, Incoming.Notify("", "signed-out", null))
                delay(30_000)
            } catch (e: Exception) {
                slow?.cancel()
                // Said, so the app stops showing "connecting" to a server it can't reach.
                if (isActive) send(g, Incoming.Down)
                delay(wait * 1000)
                wait = minOf(wait * 2, 15)
            }
            synchronized(lock) {
                if (g != generation) return@coroutineScope
                client = null
                failAll(Failure.Offline())
            }
        }
    }

    private fun current(g: Int) = synchronized(lock) { g == generation }

    private fun send(g: Int, incoming: Incoming) = synchronized(lock) { if (g == generation) channel?.trySend(incoming) }

    private fun stillConnecting(g: Int) = synchronized(lock) { if (client == null) send(g, Incoming.Down) }

    private suspend fun listen(g: Int) {
        val req = signed(base.resolve("events")!!).header("Accept", "text/event-stream").build()
        val call = listening.newCall(req)
        coroutineScope {
            // The line is closed when its run is cancelled (a read on it doesn't notice by itself).
            val closer = launch(start = CoroutineStart.UNDISPATCHED) { try { awaitCancellation() } finally { call.cancel() } }
            // An attempt on a path that swallows it (a VPN still waking, a network that just changed)
            // is dropped and made again, instead of being waited on while the app shows what it had.
            val deadline = launch { delay(opening); call.cancel() }
            try {
                withContext(Dispatchers.IO) {
                    call.execute().use { response ->
                        deadline.cancel()
                        if (response.code == 401) throw Failure.SignedOut()
                        if (response.code != 200) throw Failure.Offline()
                        synchronized(lock) { heard = System.nanoTime() }
                        val watchdog = launch {
                            while (true) {
                                delay(10_000)
                                if (synchronized(lock) { quietFor() } > 60) {
                                    call.cancel() // the line died without closing: open it again
                                    return@launch
                                }
                            }
                        }
                        try {
                            read(g, response)
                        } finally {
                            watchdog.cancel()
                        }
                    }
                }
            } finally {
                deadline.cancel()
                closer.cancel()
            }
        }
    }

    private fun read(g: Int, response: Response) {
        val source = response.body.source()
        val parser = SSEParser()
        while (true) {
            val line = source.readUtf8Line() ?: return
            val item = parser.feed(line) ?: continue
            val incoming = Incoming.parse(item.event, item.data)
            synchronized(lock) {
                if (g != generation) throw CancellationException("an old line")
                heard = System.nanoTime()
                when (incoming) {
                    null -> {}
                    is Incoming.Hello -> { client = incoming.client; channel?.trySend(incoming) }
                    is Incoming.Response -> {
                        waiting.remove(incoming.id)?.let { d ->
                            if (incoming.error != null) d.completeExceptionally(Failure.Refused(incoming.error)) else d.complete(incoming.result)
                        }
                        if (snapshots.remove(incoming.id)) channel?.trySend(Incoming.Synced)
                    }
                    else -> channel?.trySend(incoming)
                }
            }
        }
    }

    private fun quietFor(): Double = (System.nanoTime() - heard) / 1e9

    private fun failAll(failure: Failure) {
        val all = waiting.values.toList()
        waiting.clear()
        snapshots.clear()
        for (d in all) d.completeExceptionally(failure)
    }

    /** A method of the core (src/shared/rpc.ts Api), its answer as JSON. */
    suspend fun call(method: String, params: Map<String, JSON> = emptyMap()): JSON? =
        try {
            post(method, params)
        } catch (e: Failure.Gone) {
            // The line it named was gone (the app slept): it never reached the core, so once more
            // on the new line is safe.
            try { post(method, params) } catch (e: Failure.Gone) { throw Failure.Offline() }
        }

    private suspend fun post(method: String, params: Map<String, JSON>): JSON? {
        for (i in 0 until 50) {
            if (synchronized(lock) { client } != null) break
            delay(100)
        }
        val answer = CompletableDeferred<JSON?>()
        val id: Int
        val client: String
        synchronized(lock) {
            client = this.client ?: throw Failure.Offline()
            seq += 1
            id = seq
            if (method == "snapshot") snapshots.add(id)
            waiting[id] = answer
        }
        val url = base.newBuilder().addPathSegment("rpc").addQueryParameter("c", client).build()
        val body = Request(id, method, if (params.isEmpty()) null else JSON.Object(params)).encode()
        val req = signed(url).post(body.toRequestBody(JSON_TYPE)).build()
        val post = scope.launch {
            try {
                val status = requests.newCall(req).await().use { it.code }
                // 410: the line this request named is gone (the app slept): open a new one.
                if (status == 410) { answer(id, Failure.Gone()); reconnect(); return@launch }
                if (status != 204 && status != 200) answer(id, if (status == 401) Failure.SignedOut() else Failure.Offline())
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                answer(id, Failure.Offline())
            }
        }
        scope.launch {
            delay(60_000)
            post.cancel() // not left to land later, after the person was told it didn't
            synchronized(lock) { snapshots.remove(id) }
            answer(id, Failure.Timeout())
        }
        return answer.await()
    }

    /** A method's answer as one of the app's types: `link.call("snapshot", type = Snapshot)`. */
    suspend fun <T> call(method: String, params: Map<String, JSON> = emptyMap(), type: Decodable<T>): T {
        val json = call(method, params) ?: throw Failure.Refused(L.t("vazio"))
        return json.decode(type)
    }

    /** A method's answer as a type of kotlinx.serialization. */
    suspend fun <T> call(method: String, params: Map<String, JSON> = emptyMap(), type: DeserializationStrategy<T>): T {
        val json = call(method, params) ?: throw Failure.Refused(L.t("vazio"))
        return json.decode(type)
    }

    /** A file of the server's (an artifact, a cited file), signed in with the cookie. */
    suspend fun fetch(path: String): ByteArray {
        val url = base.resolve(path) ?: throw Failure.Offline()
        return withContext(Dispatchers.IO) {
            http.newCall(signed(url).build()).await().use { r ->
                if (r.code != 200) throw if (r.code == 401) Failure.SignedOut() else Failure.Refused("HTTP ${r.code}")
                r.body.bytes()
            }
        }
    }

    /**
     * A file up to the server (POST /upload): for a message it lands in ~/Enviados, where the
     * agents find it. Returns where it landed.
     */
    suspend fun upload(data: ByteArray, name: String, forMessage: Boolean): String =
        upload(data.toRequestBody(OCTET_TYPE), name, forMessage)

    suspend fun uploadStream(name: String, open: () -> java.io.InputStream): String {
        val body = object : RequestBody() {
            override fun contentType() = OCTET_TYPE
            override fun isOneShot() = true
            override fun writeTo(sink: okio.BufferedSink) {
                try {
                    open().source().use { sink.writeAll(it) }
                } catch (e: RuntimeException) {
                    throw IOException(e)
                }
            }
        }
        return upload(body, name, forMessage = true)
    }

    /** The same, from a body that streams (a file too big to hold in memory). */
    suspend fun upload(body: RequestBody, name: String, forMessage: Boolean): String {
        val url = base.newBuilder().addPathSegment("upload").addQueryParameter("name", name)
            .apply { if (forMessage) addQueryParameter("for", "message") }.build()
        val req = signed(url).header("Content-Type", "application/octet-stream").post(body).build()
        return withContext(Dispatchers.IO) {
            uploads.newCall(req).await().use { r ->
                if (r.code == 413) throw Failure.Refused(L.t("O arquivo passa de 1 GB."))
                val path = if (r.code == 200) {
                    val parsed: JSON? = try { JSON.parse(r.body.string()) } catch (e: Exception) { null }
                    (parsed as? JSON.Object)?.value?.get("path")?.plain
                } else null
                path ?: throw Failure.Refused(L.t("Não consegui enviar o arquivo."))
            }
        }
    }

    private fun answer(id: Int, failure: Failure) {
        val d = synchronized(lock) { waiting.remove(id) } ?: return
        d.completeExceptionally(failure)
    }

    private fun signed(url: HttpUrl): HttpRequest.Builder = HttpRequest.Builder().url(url).header("Cookie", "tucano=$token")

    companion object {
        private val JSON_TYPE = "application/json".toMediaType()
        private val OCTET_TYPE = "application/octet-stream".toMediaType()

        /** How long an attempt to open the line waits for the server's answer, in milliseconds. */
        const val OPENING = 15_000L

        /**
         * Coming back to the app: whether the line it had is taken for dead without asking. Away for
         * more than a moment, the system froze it; quiet for longer than the server's beat (25 s), it
         * is dead already. In seconds.
         */
        fun stale(away: Double, quiet: Double): Boolean = away > 5 || quiet > 25
    }
}

/** The same client, with requests that give up after this many seconds without a word. */
internal fun OkHttpClient.within(seconds: Long): OkHttpClient =
    newBuilder().readTimeout(seconds, TimeUnit.SECONDS).writeTimeout(seconds, TimeUnit.SECONDS).build()

/** A call, suspended on instead of blocking a thread; cancelled with the coroutine. */
internal suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
    cont.invokeOnCancellation { cancel() }
    enqueue(object : Callback {
        override fun onResponse(call: Call, response: Response) {
            cont.resume(response) { _, r, _ -> r.close() }
        }

        override fun onFailure(call: Call, e: IOException) {
            cont.resumeWithException(e)
        }
    })
}
