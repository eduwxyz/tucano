package sh.tucano.android.ui

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import sh.tucano.android.R
import sh.tucano.core.Agent
import sh.tucano.core.Block
import sh.tucano.core.Markdown
import sh.tucano.core.Person

/**
 * Where a link tapped in a reply or a page goes: the Root decides (a wiki page in this tab, a page
 * of the server's in the app, the rest to the browser). The iPhone's `openURL` environment.
 */
val LocalOpenUrl = compositionLocalOf<(String) -> Unit> { {} }

/** An agent's color as #rrggbb, its own or one of the eight. */
val Agent.hex: String get() = customColor?.takeIf { it.startsWith("#") && it.length == 7 } ?: Theme.hex(color)

/**
 * An agent's face: the Tuca's toucan, its picture, its drawn character on a wash of its color, or
 * Tucano's own face (two eyes on its color). While it works, the character thinks and a ring turns.
 */
@Composable
fun AgentFace(agent: Agent?, size: Dp = 36.dp, working: Boolean = false, modifier: Modifier = Modifier) {
    val tint = Theme.agent(agent?.color ?: "graphite", agent?.customColor)
    val corner = RoundedCornerShape(size * 0.3f)
    val label = agent?.name ?: t("Agente")
    Box(modifier.size(size).semantics { contentDescription = label }) {
        Box(Modifier.fillMaxSize().clip(corner)) {
            val picture = remember(agent?.picture) { agent?.picture?.let { decodePicture(it) } }
            when {
                agent?.kind == "tuca" -> Image(painterResource(R.drawable.toucan), null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize().scale(1.24f))
                picture != null -> Image(picture, null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                agent?.avatar != null -> {
                    Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(tint.copy(alpha = 0.30f), tint.copy(alpha = 0.10f)))))
                    DrawnAgent(agent, live = working && size >= 28.dp, mood = if (working) "thinking" else "idle", modifier = Modifier.fillMaxSize().padding(size * 0.09f))
                }
                else -> {
                    Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(tint, tint.copy(alpha = 0.78f)))), contentAlignment = Alignment.Center) {
                        Row(Modifier.offset(y = -size * 0.04f), horizontalArrangement = Arrangement.spacedBy(size * 0.16f)) {
                            repeat(2) { Box(Modifier.width(size * 0.13f).height(size * 0.22f).background(Color.White, RoundedCornerShape(size * 0.06f))) }
                        }
                    }
                }
            }
        }
        if (working) WorkingRing(color = tint, corner = size * 0.36f, modifier = Modifier.align(Alignment.Center).requiredSize(size + 8.dp))
    }
}

private fun decodePicture(dataUrl: String) = runCatching {
    val comma = dataUrl.indexOf(',')
    val bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT)
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
}.getOrNull()

/** Several faces, overlapping, as a group shows: a channel's members. */
@Composable
fun FaceStack(agents: List<Agent>, size: Dp = 26.dp, max: Int = 3, ring: Color = Theme.panel) {
    Row(horizontalArrangement = Arrangement.spacedBy(-size * 0.38f)) {
        agents.take(max).forEach { a ->
            Box(Modifier.border(2.dp, ring, RoundedCornerShape(size * 0.3f + 1.dp)).padding(1.dp)) { AgentFace(a, size) }
        }
        if (agents.size > max) {
            Box(Modifier.size(size).background(Theme.border, RoundedCornerShape(size * 0.3f)).border(2.dp, ring, RoundedCornerShape(size * 0.3f)), contentAlignment = Alignment.Center) {
                Text("+${agents.size - max}", style = body((size.value * 0.36f).toInt(), FontWeight.Bold), color = Theme.text2)
            }
        }
    }
}

