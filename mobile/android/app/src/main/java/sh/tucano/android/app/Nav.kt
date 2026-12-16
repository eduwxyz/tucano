package sh.tucano.android.app

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.snapshots.SnapshotStateList

/** Where a tap goes, inside a tab. (Route in Screens.swift) */
sealed class Route {
    data class Chat(val id: String) : Route()
    data class Thread(val conversationId: String, val rootId: String) : Route() // a channel's thread: the conversation, its first message
    data class Agent(val id: String) : Route()
    data class Wiki(val title: String) : Route()
    data class WikiChange(val id: String) : Route()
    data class WikiHistory(val title: String) : Route()
    data class Connector(val id: String) : Route()
    data class Skill(val id: String) : Route()
    data object Org : Route() // who answers to whom
    data object Routines : Route()
    data object Memory : Route()
    data object Approvals : Route()
    data object Connectors : Route()
    data object WikiChanges : Route()
    data object Skills : Route()
    data object Settings : Route()
    data object Inbox : Route()
    data object Usage : Route()
    data object WikiReview : Route()
    data object WikiSources : Route()
    data object WikiSchema : Route()
    data object Advanced : Route()
    data object People : Route()
    data object Autonomy : Route()
    data class ActionRules(val agentId: String?) : Route()
    data class Browser(val agentId: String) : Route()

    /** A conversation or a thread: their own bottom (the composer), no tab bar. */
    val isConversation: Boolean get() = this is Chat || this is Thread
}

/** One screen in a tab's stack: the route and an id of its own, so its state is kept while it's under another. */
data class Entry(val id: Long, val route: Route)

/**
 * The four places (Hoje, Conversas, Time, Você), each its own stack of screens, all kept (where you
 * were stays) and only the current one shown: the iPhone's Root, with Android's back.
 */
class Nav {
    var tab by mutableIntStateOf(0)
    val stacks: List<SnapshotStateList<Entry>> = List(4) { mutableStateListOf() }
    private var next = 1L

    val current: SnapshotStateList<Entry> get() = stacks[tab]

    /** A screen, on a tab: one already in its stack is gone back to, not opened twice. */
    fun open(route: Route, tab: Int = this.tab) {
        val stack = stacks[tab]
        val k = stack.indexOfLast { it.route == route }
        if (k >= 0) {
            while (stack.size > k + 1) stack.removeAt(stack.lastIndex)
        } else {
            stack.add(Entry(next++, route))
        }
    }

    /** Back one screen in the tab shown; false when it's already at its top. */
    fun back(): Boolean {
        val stack = current
        if (stack.isEmpty()) return false
        stack.removeAt(stack.lastIndex)
        return true
    }

    /** A tab's top: its own first screen. */
    fun top(tab: Int) { stacks[tab].clear() }

    /** Only this, on that tab (a notification's conversation). */
    fun only(route: Route, tab: Int) {
        val stack = stacks[tab]
        if (stack.lastOrNull()?.route == route) return
        stack.clear()
        stack.add(Entry(next++, route))
    }
}

/** The navigation of the tabs, for any screen to go back or open another. */
val LocalNav = staticCompositionLocalOf<Nav> { error("no Nav") }

/** The tab a view is in is the one on screen (the others stay alive, hidden). */
val LocalTabShown = staticCompositionLocalOf { true }

