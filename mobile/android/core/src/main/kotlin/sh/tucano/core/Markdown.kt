package sh.tucano.core

/**
 * An agent's reply or a wiki page, in the blocks the app draws: headings, paragraphs, lists,
 * quotes, code and tables. Inline marks (bold, links, `code`) stay in the text, for the app to draw.
 */
sealed class Block {
    data class Heading(val level: Int, val text: String) : Block()
    data class Paragraph(val text: String) : Block()
    data class Bullet(val text: String, val number: Int?) : Block() // number: an ordered list's
    data class Quote(val text: String) : Block()
    data class Code(val text: String, val language: String) : Block()
    data class Table(val rows: List<List<String>>) : Block()
    data object Rule : Block()
}

object Markdown {
    private val HEADING = Regex("^#{1,6} ")
    private val RULE = Regex("^(-{3,}|\\*{3,}|_{3,})$")
    private val BULLET = Regex("^[-*+] ")
    private val NUMBERED = Regex("^\\d{1,3}[.)] ")
    private val SEPARATOR = Regex("^:?-{2,}:?$")
    private val WIKI_LINK = Regex("\\[\\[([^\\]|]+)(?:\\|([^\\]]+))?\\]\\]")

    fun blocks(source: String): List<Block> {
        val out = mutableListOf<Block>()
        val paragraph = mutableListOf<String>()
        var code: MutableList<String>? = null
        var lang = ""
        val table = mutableListOf<List<String>>()
        fun flush() {
            if (paragraph.isNotEmpty()) { out.add(Block.Paragraph(paragraph.joinToString("\n"))); paragraph.clear() }
            if (table.isNotEmpty()) { out.add(Block.Table(table.toList())); table.clear() }
        }
        for (raw in source.replace("\r\n", "\n").split("\n")) {
            val line = raw.trimSpaces()
            if (line.startsWith("```")) {
                val c = code
                if (c != null) { out.add(Block.Code(c.joinToString("\n"), lang)); code = null }
                else { flush(); code = mutableListOf(); lang = line.drop(3).trimSpaces() }
                continue
            }
            code?.let { it.add(raw); continue }
            if (line.isEmpty()) { flush(); continue }
            if (line.startsWith("|") && line.endsWith("|")) {
                if (paragraph.isNotEmpty()) { out.add(Block.Paragraph(paragraph.joinToString("\n"))); paragraph.clear() }
                val cells = line.drop(1).dropLast(1).split("|").map { it.trimSpaces() }
                if (!cells.all { SEPARATOR.containsMatchIn(it) }) table.add(cells)
                continue
            }
            if (table.isNotEmpty()) flush()
            HEADING.find(line)?.let { m ->
                flush(); out.add(Block.Heading(m.value.length - 1, line.substring(m.value.length))); continue
            }
            if (RULE.containsMatchIn(line)) { flush(); out.add(Block.Rule); continue }
            BULLET.find(line)?.let { m ->
                flush(); out.add(Block.Bullet(line.substring(m.value.length), null)); continue
            }
            NUMBERED.find(line)?.let { m ->
                flush(); out.add(Block.Bullet(line.substring(m.value.length), m.value.dropLast(2).toIntOrNull() ?: 1)); continue
            }
            if (line.startsWith(">")) {
                flush(); out.add(Block.Quote(line.drop(1).trimSpaces())); continue
            }
            paragraph.add(line)
        }
        code?.let { out.add(Block.Code(it.joinToString("\n"), lang)) }
        flush()
        return out
    }

    /** [[Page]] and [[Page|what it says]] become links the app opens in the wiki. */
    fun wikiLinks(text: String): String = WIKI_LINK.replace(text) { m ->
        val title = m.groupValues[1].trimSpaces()
        val label = m.groups[2]?.value ?: title
        val target = percentEncode(title, ::isUrlPathAllowed)
        "[$label](tucano-wiki:$target)"
    }
}

/** Without the spaces and tabs around it (Foundation's .whitespaces: not newlines). */
internal fun String.trimSpaces(): String = trim { it == '\t' || Character.getType(it) == Character.SPACE_SEPARATOR.toInt() }
