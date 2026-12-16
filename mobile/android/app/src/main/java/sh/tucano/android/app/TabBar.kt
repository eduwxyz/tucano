package sh.tucano.android.app

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.rounded.Chat
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.ChatBubbleOutline
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material.icons.outlined.WbSunny
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.Canvas
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.display
import sh.tucano.android.ui.personTint
import sh.tucano.android.ui.t
import sh.tucano.core.Person

/**
 * The app's four places, as the redesign draws them: a dark pill floating over the paper, the place
 * you're in a light capsule inside it. Hoje counts what waits on you; Conversas has a dot when
 * something's unread; Você is your own initial. (TabBar.swift)
 */
@Composable
fun TabBar(store: Store, tab: Int, select: (Int) -> Unit, reselect: (Int) -> Unit) {
    val unread = store.conversations.sumOf { it.unread }
    val waiting = store.waitingCount
    Row(
        Modifier
            .padding(horizontal = 16.dp)
            .shadow(18.dp, CircleShape, ambientColor = Color.Black.copy(alpha = 0.14f), spotColor = Color.Black.copy(alpha = 0.14f))
            .fillMaxWidth()
            .height(66.dp)
            .background(Theme.ink, CircleShape)
            .padding(horizontal = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        fun pick(i: Int) = if (tab == i) reselect(i) else select(i)
        Item(0, tab, t("Hoje"), if (waiting > 0) t("%@, %lld esperando", t("Hoje"), waiting) else t("Hoje"), ::pick, badge = {
            if (waiting > 0) {
                Box(
                    Modifier.offset(x = 14.dp, y = 2.dp).heightIn(min = 18.dp).background(Theme.action, CircleShape).border(2.dp, Theme.ink, CircleShape).padding(horizontal = 5.dp),
                    contentAlignment = Alignment.Center,
                ) { Text("$waiting", style = body(11, FontWeight.Bold), color = Color.White) }
            }
        }) { selected -> Icon(if (selected) Icons.WbSunny else androidx.compose.material.icons.Icons.Outlined.WbSunny, null, modifier = Modifier.size(22.dp)) }
        Item(1, tab, t("Conversas"), if (unread > 0) t("%@, mensagens novas", t("Conversas")) else t("Conversas"), ::pick, badge = {
            if (unread > 0) Box(Modifier.offset(x = 14.dp, y = 6.dp).size(9.dp).background(Theme.accent, CircleShape))
        }) { selected -> Icon(if (selected) Icons.Chat else Icons.ChatBubbleOutline, null, modifier = Modifier.size(21.dp)) }
        Item(2, tab, t("Time"), t("Time"), ::pick) { _ -> TeamGlyph() }
        Item(3, tab, t("Você"), t("Você"), ::pick) { _ -> YouGlyph(store.me) }
    }
}

@Composable
private fun RowScope.Item(
    i: Int,
    tab: Int,
    title: String,
    label: String,
    pick: (Int) -> Unit,
    badge: @Composable () -> Unit = {},
    icon: @Composable (Boolean) -> Unit,
) {
    val selected = tab == i
    val color = if (selected) Theme.ink else Theme.onInk.copy(alpha = 0.74f)
    Box(
        Modifier
            .weight(1f)
            .height(54.dp)
            .clip(CircleShape)
            .background(if (selected) Theme.bg else Color.Transparent)
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, role = Role.Tab) { pick(i) }
            .semantics(mergeDescendants = true) { contentDescription = label; this.selected = selected },
        contentAlignment = Alignment.Center,
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Box(Modifier.height(24.dp), contentAlignment = Alignment.Center) {
                androidx.compose.runtime.CompositionLocalProvider(androidx.compose.material3.LocalContentColor provides color) { icon(selected) }
            }
            Text(title, style = body(11, if (selected) FontWeight.Bold else FontWeight.SemiBold), color = color, maxLines = 1)
        }
        Box(Modifier.align(Alignment.TopCenter)) { badge() }
    }
}

/** The team: two rounded faces side by side over a line (the mockup's glyph). */
@Composable
fun TeamGlyph(size: Dp = 22.dp) {
    val color = androidx.compose.material3.LocalContentColor.current
    Canvas(Modifier.size(size)) {
        val s = this.size.minDimension / 24
        val stroke = Stroke(width = 1.9f * s * 1.2f, cap = StrokeCap.Round)
        drawRoundRect(color, Offset(3 * s, 7 * s), Size(8 * s, 8 * s), CornerRadius(2.5f * s), style = stroke)
        drawRoundRect(color, Offset(13 * s, 7 * s), Size(8 * s, 8 * s), CornerRadius(2.5f * s), style = stroke)
        drawLine(color, Offset(5 * s, 19 * s), Offset(19 * s, 19 * s), strokeWidth = stroke.width, cap = StrokeCap.Round)
    }
}

/** You, on the tab bar: your initial on your color (the same one PersonFace gives you). */
@Composable
fun YouGlyph(person: Person?, size: Dp = 22.dp) {
    val initial = person?.name?.firstOrNull()
    if (initial != null) {
        Box(Modifier.size(size).background(personTint(person.id), CircleShape), contentAlignment = Alignment.Center) {
            Text(initial.uppercase(), style = display((size.value * 0.46f).toInt(), FontWeight.Black), color = Color.White)
        }
    } else {
        Icon(androidx.compose.material.icons.Icons.Rounded.AccountCircle, null, modifier = Modifier.size(size))
    }
}

/**
 * A sentence with names in bold, the way the redesign writes "**Lia** está trabalhando": the bold
 * parts in the text's own color, the rest quieter.
 */
@Composable
fun Emphasized(text: String, color: Color = Theme.text2, strong: Color = Theme.text, style: androidx.compose.ui.text.TextStyle = body(16), modifier: Modifier = Modifier) {
    Text(emphasized(text, strong), style = style, color = color, modifier = modifier)
}

fun emphasized(s: String, strong: Color): AnnotatedString {
    val b = AnnotatedString.Builder()
    var bold = false
    for (part in s.split("**")) {
        if (bold) b.pushStyle(SpanStyle(color = strong, fontWeight = FontWeight.SemiBold))
        b.append(part)
        if (bold) b.pop()
        bold = !bold
    }
    return b.toAnnotatedString()
}

/** A name to put between ** in a sentence, without its own markdown getting in the way. */
val String.markdownSafe: String get() = replace(Regex("""[*_`\[\]]"""), "")