/** A channel's face: two of its agents, one over the other's corner; "#" when it has none. */
@Composable
fun GroupFace(agents: List<Agent>, size: Dp = 52.dp, working: Boolean = false, ring: Color = Theme.bg) {
    val small = size * 0.65f
    val label = agents.take(3).joinToString(", ") { it.name }
    Box(Modifier.size(size).semantics { contentDescription = label }) {
        when {
            agents.size >= 2 -> {
                AgentFace(agents[0], small, modifier = Modifier.align(Alignment.TopStart))
                Box(Modifier.align(Alignment.BottomEnd).border(3.dp, ring, RoundedCornerShape(small * 0.3f + 3.dp)).padding(3.dp)) { AgentFace(agents[1], small) }
            }
            agents.size == 1 -> AgentFace(agents[0], size)
            else -> Box(Modifier.fillMaxSize().background(Theme.chip, RoundedCornerShape(size * 0.34f)), contentAlignment = Alignment.Center) {
                Text("#", style = body((size.value * 0.45f).toInt(), FontWeight.Bold), color = Theme.text2)
            }
        }
        if (working) WorkingRing(corner = size * 0.4f, modifier = Modifier.align(Alignment.Center).requiredSize(size + 8.dp))
    }
}

/** A person: their initials on their color, the same color on every phone. */
@Composable
fun PersonFace(person: Person?, size: Dp = 36.dp) {
    val words = (person?.name ?: "?").split(" ").filter { it.isNotEmpty() }
    val initials = words.take(2).mapNotNull { it.firstOrNull()?.toString() }.joinToString("").uppercase().ifEmpty { "?" }
    val tint = personTint(person?.id)
    val label = person?.name ?: t("Alguém")
    Box(
        Modifier.size(size).clip(CircleShape).background(Brush.linearGradient(listOf(tint, tint.copy(alpha = 0.75f)))).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        Text(initials, style = display((size.value * 0.4f).toInt(), FontWeight.Bold), color = Color.White)
    }
}

/** A person's color: the same on every phone (as PersonFace and YouGlyph pick it). */
fun personTint(id: String?): Color {
    val palette = longArrayOf(0x3B9EEA, 0x5B6CF0, 0x8B5CF6, 0xE5557A, 0xD08A08, 0x22A35A, 0x14A3A3, 0x5D6470)
    var n = 7u
    for (ch in (id ?: "")) n = n * 31u + ch.code.toUInt()
    return Color(palette[(n % palette.size.toUInt()).toInt()] or 0xFF000000)
}

/** A reply or a page, in blocks: headings, lists, quotes, code, tables. [[Wiki]] links open the wiki. */
@Composable
fun MarkdownView(text: String, size: Int = 16, color: Color = Theme.text, links: Color = Theme.accent, modifier: Modifier = Modifier) {
    val blocks = remember(text) { Markdown.blocks(text) }
    val open = LocalOpenUrl.current
    SelectionContainer(modifier) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            for (block in blocks) {
                when (block) {
                    is Block.Heading -> Text(inline(block.text, links, open), style = body(size + if (block.level == 1) 6 else if (block.level == 2) 3 else 1, FontWeight.Bold), color = color, modifier = Modifier.padding(top = 4.dp))
                    is Block.Paragraph -> Text(inline(block.text, links, open), style = body(size, lineHeight = (size + 7).sp), color = color)
                    is Block.Bullet -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(block.number?.let { "$it." } ?: "•", style = body(size), color = Theme.text3)
                        Text(inline(block.text, links, open), style = body(size, lineHeight = (size + 7).sp), color = color)
                    }
                    is Block.Quote -> Row {
                        Box(Modifier.width(3.dp).height((size * 1.4f).dp).background(Theme.border, CircleShape))
                        Text(inline(block.text, links, open), style = body(size), color = Theme.text2, modifier = Modifier.padding(start = 12.dp))
                    }
                    is Block.Code -> Box(Modifier.fillMaxWidth().background(Theme.bg, RoundedCornerShape(12.dp)).horizontalScroll(rememberScrollState())) {
                        Text(block.text, style = body(size - 3).copy(fontFamily = FontFamily.Monospace), color = color, modifier = Modifier.padding(12.dp))
                    }
                    is Block.Table -> Box(Modifier.background(Theme.bg, RoundedCornerShape(12.dp)).horizontalScroll(rememberScrollState())) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            val columns = block.rows.maxOfOrNull { it.size } ?: 0
                            block.rows.forEachIndexed { i, row ->
                                Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                                    for (c in 0 until columns) {
                                        Text(inline(row.getOrElse(c) { "" }, links, open), style = body(size - 2, if (i == 0) FontWeight.SemiBold else FontWeight.Normal), color = color, modifier = Modifier.width(140.dp))
                                    }
                                }
                                if (i == 0) HorizontalDivider(color = Theme.border, modifier = Modifier.width((156 * columns).dp))
                            }
                        }
                    }
                    Block.Rule -> HorizontalDivider(color = Theme.border)
                }
            }
        }
    }
}

