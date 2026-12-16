package sh.tucano.android.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.automirrored.rounded.ContactSupport
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Job
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Store
import sh.tucano.android.ui.Flow
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.MarkdownView
import sh.tucano.android.ui.PillButton
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.t
import sh.tucano.core.Answer
import sh.tucano.core.AnswerDraft
import sh.tucano.core.Decision
import sh.tucano.core.Decisions
import sh.tucano.core.Message
import sh.tucano.core.Run
import androidx.compose.material.icons.Icons as MaterialIcons

// The decisions an agent asked with ask_user, as a card under its reply (the page's Decisions.tsx).
// Whoever may answer goes through them one at a time (the agent's options, then "Outra coisa"),
// checks them and sends them as their message; anyone else sees what's asked. Answered, the card
// keeps what was chosen, so the conversation still reads when scrolling back. The message field
// below stays as it is: writing there is a free answer.

enum class AskMode { Answer, View, Done }

// What's ticked or typed but not confirmed, by message and decision, so scrolling away keeps it
// (like the composer's drafts). In memory: closing the app drops them.
private val drafts = HashMap<String, AnswerDraft>()
private fun draftKey(id: String, index: Int) = "$id:$index"

/**
 * A reply's question, in the conversation. Alone, it's mine to answer on the card. With a team
 * it says whom it's for: who may answer (the person, whoever covers for them, past the deadline
 * the requester: those who have it in their inbox; an admin, after choosing to) gets the card to
 * answer, anyone else reads it. A question from before decisions, with a team, keeps its bubble.
 */
@Composable
fun ReplyQuestionCard(message: Message, run: Run) {
    val store = LocalStore.current
    val questions = Decisions.of(run)
    if (questions.isEmpty()) return
    val waiting = run.status == "waiting_input"
    val target = if (store.isShared) store.person(run.askedTo) else null
    if (target == null) {
        StoreAskCard(
            message.id, questions, run.answers,
            mode = if (waiting) AskMode.Answer else AskMode.Done,
            badge = if (waiting) t("Esperando você") else t("Respondida"),
            answeredInText = run.answeredInText,
        )
        return
    }
    if (run.questions.isEmpty()) {
        if (waiting) TextQuestionBubble(run.question ?: "")
        return
    }
    val who = store.agent(message.author.agentId)?.name ?: t("O agente")
    val toMe = target.id == store.you
    val name = target.firstName.ifEmpty { target.name }
    val inbox = store.asked.firstOrNull { it.id == message.id }
    var answering by remember(message.id) { mutableStateOf(false) }
    val asked = if (toMe) t("%@ pergunta a você", who) else t("%@ pergunta a %@", who, name)
    when {
        !waiting -> {
            val answerer = run.answeredBy?.takeIf { it != store.you }?.let { store.person(it) }
            StoreAskCard(
                message.id, questions, run.answers, AskMode.Done,
                badge = answerer?.let { t("Respondida por %@", it.firstName.ifEmpty { it.name }) } ?: t("Respondida"),
                byline = if (toMe) t("%@ perguntou a você", who) else t("%@ perguntou a %@", who, name),
                answeredInText = run.answeredInText,
            )
        }
        inbox?.needsConfirm == true -> StoreAskCard(message.id, questions, run.answers, AskMode.View, badge = t("%@ quer perguntar a %@", who, name)) {
            Text(t("%@ vê só a pergunta, nunca esta conversa.", name), style = body(13), color = Theme.text2)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PillButton(t("Não pergunte"), null, Theme.chip, Theme.text) { confirm(store, inbox, false) }
                PillButton(t("Pode perguntar a %@", name), null, Theme.action, Color.White) { confirm(store, inbox, true) }
            }
        }
        inbox != null || (store.isAdmin && answering) -> StoreAskCard(
            message.id, questions, run.answers, AskMode.Answer,
            badge = if (inbox != null) t("Esperando você") else t("Respondendo no lugar de %@", name),
            byline = asked,
        )
        else -> StoreAskCard(message.id, questions, run.answers, AskMode.View, badge = t("Esperando %@", name), byline = asked) {
            if (store.isAdmin) PillButton(t("Responder no lugar de %@", name), Icons.Edit, Theme.chip, Theme.text) { answering = true }
        }
    }
}

