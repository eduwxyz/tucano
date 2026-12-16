package sh.tucano.android.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.automirrored.rounded.MenuBook
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Route
import sh.tucano.android.ui.Empty
import sh.tucano.android.ui.t

// What the Time tab shows from other parts of the app (the wiki is Wiki.kt's; the first agent, StartFirstAgent.kt's).

/** The Wiki part of the Time tab: WikiScreen(embedded: true) on the iPhone. */
@Composable
internal fun TeamWikiPart() { WikiScreen(embedded = true) }

/** The round "+" of the Wiki part: WikiAddMenu on the iPhone. */
@Composable
internal fun TeamWikiAdd() { WikiAddMenu() }

/** The Tuca making a new agent with you: FirstAgentFlow, over everything (fullScreenCover on the iPhone). */
@Composable
internal fun TeamMeeting(done: () -> Unit) {
    androidx.compose.ui.window.Dialog(onDismissRequest = done, properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Box(Modifier.fillMaxSize().background(sh.tucano.android.ui.Theme.bg)) { FirstAgentFlow(done) }
    }
}