/** The inline marks of Markdown (bold, italic, `code`, links, ~~strike~~), drawn; [[Wiki]] links too. */
fun inline(source: String, links: Color, open: (String) -> Unit): AnnotatedString {
    val text = Markdown.wikiLinks(source)
    return buildAnnotatedString { inlineInto(this, text, links, open) }
}

private val autolink = Regex("""https?://[^\s<>()\[\]]+""")

private fun inlineInto(b: AnnotatedString.Builder, s: String, links: Color, open: (String) -> Unit, inLink: Boolean = false) {
    var i = 0
    val plain = StringBuilder()
    fun flush() { if (plain.isNotEmpty()) { b.append(plain.toString()); plain.clear() } }
    fun link(label: String, url: String, marked: Boolean = true) {
        flush()
        b.withLink(LinkAnnotation.Clickable(url, TextLinkStyles(SpanStyle(color = links, textDecoration = TextDecoration.Underline))) { open(url) }) {
            // A bare address is its own label: drawn as it is (read again, it'd be a link inside a link, forever).
            if (marked) inlineInto(this, label, links, open, inLink = true) else append(label)
        }
    }
    while (i < s.length) {
        val rest = s.substring(i)
        when {
            rest.startsWith("\\") && rest.length > 1 -> { plain.append(rest[1]); i += 2 }
            rest.startsWith("**") || rest.startsWith("__") -> {
                val mark = rest.take(2)
                val end = s.indexOf(mark, i + 2)
                if (end > i + 2) { flush(); b.withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { inlineInto(this, s.substring(i + 2, end), links, open) }; i = end + 2 } else { plain.append(mark); i += 2 }
            }
            rest.startsWith("~~") -> {
                val end = s.indexOf("~~", i + 2)
                if (end > i + 2) { flush(); b.withStyle(SpanStyle(textDecoration = TextDecoration.LineThrough)) { inlineInto(this, s.substring(i + 2, end), links, open) }; i = end + 2 } else { plain.append("~~"); i += 2 }
            }
            rest.startsWith("`") -> {
                val end = s.indexOf('`', i + 1)
                if (end > i) { flush(); b.withStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = Color(0x22888888))) { append(s.substring(i + 1, end)) }; i = end + 1 } else { plain.append('`'); i++ }
            }
            (rest.startsWith("*") || rest.startsWith("_")) && rest.length > 1 && !rest[1].isWhitespace() -> {
                val mark = rest[0]
                val end = s.indexOf(mark, i + 1)
                val wordEdge = mark == '*' || (i == 0 || !s[i - 1].isLetterOrDigit())
                if (end > i + 1 && wordEdge && !s[end - 1].isWhitespace()) { flush(); b.withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { inlineInto(this, s.substring(i + 1, end), links, open) }; i = end + 1 } else { plain.append(mark); i++ }
            }
            rest.startsWith("[") && !inLink -> {
                val close = matching(s, i)
                if (close > 0 && close + 1 < s.length && s[close + 1] == '(') {
                    val paren = s.indexOf(')', close + 2)
                    if (paren > 0) { link(s.substring(i + 1, close), s.substring(close + 2, paren).trim().substringBefore(' ')); i = paren + 1 } else { plain.append('['); i++ }
                } else { plain.append('['); i++ }
            }
            rest.startsWith("http") && !inLink && (i == 0 || !s[i - 1].isLetterOrDigit()) -> {
                val m = autolink.matchAt(s, i)
                if (m != null) { val url = m.value.trimEnd('.', ',', ';', ':', '!', '?'); link(url, url, marked = false); i += url.length } else { plain.append(s[i]); i++ }
            }
            else -> { plain.append(s[i]); i++ }
        }
    }
    flush()
}

private fun matching(s: String, open: Int): Int {
    var depth = 0
    for (j in open until s.length) {
        if (s[j] == '[') depth++
        if (s[j] == ']') { depth--; if (depth == 0) return j }
    }
    return -1
}