private fun confirm(store: Store, q: sh.tucano.core.Question, ok: Boolean) {
    store.launch { try { store.confirm(q, ok) } catch (e: Refusal) { store.problem = e.why } }
}

/** A question from before decisions, waiting: what it asks, answered by the next message here. */
@Composable
fun TextQuestionBubble(question: String) {
    Row(Modifier.background(Theme.accentSoft, RoundedCornerShape(16.dp)).padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(MaterialIcons.AutoMirrored.Rounded.ContactSupport, null, tint = Theme.actionText, modifier = Modifier.size(20.dp))
        Text(question, style = body(16), color = Theme.actionText)
    }
}

/**
 * The card's calls, in order: each answer is saved before the next one, and before the decisions
 * are sent (two calls launched apart could reach the server the other way round).
 */
private class AskCalls(private val store: Store, private val id: String) {
    private var last: Job? = null
    var sending by mutableStateOf(false)

    fun answer(index: Int, answer: Answer?) {
        val before = last
        last = store.launch { before?.join(); store.answerDecision(id, index, answer) }
    }

    fun send() {
        if (sending) return
        sending = true
        val before = last
        // It failed if the card is still there (the banner says so): it can go again.
        last = store.launch { try { before?.join(); store.submitDecisions(id) } finally { sending = false } }
    }
}

/** The card, answered through the store. */
@Composable
fun StoreAskCard(
    id: String,
    questions: List<Decision>,
    saved: List<Answer?>?,
    mode: AskMode,
    badge: String?,
    byline: String? = null,
    answeredInText: Boolean = false,
    fill: Color = Theme.panel,
    padding: Dp = 14.dp,
    extra: @Composable ColumnScope.() -> Unit = {},
) {
    val store = LocalStore.current
    val calls = remember(id) { AskCalls(store, id) }
    AskCard(id, questions, saved, mode, badge, byline, answeredInText, calls.sending, calls::answer, calls::send, fill, padding, extra)
}

/**
 * `Answer`: this person may answer it now. `View`: someone else's to answer (or not yet asked).
 * `Done`: answered. `badge`: the state, as the head says it; `byline`: who asked whom (a team).
 * `onAnswer` keeps one decision's answer on the server; `onSend` sends them all as my message.
 */
@Composable
fun AskCard(
    id: String,
    questions: List<Decision>,
    saved: List<Answer?>?,
    mode: AskMode,
    badge: String?,
    byline: String? = null,
    answeredInText: Boolean = false,
    sending: Boolean = false,
    onAnswer: (Int, Answer?) -> Unit = { _, _ -> },
    onSend: () -> Unit = {},
    fill: Color = Theme.panel,
    padding: Dp = 14.dp,
    extra: @Composable ColumnScope.() -> Unit = {},
) {
    Column(
        Modifier.fillMaxWidth().background(fill, RoundedCornerShape(22.dp)).padding(padding),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        when (mode) {
            AskMode.Answer -> Answering(id, questions, saved, badge, byline, sending, onAnswer, onSend)
            AskMode.View -> {
                Head(badge, byline, done = false)
                Asked(questions)
            }
            AskMode.Done -> {
                Head(badge, byline, done = true)
                Summary(questions, saved, answeredInText)
            }
        }
        extra()
    }
}

@Composable
private fun Head(badge: String?, byline: String?, done: Boolean, nav: (@Composable () -> Unit)? = null) {
    if (badge == null && byline == null && nav == null) return
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            if (badge != null) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    val tint = if (done) Theme.good else Theme.actionText
                    Icon(if (done) Icons.CheckCircle else MaterialIcons.AutoMirrored.Rounded.ContactSupport, null, tint = tint, modifier = Modifier.size(16.dp))
                    Text(badge, style = body(13, FontWeight.SemiBold), color = tint)
                }
            }
            if (byline != null) Text(byline, style = body(12), color = Theme.text3)
        }
        nav?.invoke()
    }
}

/** The question: a title, or (only one from before the length limit) the text it is. */
@Composable
private fun Title(q: Decision) {
    if (q.isLong) MarkdownView(q.question, size = 15)
    else Text(q.question, style = body(16, FontWeight.SemiBold), color = Theme.text, modifier = Modifier.semantics { heading() })
}

