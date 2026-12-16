package sh.tucano.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** The server's stream. */
class WireTests {
    @Test
    fun `joins lines into events, as the server writes them`() {
        val p = SSEParser()
        assertNull(p.feed("event: hello"))
        assertNull(p.feed("data: 9f0c-client"))
        val hello = p.feed("")
        assertTrue(hello?.event == "hello" && hello.data == "9f0c-client")
        assertNull(p.feed(": a comment the server used to send"))
        assertNull(p.feed(""))
        p.feed("data: {\"id\":1}")
        assertEquals("message", p.feed("")?.event)
    }

    @Test
    fun `reads a response, an error, an event and a notification`() {
        (Incoming.parse("hello", "abc") as? Incoming.Hello)?.let { assertEquals("abc", it.client) } ?: fail("hello")
        if (Incoming.parse("ping", "") != Incoming.Ping) fail("ping")
        (Incoming.parse("message", """{"id":7,"result":{"ok":true}}""") as? Incoming.Response)?.let {
            assertTrue(it.id == 7 && it.error == null && it.result == JSON.Object(mapOf("ok" to JSON.Bool(true))))
        } ?: fail("response")
        (Incoming.parse("message", """{"id":8,"error":"Não pode"}""") as? Incoming.Response)?.let { assertEquals("Não pode", it.error) } ?: fail("error")
        val msg = """{"event":{"type":"message","message":{"id":"m1","conversationId":"c1","author":{"kind":"agent","id":"a1"},"text":"Oi","at":1700000000000,"run":{"status":"working","steps":[{"id":"s1","label":"Pensou","status":"running"}]},"newField":42}}}"""
        ((Incoming.parse("message", msg) as? Incoming.Event)?.event as? Event.Message)?.message?.let { m ->
            assertTrue(m.author == Author.Agent("a1") && m.text == "Oi" && m.run?.isWorking == true && m.run.steps.first().label == "Pensou")
        } ?: fail("message event")
        ((Incoming.parse("message", """{"event":{"type":"delta","id":"m1","text":" mundo"}}""") as? Incoming.Event)?.event as? Event.Delta)?.let {
            assertTrue(it.id == "m1" && it.text == " mundo")
        } ?: fail("delta")
        (Incoming.parse("message", """{"notify":{"title":"Leo terminou","body":"ok","conversationId":"c1"}}""") as? Incoming.Notify)?.let {
            assertTrue(it.title == "Leo terminou" && it.body == "ok" && it.conversationId == "c1")
        } ?: fail("notify")
        ((Incoming.parse("message", """{"event":{"type":"something_new","x":1}}""") as? Incoming.Event)?.event as? Event.Other)?.let {
            assertEquals("something_new", it.type)
        } ?: fail("other")
        assertNull(Incoming.parse("message", "not json"))
    }

    @Test
    fun `reads an approval's arguments as words`() {
        val a = JSON.parse("""{"id":"p","tool":"mcp__gmail__sendEmail","args":{"to":"a@b.com","cc":["x","y"],"n":3,"draft":false},"highRisk":true,"state":"pending"}""").decode(Approval)
        assertTrue(a.toolWords == "send email" && a.highRisk && a.isPending)
        assertTrue(a.args["cc"]?.plain == "x, y" && a.args["n"]?.plain == "3" && a.args["draft"]?.plain == "não")
    }
}

/** Replies and pages, as blocks. */
class MarkdownTests {
    @Test
    fun `headings, lists, quotes, code and tables`() {
        val md = "# Título\n\nUm **parágrafo**\nem duas linhas.\n\n- um\n- dois\n1. primeiro\n> citação\n\n```swift\nlet x = 1\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n---"
        assertEquals(
            listOf(
                Block.Heading(1, "Título"),
                Block.Paragraph("Um **parágrafo**\nem duas linhas."),
                Block.Bullet("um", null), Block.Bullet("dois", null), Block.Bullet("primeiro", 1),
                Block.Quote("citação"),
                Block.Code("let x = 1", "swift"),
                Block.Table(listOf(listOf("a", "b"), listOf("1", "2"))),
                Block.Rule,
            ),
            Markdown.blocks(md),
        )
    }

    @Test
    fun `wiki links become links the app opens`() {
        assertEquals(
            "Fale com [Rogério](tucano-wiki:Rog%C3%A9rio) da [Alpha](tucano-wiki:Construtora%20Alpha).",
            Markdown.wikiLinks("Fale com [[Rogério]] da [[Construtora Alpha|Alpha]]."),
        )
    }
}
