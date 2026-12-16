package sh.tucano.android

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import sh.tucano.android.app.Links
import sh.tucano.android.app.Notifications
import sh.tucano.android.app.Servers
import sh.tucano.android.screens.Home
import sh.tucano.android.ui.L10n
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.TucanoTheme

/**
 * The app: Home takes it from here (the Tucano, the list to pick one, or how to connect one).
 * Every way in arrives there too: a tucano:// link, a tapped notification. (TucanoApp.swift)
 */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        L10n.load(this)
        sh.tucano.core.L.translate = { L10n.text(it, emptyArray()) } // what the core says (an answer's "Outra coisa"), in the app's language
        val servers = Servers(applicationContext)
        if (BuildConfig.DEBUG) {
            // Development only (never in a release build): pairs from an extra at launch, so the
            // emulator can be tested without the camera (adb shell am start … --es pair '<link>').
            intent?.getStringExtra("pair")?.let { Links.debugPair = it }
            // A problem to show (the banner over sheets) and a notification tapped, a few seconds in.
            intent?.getStringExtra("problem")?.let { Links.debugProblem = it }
            intent?.getStringExtra("notify")?.let { Links.debugNotify = it }
        }
        take(intent)
        setContent {
            val prefs = remember { getSharedPreferences("app", MODE_PRIVATE) }
            var appearance by remember { mutableStateOf(prefs.getString("appearance", "system") ?: "system") }
            Links.setAppearance = { appearance = it; prefs.edit().putString("appearance", it).apply() }
            Links.appearance = appearance
            TucanoTheme(appearance) {
                // On a tablet the app is a column in the middle: lines as long as on a phone, easy to read.
                Box(Modifier.fillMaxSize().background(Theme.bg), contentAlignment = Alignment.TopCenter) {
                    Box(Modifier.widthIn(max = 760.dp).fillMaxSize()) { Home(servers) }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        take(intent)
    }

    private fun take(intent: Intent?) {
        Notifications.take(intent)
        intent?.data?.toString()?.let { Links.arrived = it }
    }
}