/** Someone else's question, waiting: each decision with its options, to read. */
@Composable
private fun Asked(questions: List<Decision>) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        for ((i, q) in questions.withIndex()) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (q.isLong) MarkdownView(q.question, size = 15)
                else Text(if (questions.size > 1) "${i + 1}. ${q.question}" else q.question, style = body(15, FontWeight.SemiBold), color = Theme.text)
                q.options?.let { options ->
                    Flow(spacing = 6.dp) {
                        for (o in options) {
                            Text(o.label, style = body(13, FontWeight.Medium), color = Theme.text2, modifier = Modifier.background(Theme.chip, CircleShape).padding(horizontal = 10.dp, vertical = 5.dp))
                        }
                    }
                }
            }
        }
    }
}

/** Answered: each decision and what was chosen. Answered in writing: the questions, and a note. */
@Composable
private fun Summary(questions: List<Decision>, answers: List<Answer?>?, answeredInText: Boolean) {
    val any = answers?.any { Decisions.isAnswered(it) } == true
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        for ((i, q) in questions.withIndex()) {
            val a = answers?.getOrNull(i)?.takeIf { Decisions.isAnswered(it) }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                if (q.isLong) MarkdownView(q.question, size = 14, color = Theme.text2) else Text(q.question, style = body(14), color = Theme.text2)
                if (a != null && !a.skipped) {
                    Text(Decisions.answerLabel(q, a), style = body(15, FontWeight.SemiBold), color = Theme.text)
                } else {
                    val muted = when {
                        a != null -> Decisions.answerLabel(q, a)
                        any -> t("respondida em texto")
                        else -> t("respondida na mensagem abaixo")
                    }
                    Text(muted, style = body(14).copy(fontStyle = FontStyle.Italic), color = Theme.text3)
                }
            }
        }
        if (answeredInText && any) Text(t("Com uma resposta escrita, logo abaixo."), style = body(13), color = Theme.text3)
    }
}

private const val REVIEW = -1

@Composable
private fun Answering(
    id: String,
    questions: List<Decision>,
    saved: List<Answer?>?,
    badge: String?,
    byline: String?,
    sending: Boolean,
    onAnswer: (Int, Answer?) -> Unit,
    onSend: () -> Unit,
) {
    fun fromServer() = questions.indices.map { saved?.getOrNull(it) }
    // Answers given here show at once, before the server echoes them back.
    var answers by remember(id) { mutableStateOf(fromServer()) }
    LaunchedEffect(saved) { answers = fromServer() }
    fun allAnswered(list: List<Answer?>) = Decisions.firstUnanswered(questions, list) == -1
    var step by remember(id) {
        val unfinished = questions.indices.firstOrNull { drafts.containsKey(draftKey(id, it)) } // back where I was typing
        val first = Decisions.firstUnanswered(questions, saved)
        mutableIntStateOf(unfinished ?: if (first != -1) first else if (questions.size > 1) REVIEW else 0)
    }

    fun commit(index: Int, answer: Answer?) {
        drafts.remove(draftKey(id, index))
        val next = answers.toMutableList().also { it[index] = answer }
        answers = next
        onAnswer(index, answer)
        if (answer == null) return
        if (questions.size == 1) return onSend()
        val after = questions.indices.firstOrNull { it > index && !Decisions.isAnswered(next[it]) }
        step = after ?: if (allAnswered(next)) REVIEW else Decisions.firstUnanswered(questions, next)
    }

    // Leaving a decision with the arrows keeps what's on it, as its answer if it is one.
    fun settle(): List<Answer?> {
        if (step == REVIEW) return answers
        val draft = drafts.remove(draftKey(id, step)) ?: return answers
        val answer = Decisions.draftAnswer(questions[step], draft)
        val next = answers.toMutableList().also { it[step] = answer }
        answers = next
        onAnswer(step, answer)
        return next
    }

    fun go(to: Int) {
        val settled = settle()
        if (to == REVIEW && !allAnswered(settled)) return
        step = to
    }

    val position = if (step == REVIEW) questions.size else step
    val nav: (@Composable () -> Unit)? = if (questions.size > 1) ({
        val canGoNext = step != REVIEW && (step < questions.size - 1 || allAnswered(answers))
        Row(verticalAlignment = Alignment.CenterVertically) {
            NavButton(MaterialIcons.AutoMirrored.Rounded.KeyboardArrowLeft, t("Anterior"), enabled = position > 0) { go(position - 1) }
            Text(
                if (step == REVIEW) t("Revisão") else t("%lld de %lld", position + 1, questions.size),
                style = body(12, FontWeight.SemiBold).copy(fontFeatureSettings = "tnum"), color = Theme.text3,
            )
            NavButton(MaterialIcons.AutoMirrored.Rounded.KeyboardArrowRight, t("Próxima"), enabled = canGoNext) { go(if (position + 1 < questions.size) position + 1 else REVIEW) }
        }
    }) else null

    Head(badge, byline, done = false, nav = nav)
    if (questions.size > 1) {
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            for (i in questions.indices) {
                val color = when {
                    Decisions.isAnswered(answers.getOrNull(i)) -> Theme.action
                    i == step -> Theme.actionText.copy(alpha = 0.4f)
                    else -> Theme.track
                }
                Box(Modifier.weight(1f).height(4.dp).background(color, CircleShape))
            }
        }
    }
    if (step == REVIEW) {
        Review(questions, answers, sending, onEdit = { step = it }, onSend = onSend)
    } else {
        androidx.compose.runtime.key(step) {
            DecisionStep(draftKey(id, step), questions[step], answers.getOrNull(step), last = questions.size == 1, sending = sending) { commit(step, it) }
        }
    }
}

