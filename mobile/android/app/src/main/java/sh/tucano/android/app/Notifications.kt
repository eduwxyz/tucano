package sh.tucano.android.app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import sh.tucano.android.MainActivity
import sh.tucano.android.R
import sh.tucano.android.ui.t

/**
 * The notifications a Tucano's line brings while the app is open or just put away: what an agent
 * finished, what it asks. A tap opens its conversation, on its Tucano. (Push.kt handles FCM.)
 */
object Notifications {
    private const val CHANNEL = "agents"

    /** A tapped notification: the Tucano it came from (its id here) and the conversation. */
    data class Opening(val server: String, val conversation: String?)

    var opening by mutableStateOf<Opening?>(null)

    fun allowed(context: Context): Boolean =
        Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    fun channel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        if (manager.getNotificationChannel(CHANNEL) == null) {
            manager.createNotificationChannel(NotificationChannel(CHANNEL, t("Agentes"), NotificationManager.IMPORTANCE_HIGH))
        }
    }

    /** Posts one, unless it's about the conversation on screen with the app open. */
    fun post(context: Context, server: String, title: String, body: String, conversationId: String?, open: String?, foreground: Boolean) {
        if (foreground && conversationId != null && conversationId == open) return
        // Only once the person said yes (from the card on Hoje): asking out of nowhere is worse.
        if (!allowed(context)) return
        channel(context)
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra("server", server)
            conversationId?.let { putExtra("conversation", it) }
        }
        val id = (server + "|" + (conversationId ?: title)).hashCode()
        val tap = PendingIntent.getActivity(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(tap)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(id, n)
        } catch (_: SecurityException) {
            // Permission was withdrawn after the check above.
        }
    }

    /** From the intent a tap opened: which Tucano, which conversation. */
    fun take(intent: Intent?) {
        val server = intent?.getStringExtra("server") ?: return
        opening = Opening(server, intent.getStringExtra("conversation"))
        intent.removeExtra("server")
    }
}
