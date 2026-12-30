import SwiftUI
import TucanoCore
import UIKit

// The decisions an agent asked with ask_user, as a card under its reply (Decisions.tsx on the
// desktop). Whoever may answer goes through them one at a time (the agent's options, then "Outra
// coisa"), checks them and sends them as their message; anyone else sees what's asked. Answered,
// the card keeps what was chosen, so the conversation still reads when scrolling back. The field
// below stays as it is: writing there is a free answer, with what was picked here going along.

enum AskMode { case answer, view, done }

/// What's ticked or typed but not confirmed, by message and decision, so scrolling away or closing
/// a sheet keeps it. In memory: closing the app drops them.
@MainActor enum AskDrafts {
    static var all: [String: AnswerDraft] = [:]
    static func key(_ messageId: String, _ index: Int) -> String { "\(messageId):\(index)" }
}

/// The card: `answer` when this person may answer it now, `view` when it's someone else's (or waits
/// for a yes), `done` once answered. `badge` says the state; `byline`, who asked whom (a team).
struct AskCard: View {
    let messageId: String
    let questions: [Decision]
    var saved: [Answer?] = []
    let mode: AskMode
    let badge: String
    var byline: String? = nil
    var answeredInText = false
    var extra: AnyView? = nil // what goes under it: a note, buttons
    var onSent: () -> Void = {}

    var body: some View {
        Group {
            if mode == .answer {
                AskAnswering(messageId: messageId, questions: questions, saved: saved, badge: badge, byline: byline, extra: extra, onSent: onSent)
                    // A new question on the same row starts over; an echo of what was saved here doesn't.
                    .id(messageId + "|" + String(questions.count))
            } else {
                VStack(alignment: .leading, spacing: 12) {
                    AskHead(badge: badge, byline: byline, done: mode == .done)
                    if mode == .done { summary } else { asked }
                    if let extra { extra }
                }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.panel, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    /// Someone else's question, waiting: each decision with its options, to read.
    private var asked: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(questions.enumerated()), id: \.offset) { i, q in
                VStack(alignment: .leading, spacing: 6) {
                    AskTitle(decision: q, number: questions.count > 1 ? i + 1 : nil, size: 15)
                    if let options = q.options, !options.isEmpty {
                        Flow(spacing: 6) {
                            ForEach(Array(options.enumerated()), id: \.offset) { _, o in
                                Text(o.label).font(.system(size: 12, weight: .semibold)).foregroundStyle(Theme.text2).lineLimit(1)
                                    .padding(.horizontal, 10).frame(minHeight: 26)
                                    .background(Theme.chip, in: Capsule())
                                    .frame(maxWidth: 260, alignment: .leading)
                            }
                        }
                    }
                }
            }
        }
    }

    /// Answered: each decision and what was chosen. Answered by writing: the questions, and a note.
    private var summary: some View {
        let any = saved.contains { $0.isAnswered }
        return VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(questions.enumerated()), id: \.offset) { i, q in
                let a = i < saved.count ? saved[i] : nil
                VStack(alignment: .leading, spacing: 2) {
                    Text(q.isLong ? plainQuestion(q.question) : q.question).font(.footnote).foregroundStyle(Theme.text2).lineLimit(q.isLong ? 3 : nil)
                    if let a, a.isAnswered {
                        Text(q.label(of: a)).font(.system(size: 15, weight: .semibold)).foregroundStyle(a.skipped == true ? Theme.text3 : Theme.text)
                    } else {
                        Text(any ? String(localized: "respondida em texto") : String(localized: "respondida na mensagem abaixo")).font(.system(size: 15)).italic().foregroundStyle(Theme.text3)
                    }
                }
            }
            if answeredInText && any {
                Text("Com uma resposta escrita, logo abaixo.").font(.footnote).foregroundStyle(Theme.text3)
            }
        }
    }
}

/// A long question's text on one line, without Markdown's marks: for a summary or a check.
private func plainQuestion(_ text: String) -> String {
    text.replacingOccurrences(of: #"[*_`#>]"#, with: "", options: .regularExpression)
        .replacingOccurrences(of: #"\s*\n+\s*"#, with: " ", options: .regularExpression)
}

/// The state, as a small label, and who asked whom.
private struct AskHead<Nav: View>: View {
    let badge: String
    let byline: String?
    var done = false
    @ViewBuilder var nav: Nav

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 8) {
                Label(badge, systemImage: done ? "checkmark.circle.fill" : "questionmark.bubble.fill")
                    .font(.system(size: 13, weight: .semibold)).foregroundStyle(done ? Theme.good : Theme.actionText)
                    .lineLimit(2)
                Spacer(minLength: 4)
                nav
            }
            if let byline { Text(byline).font(.caption).foregroundStyle(Theme.text3) }
        }
    }
}