@Composable
private fun NavButton(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, enabled: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.size(36.dp).clip(CircleShape).clickable(enabled = enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, tint = if (enabled) Theme.text2 else Theme.text3.copy(alpha = 0.4f), modifier = Modifier.size(20.dp)) }
}

@Composable
private fun DecisionStep(draftId: String, question: Decision, answer: Answer?, last: Boolean, sending: Boolean, onAnswer: (Answer) -> Unit) {
    val options = question.options ?: emptyList()
    var draft by remember { mutableStateOf(drafts[draftId] ?: AnswerDraft.of(answer)) }
    fun edit(next: AnswerDraft) {
        drafts[draftId] = next
        draft = next
    }
    // "Outra coisa" opens a field in its row; open from the start when it already has an answer.
    var writing by remember { mutableStateOf(!(drafts[draftId]?.other ?: answer?.other).isNullOrEmpty()) }
    var focusOther by remember { mutableStateOf(false) }
    val multiple = question.isMultiple
    val typed = Decisions.draftAnswer(question, draft)
    fun confirm() { typed?.let(onAnswer) }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Title(question)
        if (question.isText) {
            AnswerField(draft.text, t("Sua resposta"), minLines = 2, onDone = null) { edit(draft.copy(text = it)) }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for ((i, o) in options.withIndex()) {
                    val on = i in draft.chosen || (!multiple && answer?.chosen?.contains(i) == true && draft.other.isBlank())
                    OptionRow(o.label, o.description, on, multiple, enabled = !sending) {
                        if (!multiple) onAnswer(Answer(chosen = listOf(i)))
                        else edit(draft.copy(chosen = if (i in draft.chosen) draft.chosen - i else draft.chosen + i))
                    }
                }
                if (writing) {
                    val focus = remember { FocusRequester() }
                    LaunchedEffect(Unit) { if (focusOther) runCatching { focus.requestFocus() } }
                    Box(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp))
                            .background(if (draft.other.isNotBlank()) Theme.accentSoft else Theme.bg)
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                    ) {
                        BasicTextField(
                            value = draft.other,
                            onValueChange = { edit(draft.copy(other = it)) },
                            textStyle = body(15).copy(color = Theme.text),
                            cursorBrush = SolidColor(Theme.action),
                            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
                            keyboardActions = KeyboardActions(onDone = { confirm() }),
                            modifier = Modifier.fillMaxWidth().focusRequester(focus),
                            decorationBox = { inner ->
                                if (draft.other.isEmpty()) Text(t("Escreva sua resposta…"), style = body(15), color = Theme.text3)
                                inner()
                            },
                        )
                    }
                } else {
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(16.dp)).background(Theme.bg)
                            .clickable(enabled = !sending, role = Role.Button) { focusOther = true; writing = true }
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(t("Outra coisa…"), style = body(15, FontWeight.SemiBold), color = Theme.text2, modifier = Modifier.weight(1f))
                        Icon(Icons.Edit, null, tint = Theme.text3, modifier = Modifier.size(16.dp))
                    }
                }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                when {
                    question.isText -> ""
                    multiple -> t("Marque quantas quiser")
                    else -> t("Toque numa opção")
                },
                style = body(12), color = Theme.text3, modifier = Modifier.weight(1f),
            )
            PillButton(t("Pular"), null, Theme.chip, Theme.text2, enabled = !sending) { onAnswer(Answer(skipped = true)) }
            if (!question.isText && !multiple && !writing) return@Row
            PillButton(
                if (last) t("Enviar") else t("Próxima"), if (last) MaterialIcons.AutoMirrored.Rounded.Send else null,
                Theme.action, Color.White, modifier = Modifier.alpha(if (typed != null && !sending) 1f else 0.45f), enabled = typed != null && !sending,
            ) { confirm() }
        }
    }
}

