package sh.tucano.core

// What an agent asks with ask_user (src/shared/questions.ts): one to four decisions, each a single
// choice, a multiple choice or a free text. The answers are kept on the asking message, one per
// decision, and go to the agent as the person's next message once sent.

data class DecisionOption(val label: String, val description: String? = null) {
    companion object : Decodable<DecisionOption> {
        override fun decode(json: JSON): DecisionOption {
            val c = json.keyed()
            return DecisionOption(c.str("label", ""), c.str("description")?.takeIf { it.isNotEmpty() })
        }
    }
}

data class Decision(
    val question: String,
    val kind: String = TEXT, // single | multiple | text
    val options: List<DecisionOption>? = null,
) {
    val isText: Boolean get() = kind == TEXT || options.isNullOrEmpty()
    val isMultiple: Boolean get() = kind == MULTIPLE && !isText

    /** Only a message from before the length limit has a question this long: it reads as text, not as a title. */
    val isLong: Boolean get() = question.length > Decisions.MAX_QUESTION_LENGTH || question.contains('\n')

    companion object : Decodable<Decision> {
        const val SINGLE = "single"
        const val MULTIPLE = "multiple"
        const val TEXT = "text"

        override fun decode(json: JSON): Decision {
            val c = json.keyed()
            val kind = c.str("kind", TEXT).takeIf { it in listOf(SINGLE, MULTIPLE, TEXT) } ?: TEXT
            val options = c.maybe("options", DecisionOption.list)?.filter { it.label.isNotEmpty() }?.takeIf { it.isNotEmpty() }
            return Decision(c.str("question", ""), if (options == null) TEXT else kind, if (kind == TEXT) null else options)
        }
    }
}

/** One decision's answer: options picked (by index), "Something else", a text, or skipped. */
data class Answer(
    val chosen: List<Int>? = null,
    val other: String? = null,
    val text: String? = null,
    val skipped: Boolean = false,
) {
    /** As the server reads it (answerDecision's `answer`). */
    val json: JSON
        get() = JSON.Object(buildMap {
            chosen?.let { put("chosen", JSON.Array(it.map { i -> JSON.Number(i) })) }
            other?.let { put("other", JSON.String(it)) }
            text?.let { put("text", JSON.String(it)) }
            if (skipped) put("skipped", JSON.Bool(true))
        })

    companion object : Decodable<Answer> {
        override fun decode(json: JSON): Answer {
            val c = json.keyed()
            return Answer(
                chosen = c.maybe("chosen", Decodable.int.list),
                other = c.str("other")?.takeIf { it.isNotEmpty() },
                text = c.str("text")?.takeIf { it.isNotEmpty() },
                skipped = c.bool("skipped", false),
            )
        }

        /** `(Answer | null)[]`: a decision not answered yet is null, and so is one that can't be read. */
        val slots: Decodable<List<Answer?>> = Decodable { json ->
            ((json as? JSON.Array) ?: throw DecodingError("not an array")).value.map { v ->
                if (v == JSON.Null) null else try { decode(v) } catch (e: DecodingError) { null }
            }
        }
    }
}

/** What's on a decision's card before it's confirmed. */
data class AnswerDraft(val chosen: List<Int> = emptyList(), val other: String = "", val text: String = "") {
    companion object {
        fun of(answer: Answer?) = AnswerDraft(answer?.chosen ?: emptyList(), answer?.other ?: "", answer?.text ?: "")
    }
}

object Decisions {
    const val MAX_QUESTION_LENGTH = 200

    /** Messages saved before decisions existed have a question string: it reads as one text decision. */
    fun of(run: Run?): List<Decision> {
        if (run == null) return emptyList()
        if (run.questions.isNotEmpty()) return run.questions
        return run.question?.takeIf { it.isNotEmpty() }?.let { listOf(Decision(it, Decision.TEXT)) } ?: emptyList()
    }

    fun isAnswered(answer: Answer?): Boolean =
        answer != null && (!answer.chosen.isNullOrEmpty() || !answer.other.isNullOrEmpty() || !answer.text.isNullOrEmpty() || answer.skipped)

    /** The draft as an answer, or null when there's nothing to send yet. */
    fun draftAnswer(question: Decision, draft: AnswerDraft): Answer? {
        if (question.isText) return draft.text.trim().takeIf { it.isNotEmpty() }?.let { Answer(text = it) }
        val other = draft.other.trim()
        if (!question.isMultiple) return when {
            other.isNotEmpty() -> Answer(other = other)
            draft.chosen.isNotEmpty() -> Answer(chosen = draft.chosen)
            else -> null
        }
        if (draft.chosen.isEmpty() && other.isEmpty()) return null
        return Answer(chosen = draft.chosen.sorted().takeIf { it.isNotEmpty() }, other = other.takeIf { it.isNotEmpty() })
    }

    /** The first decision without an answer, or -1 when all have one. */
    fun firstUnanswered(questions: List<Decision>, answers: List<Answer?>?): Int =
        questions.indices.firstOrNull { !isAnswered(answers?.getOrNull(it)) } ?: -1

    /** What was answered, in words: "Aprovar divisão", "A, B, Outra coisa: …", "(pulou)". */
    fun answerLabel(question: Decision, answer: Answer): String {
        if (answer.skipped) return L.t("(pulou)")
        if (question.isText) return answer.text ?: ""
        val labels = (answer.chosen ?: emptyList()).sorted().mapNotNull { question.options?.getOrNull(it)?.label }.toMutableList()
        answer.other?.let { labels += L.t("Outra coisa") + ": " + it }
        return labels.joinToString(", ")
    }
}
