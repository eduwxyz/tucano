package sh.tucano.android.app

import android.content.Context
import android.os.Build
import android.provider.Settings as AndroidSettings
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.delay
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import sh.tucano.android.ui.t
import sh.tucano.core.Pairing
import java.net.URI
import java.util.UUID

/** A Tucano this phone is paired with. Its token is sealed in the Keystore (Secrets), never here. */
@Serializable
data class Server(val id: String, val originText: String, val pin: String? = null) {
    val origin: URI get() = URI(originText)
    val name: String get() = Pairing.name(origin)
}

/** A computer at home that didn't answer the pairing, even after waiting. */
class HomeUnreachable : Exception() {
    override val message: String
        get() = t("Não achei seu computador. Deixe o celular no mesmo Wi-Fi, com o Tucano aberto no computador, e leia o QR de novo.")
}

/**
 * The servers, kept on this phone: the list in private preferences, each token sealed in the
 * Keystore (this device only, never in a backup). (Servers.swift)
 */
class Servers(private val context: Context) {
    var list by mutableStateOf(listOf<Server>())
        private set

    private val prefs = context.getSharedPreferences("servers", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }

    init {
        val saved = prefs.getString("list", null)?.let { runCatching { json.decodeFromString(ListSerializer(Server.serializer()), it) }.getOrNull() } ?: emptyList()
        list = saved.filter { Secrets.get(context, it.id) != null }
    }

    /** This phone's name, for the server's list of devices ("Pixel 8"). */
    val deviceName: String
        get() = AndroidSettings.Global.getString(context.contentResolver, AndroidSettings.Global.DEVICE_NAME)
            ?: "${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}"

    /**
     * A pairing: a new server, or a new key for one already here. A one-time code is traded at the
     * server first for this phone's own key. Returns the server.
     */
    suspend fun add(pairing: Pairing): Server {
        if (pairing.invite != null) throw Pairing.RedeemError.Said(t("Esse é um convite: entre com o seu nome."))
        val code = pairing.code
        val key = if (code != null) redeem(code, pairing) else (pairing.token ?: "")
        return keep(pairing.origin, key, pairing.pin)
    }

    /** The code traded. A computer at home is tried again for a while: the first request may wait on the network. */
    private suspend fun redeem(code: String, pairing: Pairing): String {
        val until = System.currentTimeMillis() + if (pairing.pin == null) 0 else 20_000
        while (true) {
            try {
                return Pairing.redeem(pairing.origin, code, deviceName, pin = pairing.pin)
            } catch (e: Pairing.RedeemError.Unreachable) {
                if (pairing.pin == null) throw e
                if (System.currentTimeMillis() > until) throw HomeUnreachable()
                delay(1500)
            }
        }
    }

    /**
     * A key for a server, kept. A computer at home is known by its certificate too: when its address
     * changed, the QR read again updates the one here instead of adding a second.
     */
    fun keep(origin: URI, key: String, pin: String? = null): Server {
        val known = list.firstOrNull { it.origin == origin } ?: pin?.let { p -> list.firstOrNull { it.pin == p } }
        val server = Server(known?.id ?: UUID.randomUUID().toString(), origin.toString(), pin)
        Secrets.set(context, server.id, key)
        list = list.filter { it.id != server.id } + server
        save()
        return server
    }

    fun token(server: Server): String? = Secrets.get(context, server.id)

    /** Forgetting one: its token, and its page's cookies (WebView). */
    fun forget(server: Server) {
        Secrets.delete(context, server.id)
        runCatching { sh.tucano.android.screens.forgetServerPage(server) }
        list = list.filter { it.id != server.id }
        save()
    }

    private fun save() {
        prefs.edit().putString("list", json.encodeToString(ListSerializer(Server.serializer()), list)).commit()
    }
}

/** What the person reads when the code didn't work. */
val Pairing.RedeemError.words: String
    get() = when (this) {
        is Pairing.RedeemError.Refused -> t("Esse código já foi usado ou passou do prazo. Gere outro no seu Tucano e tente de novo.") + "\n\n" + Help.whereToConnect
        is Pairing.RedeemError.Unreachable -> t("Não consegui falar com o seu Tucano. Confira a internet e tente de novo.")
        is Pairing.RedeemError.Said -> why
        else -> message ?: ""
    }