/** One of the agent's options: a tap picks it (single) or ticks it (multiple). */
@Composable
private fun OptionRow(label: String, detail: String?, on: Boolean, multiple: Boolean, enabled: Boolean, onClick: () -> Unit) {
    val shape = RoundedCornerShape(16.dp)
    val tap = if (multiple) Modifier.toggleable(value = on, enabled = enabled, role = Role.Checkbox) { onClick() }
    else Modifier.selectable(selected = on, enabled = enabled, role = Role.RadioButton, onClick = onClick)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(shape).background(if (on) Theme.accentSoft else Theme.bg).then(tap)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(label, style = body(15, FontWeight.SemiBold), color = if (on) Theme.actionText else Theme.text)
            detail?.let { Text(it, style = body(13), color = Theme.text2) }
        }
        val mark = if (multiple) RoundedCornerShape(6.dp) else CircleShape
        Box(
            Modifier.size(22.dp).clip(mark).then(if (on) Modifier.background(Theme.action) else Modifier.border(1.5.dp, Theme.track, mark)),
            contentAlignment = Alignment.Center,
        ) { if (on) Icon(Icons.Check, null, tint = Color.White, modifier = Modifier.size(14.dp)) }
    }
}

@Composable
private fun AnswerField(value: String, placeholder: String, minLines: Int, onDone: (() -> Unit)?, onChange: (String) -> Unit) {
    BasicTextField(
        value = value,
        onValueChange = onChange,
        textStyle = body(16).copy(color = Theme.text),
        cursorBrush = SolidColor(Theme.action),
        minLines = minLines,
        maxLines = 8,
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = if (onDone != null) ImeAction.Done else ImeAction.Default),
        keyboardActions = KeyboardActions(onDone = { onDone?.invoke() }),
        modifier = Modifier.fillMaxWidth(),
        decorationBox = { inner ->
            Box(Modifier.fillMaxWidth().background(Theme.bg, RoundedCornerShape(16.dp)).padding(horizontal = 14.dp, vertical = 12.dp)) {
                if (value.isEmpty()) Text(placeholder, style = body(16), color = Theme.text3)
                inner()
            }
        },
    )
}

/** Every decision answered: what goes, a tap on one to change it, and Send. */
@Composable
private fun Review(questions: List<Decision>, answers: List<Answer?>, sending: Boolean, onEdit: (Int) -> Unit, onSend: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(t("Confira antes de enviar"), style = body(16, FontWeight.SemiBold), color = Theme.text, modifier = Modifier.semantics { heading() })
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for ((i, q) in questions.withIndex()) {
                val a = answers.getOrNull(i)
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Theme.bg)
                        .clickable(enabled = !sending, onClickLabel = t("Mudar esta resposta"), role = Role.Button) { onEdit(i) }
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(if (q.isLong) t("Pergunta") else q.question, style = body(13), color = Theme.text2, maxLines = 2)
                        Text(
                            a?.let { Decisions.answerLabel(q, it) } ?: "",
                            style = if (a?.skipped == true) body(15).copy(fontStyle = FontStyle.Italic) else body(15, FontWeight.SemiBold),
                            color = if (a?.skipped == true) Theme.text3 else Theme.text,
                        )
                    }
                    Icon(Icons.Edit, null, tint = Theme.text3, modifier = Modifier.size(16.dp))
                }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(t("Toque numa resposta pra mudar"), style = body(12), color = Theme.text3, modifier = Modifier.weight(1f))
            Spacer(Modifier.size(8.dp))
            PillButton(t("Enviar"), MaterialIcons.AutoMirrored.Rounded.Send, Theme.action, Color.White, modifier = Modifier.alpha(if (sending) 0.45f else 1f), enabled = !sending) { onSend() }
        }
    }
}
