package sh.tucano.android.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import sh.tucano.android.ui.LocalOpenUrl
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.inline
import sh.tucano.core.Block
import sh.tucano.core.Markdown

/**
 * A message's words in a bubble: the same blocks MarkdownView draws, without its text selection, so
 * a long press opens the message's menu (Copiar, Guardar na wiki, Denunciar) as on the iPhone,
 * instead of selecting a word. Links still open with a tap.
 */
@Composable
internal fun TalkText(text: String, size: Int = 16, color: Color = Theme.text, links: Color = Theme.accent, quote: Color = Theme.text2, modifier: Modifier = Modifier) {
    val blocks = remember(text) { Markdown.blocks(text) }
    val open = LocalOpenUrl.current
    Column(modifier, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        for (block in blocks) {
            when (block) {
                is Block.Heading -> Text(inline(block.text, links, open), style = body(size + if (block.level == 1) 6 else if (block.level == 2) 3 else 1, FontWeight.Bold), color = color, modifier = Modifier.padding(top = 4.dp))
                is Block.Paragraph -> Text(inline(block.text, links, open), style = body(size, lineHeight = (size + 7).sp), color = color)
                is Block.Bullet -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(block.number?.let { "$it." } ?: "•", style = body(size), color = color.copy(alpha = 0.6f))
                    Text(inline(block.text, links, open), style = body(size, lineHeight = (size + 7).sp), color = color)
                }
                is Block.Quote -> Row {
                    Box(Modifier.width(3.dp).height((size * 1.4f).dp).background(Theme.border, CircleShape))
                    Text(inline(block.text, links, open), style = body(size), color = quote, modifier = Modifier.padding(start = 12.dp))
                }
                is Block.Code -> Box(Modifier.fillMaxWidth().background(Theme.bg.copy(alpha = 0.6f), RoundedCornerShape(12.dp)).horizontalScroll(rememberScrollState())) {
                    Text(block.text, style = body(size - 3).copy(fontFamily = FontFamily.Monospace), color = color, modifier = Modifier.padding(12.dp))
                }
                is Block.Table -> Box(Modifier.background(Theme.bg.copy(alpha = 0.6f), RoundedCornerShape(12.dp)).horizontalScroll(rememberScrollState())) {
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
