package sh.tucano.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What an agent asks with ask_user, as src/shared/questions.ts reads it. */
class QuestionsTests {
    private val split = Decision("Aprova publicar a divisão?", "single", listOf(DecisionOption("Aprovar divisão"), DecisionOption("Revisar divisão", "Volto pra ajustar")))
    private val channels = Decision("Onde publicar?", "multiple", listOf(DecisionOption("Blog"), DecisionOption("LinkedIn"), DecisionOption("X")))
    private val note = Decision("Algo mais?", "text")

    private fun message(run: String) = JSON.parse("""{"id":"m1","conversationId":"c1","author":{"kind":"agent","id":"a1"},"text":"Pronto.","at":1,"run":$run}""").decode(Message)

    @Test
    fun `reads the decisions, the answers saved so far and whether it was answered in text`() {
        val m = message(
            """{"status":"waiting_input","question":"1. Aprova publicar a divisão? (Aprovar divisão | Revisar divisão)",
               "questions":[{"question":"Aprova publicar a divisão?","kind":"single","options":[{"label":"Aprovar divisão"},{"label":"Revisar divisão","description":"Volto pra ajustar"}]},
                            {"question":"Onde publicar?","kind":"multiple","options":[{"label":"Blog"},{"label":"LinkedIn"},{"label":"X"}]},
                            {"question":"Algo mais?","kind":"text"}],
               "answers":[{"chosen":[0]},null,{"text":"não"}],"answeredInText":true,"askedTo":"p2"}""",
        )
        val run = m.run!!
        assertEquals(listOf(split, channels, note), run.questions)
        assertEquals(listOf(Answer(chosen = listOf(0)), null, Answer(text = "não")), run.answers)
        assertTrue(run.answeredInText)
        assertEquals("p2", run.askedTo)
        assertEquals(run.questions, Decisions.of(run))
    }

    @Test
    fun `a message from before decisions reads as one text decision, and one without a question has none`() {
        val old = message("""{"status":"waiting_input","question":"Qual o prazo?"}""").run!!
        assertTrue(old.questions.isEmpty() && old.answers == null && !old.answeredInText)
        assertEquals(listOf(Decision("Qual o prazo?", "text")), Decisions.of(old))
        assertTrue(Decisions.of(message("""{"status":"done"}""").run).isEmpty())
        assertTrue(Decisions.of(null).isEmpty())
    }

    @Test
    fun `reads leniently what it doesn't expect`() {
        val run = message(
            """{"status":"waiting_input","questions":[{"question":"Qual?","kind":"weird","options":[{"label":"A"}]},{"question":"Sem opções","kind":"single"},{"question":"Escreva","kind":"text","options":[{"label":"ignored"}]}],
               "answers":[{"chosen":["x"]},42,{"skipped":true}]}""",
        ).run!!
        assertEquals("text", run.questions[0].kind) // an unknown kind: a text, its options dropped
        assertTrue(run.questions[0].isText && run.questions[0].options == null)
        assertTrue(run.questions[1].isText) // a choice without options can only be written
        assertNull(run.questions[2].options)
        assertEquals(listOf(Answer(), null, Answer(skipped = true)), run.answers)
    }

    @Test
    fun `the inbox's question carries its decisions and answers`() {
        val inbox = JSON.parse(
            """{"approvals":[],"questions":[{"id":"m1","agentId":"a1","text":"1. Aprova? (Sim | Não)","askedTo":"p1","requestedBy":"p1","state":"open","deadlineAt":0,"createdAt":1,
               "decisions":[{"question":"Aprova?","kind":"single","options":[{"label":"Sim"},{"label":"Não"}]}],"answers":[null]},
               {"id":"m2","agentId":"a1","text":"Qual o prazo?","askedTo":"p1","requestedBy":"p1","state":"open","deadlineAt":0,"createdAt":2}]}""",
        ).decode(Inbox)
        assertEquals(listOf("Sim", "Não"), inbox.questions[0].decisions.single().options?.map { it.label })
        assertEquals(listOf<Answer?>(null), inbox.questions[0].answers)
        assertTrue(inbox.questions[1].decisions.isEmpty() && inbox.questions[1].answers == null)
    }

