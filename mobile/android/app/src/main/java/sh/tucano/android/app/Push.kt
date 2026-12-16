package sh.tucano.android.app

import android.content.Context
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/** Android displays FCM alerts in the background. In front, the live connection already
 * supplies them for the current server (including which conversation to keep quiet). */
class Push : FirebaseMessagingService() {
    override fun onNewToken(token: String) { refreshed.value = token }

    override fun onMessageReceived(message: RemoteMessage) {
        val server = message.data["server"] ?: return
        if (server == liveServer) return
        val alert = message.notification ?: return
        Notifications.post(this, server, alert.title.orEmpty(), alert.body.orEmpty(), message.data["conversation"], null, true)
    }

    companion object {
        @Volatile var liveServer: String? = null
        val refreshed = MutableStateFlow<String?>(null)
        private val client = OkHttpClient.Builder().callTimeout(12, TimeUnit.SECONDS).followRedirects(false).build()

        suspend fun token(context: Context): String? {
            if (!Notifications.allowed(context) || !NotificationManagerCompat.from(context).areNotificationsEnabled()) return null
            if (FirebaseApp.getApps(context).isEmpty()) return null
            Notifications.channel(context)
            return FirebaseMessaging.getInstance().token.await()
        }

        /** Only the sealed handle is passed to the paired Tucano. */
        suspend fun handle(token: String): String = withContext(Dispatchers.IO) {
            val body = JSONObject().put("platform", "android").put("token", token).toString()
            val request = Request.Builder().url("https://tucano.sh/api/push/register")
                .post(body.toRequestBody("application/json".toMediaType())).build()
            client.newCall(request).execute().use { response ->
                check(response.isSuccessful)
                JSONObject(response.body.string()).getString("handle").also { check(it.isNotBlank()) }
            }
        }
    }
}