extension AskHead where Nav == EmptyView {
    init(badge: String, byline: String?, done: Bool = false) { self.init(badge: badge, byline: byline, done: done) { EmptyView() } }
}

/// A decision's question: a title, or (one from before the length limit) text.
private struct AskTitle: View {
    let decision: Decision
    var number: Int? = nil
    var size: CGFloat = 17

    var body: some View {
        if decision.isLong {
            MarkdownView(text: decision.question, size: size - 1).foregroundStyle(Theme.text)
        } else {
            Text(number.map { "\($0). \(decision.question)" } ?? decision.question)
                .font(.system(size: size, weight: .bold)).foregroundStyle(Theme.text)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

// MARK: answering

/// One decision at a time; with more than one, a check before sending. An answer is kept on the
/// question as it's given (answerDecision), and goes as this person's message on Send (submitDecisions).
private struct AskAnswering: View {
    let messageId: String
    let questions: [Decision]
    let saved: [Answer?]
    let badge: String
    let byline: String?
    let extra: AnyView?
    let onSent: () -> Void
    @Environment(Store.self) private var store
    // Answers given here show at once, before the server echoes them back.
    @State private var answers: [Answer?]
    @State private var step: Int // questions.count: the check before sending
    @State private var sending = false
    @State private var saving: Task<Void, Never>? // the answers on their way, in order

    init(messageId: String, questions: [Decision], saved: [Answer?], badge: String, byline: String?, extra: AnyView?, onSent: @escaping () -> Void) {
        self.messageId = messageId
        self.questions = questions
        self.saved = saved
        self.badge = badge
        self.byline = byline
        self.extra = extra
        self.onSent = onSent
        _answers = State(initialValue: Decisions.padded(saved, to: questions.count))
        // Back where I was typing; else the first one without an answer; all answered: the check.
        let unfinished = questions.indices.first { AskDrafts.all[AskDrafts.key(messageId, $0)] != nil }
        _step = State(initialValue: unfinished ?? Decisions.firstUnanswered(questions, saved) ?? (questions.count > 1 ? questions.count : 0))
    }

    private var reviewing: Bool { step >= questions.count }
    private func allAnswered(_ list: [Answer?]) -> Bool { Decisions.firstUnanswered(questions, list) == nil }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            AskHead(badge: badge, byline: byline) { if questions.count > 1 { nav } }
            if questions.count > 1 { progress }
            if reviewing {
                review
            } else {
                AskStep(draftKey: AskDrafts.key(messageId, step), decision: questions[step], answer: answers[step], last: questions.count == 1, sending: sending) { commit(step, $0) }
                    .id(step)
                    .transition(.opacity)
            }
            if let extra { extra }
        }
        // What another device saved shows here too.
        .onChange(of: saved) { _, now in answers = Decisions.padded(now, to: questions.count) }
    }

    private var nav: some View {
        HStack(spacing: 2) {
            navButton("chevron.left", String(localized: "Pergunta anterior"), disabled: step == 0) { go(step - 1) }
            Text(reviewing ? String(localized: "Revisão") : String(localized: "\(step + 1) de \(questions.count)"))
                .font(.system(size: 12, weight: .semibold)).foregroundStyle(Theme.text3).monospacedDigit()
            navButton("chevron.right", String(localized: "Próxima pergunta"), disabled: reviewing || (step == questions.count - 1 && !allAnswered(answers))) { go(step + 1) }
        }
    }

    private func navButton(_ icon: String, _ label: String, disabled: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 12, weight: .bold)).frame(width: 32, height: 32).contentShape(Rectangle())
        }
        .buttonStyle(.plain).foregroundStyle(disabled ? Theme.track : Theme.text2).disabled(disabled)
        .accessibilityLabel(label)
    }

    private var progress: some View {
        HStack(spacing: 4) {
            ForEach(questions.indices, id: \.self) { i in
                Capsule().fill(answers[i].isAnswered ? Theme.action : i == step ? Theme.actionText.opacity(0.35) : Theme.track).frame(height: 4)
            }
        }
        .accessibilityHidden(true)
    }

    private var review: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Confira antes de enviar").font(.system(size: 17, weight: .bold)).foregroundStyle(Theme.text)
            ForEach(Array(questions.enumerated()), id: \.offset) { i, q in
                Button { withAnimation(.easeInOut(duration: 0.2)) { step = i } } label: {
                    HStack(spacing: 10) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(q.isLong ? String(localized: "Pergunta") : q.question).font(.footnote).foregroundStyle(Theme.text2).multilineTextAlignment(.leading)
                            Text(answers[i].map { q.label(of: $0) } ?? "").font(.system(size: 15, weight: .semibold))
                                .foregroundStyle(answers[i]?.skipped == true ? Theme.text3 : Theme.text).multilineTextAlignment(.leading)
                        }
                        .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 4)
                        Image(systemName: "pencil").font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.text3)
                    }
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Theme.bg, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                }
                .buttonStyle(.plain)
                .accessibilityHint(String(localized: "Mudar esta resposta"))
            }
            AskPrimary(title: String(localized: "Enviar"), icon: "paperplane.fill", busy: sending, disabled: sending) { send() }
                .padding(.top, 2)
        }
    }

    /// A decision answered (nil: cleared): kept on the question, then on to the next one without
    /// an answer, or (all answered) the check. A single decision goes at once.
    private func commit(_ index: Int, _ answer: Answer?) {
        AskDrafts.all[AskDrafts.key(messageId, index)] = nil
        answers[index] = answer
        save(index, answer)
        guard answer != nil else { return }
        if questions.count == 1 { return send() }
        let after = questions.indices.first { $0 > index && !answers[$0].isAnswered }
        withAnimation(.easeInOut(duration: 0.2)) { step = after ?? Decisions.firstUnanswered(questions, answers) ?? questions.count }
    }

    /// Leaving a decision with the arrows keeps what's on it, as its answer if it is one.
    private func go(_ to: Int) {
        if !reviewing, let draft = AskDrafts.all[AskDrafts.key(messageId, step)] {
            AskDrafts.all[AskDrafts.key(messageId, step)] = nil
            let answer = questions[step].answer(from: draft)
            answers[step] = answer
            save(step, answer)
        }
        if to >= questions.count && !allAnswered(answers) { return }
        withAnimation(.easeInOut(duration: 0.2)) { step = max(0, min(to, questions.count)) }
    }

    // One after the other, so the server keeps them in the order they were given, and Send waits for them.
    private func save(_ index: Int, _ answer: Answer?) {
        let before = saving
        saving = Task {
            await before?.value
            do { try await store.answerDecision(messageId, index, answer) } catch { store.problem = error.localizedDescription }
        }
    }

    private func send() {
        guard !sending else { return }
        sending = true
        let before = saving
        Task {
            await before?.value
            do {
                try await store.submitDecisions(messageId)
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                onSent()
            } catch { store.problem = String(localized: "Não consegui enviar as respostas. \(error.localizedDescription)") }
            sending = false // still here: it failed, and can go again
        }
    }
}