    @Test
    fun `what counts as answered`() {
        assertFalse(Decisions.isAnswered(null))
        assertFalse(Decisions.isAnswered(Answer()))
        assertFalse(Decisions.isAnswered(Answer(chosen = emptyList())))
        assertTrue(Decisions.isAnswered(Answer(chosen = listOf(1))))
        assertTrue(Decisions.isAnswered(Answer(other = "outra")))
        assertTrue(Decisions.isAnswered(Answer(text = "x")))
        assertTrue(Decisions.isAnswered(Answer(skipped = true)))
        val qs = listOf(split, channels, note)
        assertEquals(0, Decisions.firstUnanswered(qs, null))
        assertEquals(1, Decisions.firstUnanswered(qs, listOf(Answer(chosen = listOf(0)))))
        assertEquals(1, Decisions.firstUnanswered(qs, listOf(Answer(chosen = listOf(0)), null, Answer(text = "x"))))
        assertEquals(-1, Decisions.firstUnanswered(qs, listOf(Answer(chosen = listOf(0)), Answer(skipped = true), Answer(text = "x"))))
    }

    @Test
    fun `a draft becomes an answer as the web's card makes it`() {
        // Text: trimmed, and nothing when blank.
        assertNull(Decisions.draftAnswer(note, AnswerDraft(text = "  ")))
        assertEquals(Answer(text = "sim"), Decisions.draftAnswer(note, AnswerDraft(text = " sim ")))
        // Single: "Something else" wins over a pick.
        assertNull(Decisions.draftAnswer(split, AnswerDraft()))
        assertEquals(Answer(chosen = listOf(1)), Decisions.draftAnswer(split, AnswerDraft(chosen = listOf(1))))
        assertEquals(Answer(other = "depois"), Decisions.draftAnswer(split, AnswerDraft(chosen = listOf(1), other = " depois ")))
        // Multiple: picks sorted, with "Something else" alongside.
        assertNull(Decisions.draftAnswer(channels, AnswerDraft(other = " ")))
        assertEquals(Answer(chosen = listOf(0, 2)), Decisions.draftAnswer(channels, AnswerDraft(chosen = listOf(2, 0))))
        assertEquals(Answer(chosen = listOf(1), other = "Threads"), Decisions.draftAnswer(channels, AnswerDraft(chosen = listOf(1), other = "Threads")))
        assertEquals(Answer(other = "Threads"), Decisions.draftAnswer(channels, AnswerDraft(other = "Threads")))
        assertEquals(AnswerDraft(listOf(1), "x", ""), AnswerDraft.of(Answer(chosen = listOf(1), other = "x")))
    }

    @Test
    fun `an answer in words`() {
        assertEquals("Revisar divisão", Decisions.answerLabel(split, Answer(chosen = listOf(1))))
        assertEquals("Outra coisa: depois", Decisions.answerLabel(split, Answer(other = "depois")))
        assertEquals("Blog, X, Outra coisa: Threads", Decisions.answerLabel(channels, Answer(chosen = listOf(2, 0), other = "Threads")))
        assertEquals("Blog", Decisions.answerLabel(channels, Answer(chosen = listOf(0, 9)))) // an index past the options is left out
        assertEquals("não", Decisions.answerLabel(note, Answer(text = "não")))
        assertEquals("(pulou)", Decisions.answerLabel(split, Answer(skipped = true)))
    }

    @Test
    fun `an answer goes up as the server reads it`() {
        assertEquals("""{"chosen":[0,2],"other":"Threads"}""", Answer(chosen = listOf(0, 2), other = "Threads").json.encode())
        assertEquals("""{"text":"sim"}""", Answer(text = "sim").json.encode())
        assertEquals("""{"skipped":true}""", Answer(skipped = true).json.encode())
    }
}