/// One decision: its options and "Outra coisa", or a field for a text.
private struct AskStep: View {
    let draftKey: String
    let decision: Decision
    let answer: Answer?
    let last: Bool // the only decision: confirming sends
    let sending: Bool
    let onAnswer: (Answer) -> Void
    @State private var draft: AnswerDraft
    @State private var writing: Bool // "Outra coisa" open, with its field
    @FocusState private var focused: Bool

    init(draftKey: String, decision: Decision, answer: Answer?, last: Bool, sending: Bool, onAnswer: @escaping (Answer) -> Void) {
        self.draftKey = draftKey
        self.decision = decision
        self.answer = answer
        self.last = last
        self.sending = sending
        self.onAnswer = onAnswer
        let kept = AskDrafts.all[draftKey]
        _draft = State(initialValue: kept ?? AnswerDraft(answer))
        _writing = State(initialValue: !(kept?.other ?? answer?.other ?? "").isEmpty)
    }

    private var multiple: Bool { decision.kind == .multiple }
    private var options: [DecisionOption] { decision.options ?? [] }
    private var typed: Answer? { decision.answer(from: draft) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            AskTitle(decision: decision)
            if decision.kind == .text {
                field(String(localized: "Sua resposta"), $draft.text, lines: 2...6)
            } else {
                VStack(spacing: 6) {
                    ForEach(Array(options.enumerated()), id: \.offset) { i, o in option(i, o) }
                    other
                }
            }
            HStack(spacing: 8) {
                Button("Pular") { onAnswer(.skip) }
                    .font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text3)
                    .frame(minHeight: 40).padding(.horizontal, 6)
                    .disabled(sending)
                Spacer(minLength: 4)
                if decision.kind != .single || writing {
                    AskPrimary(title: last ? String(localized: "Enviar") : String(localized: "Próxima"), icon: last ? "paperplane.fill" : nil, busy: sending && last, disabled: typed == nil || sending, compact: true) {
                        if let typed { onAnswer(typed) }
                    }
                }
            }
        }
        .onChange(of: draft) { _, now in AskDrafts.all[draftKey] = now }
    }

    private func option(_ i: Int, _ o: DecisionOption) -> some View {
        let on = draft.chosen.contains(i) && (multiple || !writing)
        return Button {
            UISelectionFeedbackGenerator().selectionChanged()
            if multiple {
                draft.chosen = on ? draft.chosen.filter { $0 != i } : draft.chosen + [i]
            } else {
                draft = AnswerDraft(chosen: [i])
                onAnswer(Answer(chosen: [i]))
            }
        } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(o.label).font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text)
                    if let d = o.description { Text(d).font(.footnote).foregroundStyle(Theme.text2) }
                }
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 4)
                Image(systemName: multiple ? (on ? "checkmark.square.fill" : "square") : (on ? "checkmark.circle.fill" : "circle"))
                    .font(.system(size: 20)).foregroundStyle(on ? Theme.action : Theme.track)
            }
            .modifier(OptionRow(on: on))
        }
        .buttonStyle(.plain)
        .disabled(sending)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    /// "Outra coisa": a row that opens a field in its place.
    @ViewBuilder private var other: some View {
        if writing {
            // Return confirms it, as Enter does on the desktop.
            TextField(String(localized: "Escreva sua resposta…"), text: $draft.other)
                .focused($focused)
                .font(.system(size: 15))
                .submitLabel(last ? .send : .next)
                .onSubmit { if let typed { onAnswer(typed) } }
                .modifier(OptionRow(on: !draft.other.trimmingCharacters(in: .whitespaces).isEmpty))
                .onAppear { focused = true }
        } else {
            Button {
                UISelectionFeedbackGenerator().selectionChanged()
                withAnimation(.easeInOut(duration: 0.2)) { writing = true }
            } label: {
                HStack(spacing: 12) {
                    Text("Outra coisa…").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text2)
                    Spacer(minLength: 4)
                    Image(systemName: "pencil").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text3)
                }
                .modifier(OptionRow(on: false))
            }
            .buttonStyle(.plain)
            .disabled(sending)
        }
    }

    private func field(_ placeholder: String, _ text: Binding<String>, lines: ClosedRange<Int>) -> some View {
        TextField(placeholder, text: text, axis: .vertical).lineLimit(lines).font(.system(size: 15))
            .padding(12).background(Theme.bg, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}

/// An option's row: the paper under it, the toucan's orange when it's chosen.
private struct OptionRow: ViewModifier {
    let on: Bool
    func body(content: Content) -> some View {
        content
            .padding(.horizontal, 14).padding(.vertical, 11)
            .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
            .background(on ? Theme.accentSoft : Theme.bg, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(on ? Theme.action.opacity(0.55) : .clear, lineWidth: 1.5))
            .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

/// The strong button: the dark pill.
private struct AskPrimary: View {
    let title: String
    var icon: String? = nil
    var busy = false
    var disabled = false
    var compact = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                if busy { ProgressView().controlSize(.small).tint(Theme.onInk) } else if let icon { Image(systemName: icon).font(.system(size: 13, weight: .bold)) }
                Text(title).font(.system(size: 15, weight: .semibold))
            }
            .foregroundStyle(Theme.onInk)
            .padding(.horizontal, 18).frame(maxWidth: compact ? nil : .infinity, minHeight: compact ? 40 : 46)
            .background(Theme.ink, in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(.plain).disabled(disabled).opacity(disabled && !busy ? 0.45 : 1)
    }
}

// MARK: under an agent's reply

/// The question a reply asked, as its card. Alone, it's mine to answer here. With a team it says
/// whom it's for: who may answer (the person, whoever covers for them, past the deadline the
/// requester: those who have it in their inbox; an admin, after choosing to) does it on the card;
/// anyone else reads it. A reply from before decisions has only text: answered by writing, as before.
struct RunQuestion: View {
    let message: Message
    let run: Run
    @Environment(Store.self) private var store
    @State private var answeringFor = false // an admin answering for whoever it was asked

    var body: some View {
        if run.questions.isEmpty {
            if run.status == "waiting_input", let q = run.question {
                Label(q, systemImage: "questionmark.bubble.fill").font(.callout).foregroundStyle(Theme.actionText)
                    .padding(12).background(Theme.accentSoft, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            }
        } else {
            card
        }
    }

    @ViewBuilder private var card: some View {
        let waiting = run.status == "waiting_input"
        let base = AskCard(messageId: message.id, questions: run.decisions, saved: run.answers, mode: .done, badge: "", answeredInText: run.answeredInText)
        let who = store.agent(message.author.agentId)?.name ?? String(localized: "O agente")
        if let target = run.askedTo.flatMap({ store.person($0) }) {
            let toMe = target.id == store.you
            let inbox = store.asked(by: message.id)
            let asks = toMe ? String(localized: "\(who) pergunta a você") : String(localized: "\(who) pergunta a \(target.name)")
            if !waiting {
                let answerer = run.answeredBy.flatMap { $0 == store.you ? nil : store.person($0) }
                base.with(mode: .done, badge: answerer.map { String(localized: "Respondida por \($0.name)") } ?? String(localized: "Respondida"),
                          byline: toMe ? String(localized: "\(who) perguntou a você") : String(localized: "\(who) perguntou a \(target.name)"))
            } else if let inbox, inbox.needsConfirm {
                base.with(mode: .view, badge: String(localized: "\(who) quer perguntar a \(target.name)"), extra: AnyView(confirm(inbox, target)))
            } else if inbox != nil || (store.isAdmin && answeringFor) {
                base.with(mode: .answer, badge: inbox != nil ? String(localized: "Esperando você") : String(localized: "Respondendo no lugar de \(target.name)"), byline: asks)
            } else {
                base.with(mode: .view, badge: String(localized: "Esperando \(target.name)"), byline: asks,
                          extra: store.isAdmin ? AnyView(answerFor(target)) : nil)
            }
        } else {
            base.with(mode: waiting ? .answer : .done, badge: waiting ? String(localized: "Esperando você") : String(localized: "Respondida"))
        }
    }

    private func confirm(_ q: Question, _ target: Person) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("\(target.name) vê só a pergunta, nunca esta conversa.").font(.footnote).foregroundStyle(Theme.text2)
            HStack(spacing: 8) {
                Button { decide(q, false) } label: { Text("Não pergunte").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text).frame(maxWidth: .infinity, minHeight: 44).background(Theme.chip, in: Capsule()) }
                    .buttonStyle(.plain)
                Button { decide(q, true) } label: { Text("Pode perguntar").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.onInk).frame(maxWidth: .infinity, minHeight: 44).background(Theme.ink, in: Capsule()) }
                    .buttonStyle(.plain)
            }
        }
    }

    private func answerFor(_ target: Person) -> some View {
        Button { withAnimation(.easeInOut(duration: 0.2)) { answeringFor = true } } label: {
            Text("Responder no lugar de \(target.name)").font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.text)
                .padding(.horizontal, 14).frame(minHeight: 36).background(Theme.chip, in: Capsule())
        }
        .buttonStyle(.plain)
    }

    private func decide(_ q: Question, _ ok: Bool) {
        Task { do { try await store.confirm(q, ok) } catch { store.problem = error.localizedDescription } }
    }
}

private extension AskCard {
    func with(mode: AskMode, badge: String, byline: String? = nil, extra: AnyView? = nil) -> AskCard {
        AskCard(messageId: messageId, questions: questions, saved: saved, mode: mode, badge: badge, byline: byline, answeredInText: answeredInText, extra: extra, onSent: onSent)
    }
}

// MARK: the conversation, without the card's echo

/// The message that sent a card's answers says nothing the card doesn't: in the conversation it
/// shows only what was written beyond them, or not at all. Found by the link the card keeps.
enum CardAnswers {
    /// The messages as the conversation shows them, and the text to show instead for the ones that sent a card.
    static func shown(_ all: [Message], isPerson: (Message) -> Bool) -> (messages: [Message], typed: [String: String]) {
        var linked: [String: String] = [:]
        for m in all { if let id = m.run?.answerMessage { linked[id] = m.run?.answerTyped ?? "" } }
        guard !linked.isEmpty else { return (all, [:]) }
        var typed: [String: String] = [:]
        let messages = all.filter { m in
            guard isPerson(m), let t = linked[m.id] else { return true }
            if t.isEmpty { return false }
            typed[m.id] = t
            return true
        }
        return (messages, typed)
    }
}
