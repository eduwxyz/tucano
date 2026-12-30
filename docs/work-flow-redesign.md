# Work flow redesign: one request, one place

A design reference for how work that starts from a person's request should look and behave in Tucano. It comes from a full review of one real working morning in a development workspace: 20 requests, traced from the message the person wrote to every reply, hand-off, answer card and conversation they touched, and how each one looked in the app.

Each case below describes the real screen and two proposals for the same screen; [What this PR builds](#what-this-pr-builds) says which parts are in the app now. **Proposal A** is the first version. **Proposal B** refines it. Both were mocked up on the app's own saved DOM and CSS, with the real data of that morning, changing only what the proposal changes.

## What the morning showed

The team shipped 9 good PRs in about 3 hours. The problem was the way there:

- **Work leaves the conversation where it was asked for.** 38 of 121 agent replies landed somewhere other than the conversation the person used. One request produced 29 replies in 7 conversations, 6 of them where the person was. Hand-offs go to the receiving agent's DM, and that DM then looks empty to the person.
- **Status isn't always true.** Six empty replies counted as done, and the requesting agent had to ask again. "1 com falha" and "2 com falha" show in red on runs that succeeded. Two requests stayed `running` with nothing working. A stop order was answered by a new run of the agent ("Parei"), while the run already working went on and pushed 5 commits two minutes later.
- **Too much to read.** About 129,000 characters of agent text in 3 hours. 26 of 35 agent-to-agent requests were written in English, averaging 1,466 characters, and they show in full in the person's thread. The merge channel shows the requests to post, not the PR lines.
- **The same question comes back.** One answer card was asked 3 times in 11 minutes. Two agents asked the same release question in two conversations. The person's answer becomes a message of their own (`• Question → Answer`).

## Principles

1. **One place.** Everything a request sets off lives in a work card in the conversation where it was asked. Agents talk to each other below it.
2. **True status.** "Done" only with a result. An empty reply is a failure and retries on its own. Stopped means every run of the request stopped.
3. **Read little.** The result in two lines, detail on demand. Agent-to-agent requests are folded, one line each, in the person's language.
4. **Decide once.** A question comes with context and a recommendation, never twice, never from two agents. "Explain better" rewrites the same card. The answer stays in the card.

## The ten cases

### 1. A big request in a channel

- **Today:** a truncated summary and seven identical "terminou em…" chips, one of them an empty reply.
- **A:** a work card: title, state ("Espera seu merge"), the result in two lines, steps by agent, PRs and actions.
- **B:** the steps on a connected vertical timeline with each agent's name written out, the result in a warm block, a clear primary action.

### 2. Backstage inside the thread

- **Today:** a 1,900-character request to QA, in English, fills the thread. An empty reply shows only "Trabalhou por 44s". With the thread open, the channel name disappears from the header.
- **A:** one folded line per agent with "Ver pedido". The empty reply says it is retrying. The "runs on your computer" tag becomes an icon so the name stays.
- **B:** the parallel requests grouped in one sheet with durations, the retry as a quiet one-line event, verdict pills on the review.

### 3. The same question three times

- **Today:** cards without context, answered twice with "Outra coisa: não tá claro".
- **A:** one card with the why, an example, the recommended option marked, and "Explica melhor" as an option.
- **B:** a short explanation with a side-by-side comparison of the two numbers (an illustrative example), "Pedir outra explicação" moved out of the choices.

### 4. Work that lands in another channel

- **Today:** two screens of instructions from the Tech Lead to the Dev, in a channel the person wasn't using for this request.
- **A:** one line: who, what, and where it came from, pointing to the work card in the origin channel.
- **B:** an integrated hand-off sheet with the origin channel and "Abrir cartão da tarefa".

### 5. The agent DM that looks empty

- **Today:** "O que você precisa?", although the reviewer ran 8 jobs that day.
- **A:** what the agent did today, the state and the conversation each request came from. A click opens the thread where it happened.
- **B:** the agent's profile with a summary of the day, and the one item that needs the person on top.

### 6. The merge channel

- **Today:** requests from the Tech Lead to the Reviewer to post, in English. The PR lines are hidden in threads.
- **A:** a queue in merge order, one line per PR saying what it does, what was checked, and a Merge button.
- **B:** only the next PR is primary, dependent PRs read "Após #976", checks as plain ticks.

### 7. Who joined, what was cancelled, what is left

- **Today:** "Tech Lead entrou: …" without a reason, a cancelled card that stays, the person's answer echoed as a bubble, five loose chips at the end.
- **A:** the auto-join says why. The cancelled card and the echo go. The end is a card that says "Encerrado por você", with what stopped and what is left.
- **B:** the same card on the timeline, dashed for interrupted steps, with the open PR attached.

### 8. A failure that isn't one

- **Today:** "2 com falha" in red on a run that succeeded, and two long requests to the Reviewer and QA.
- **A:** "1 passo refeito" in grey (red only for what needs action), the requests folded.
- **B:** the retry as a small pill, the requests in one compact sheet, the verdict on top of the review.

### 9. Two hours of silence

- **Today:** after the person's answer, nothing in the channel until their next request; 23 replies happened in five agents' DMs.
- **A:** the work card in place, with the steps that ran elsewhere, including two empty replies that retried.
- **B:** the PRs attached to the card and a clean "Abrir #pra-merge".

### 10. A stop that didn't stop

- **Today:** the stop order was answered by a new run ("Parei") while the running one delivered the changes, and the app then pulled QA into the thread.
- **A:** "Tarefa parada por você às 10:52": the run in progress is interrupted, and nobody else is called.
- **B:** a stop banner with a clear icon and a "Thread pausada · ninguém será chamado" divider with Resume.

## What to build, in order

| Change | Size | Where |
|---|---|---|
| **Stop interrupts every run of the request, and confirms only after that.** A message to a busy agent must not start a second run beside the one working. | M | `src/core/runs.ts`, `src/core/jobs.ts`, `src/core/delegations.ts` |
| **An empty reply is a failure that retries on its own.** The Antigravity engine accepts an empty answer when a tool ran in the turn. | S | `src/core/runs.ts`, `src/core/engines/antigravity.ts` |
| **A hand-off stays in the origin conversation**, as part of the request, not in the receiver's DM. | M | `src/core/delegations.ts`, `src/renderer/src/components/Conversation.tsx` |
| The work card: plan, who does what, state, result. Replaces the thread card's chip stack and the progress messages. | L | `Conversation.tsx`, `src/core/jobs.ts` |
| Agent-to-agent requests folded, in the person's language, with "Ver pedido". | S | `Conversation.tsx` |
| Answer cards with context, a recommendation and "explain better"; the answer stays in the card. | M | `src/shared/questions.ts`, `runs.ts` (`ask_user`) |
| Don't ask an open question again on the same subject. | S | `runs.ts` (`ask_user`) |
| A tool to post in another channel, with permission. | S | agent tools in `runs.ts` |
| The merge channel as a queue of PRs. | M | new message type and component |
| System notes in plain words; auto-join says why. | S | `Conversation.tsx`, `src/core/router.ts` |
| "With failure" only when something failed in the end. | S | run step summary |
| An agent's DM lists what it received and did. | M | `Conversation.tsx` |
| Keep the channel name visible when a thread is open. | S | `src/renderer/src/styles.css` |

The first three are the ones to do first: they decide whether the person can trust what the screen says.

## What this PR builds

- **Stop and steering.** A message written in a thread where its agent is working goes into that work at the reply's next tool call; no second reply of the same agent starts beside it. If the reply ends first, the message gets its own reply after it (case 10).
- **True status.** A reply that worked and ended without a word goes on once by itself to write the answer, and fails the second time. The reply after an approval stays in the same job. Steps that errored on a reply that ended well show in grey (cases 1, 2, 8, 9).
- **The work card.** The thread card shows the request's title, one state for the whole work and its steps as a timeline (cases 1, 7, 9).
- **Folded requests.** Requests between agents fold into one line in channels and threads, as in DMs (cases 2, 4, 6).
- **Answer cards.** An optional context per decision and a "Não entendi" button (case 3).
- **The agent's DM** lists what it did in the last 24 hours (case 5).
- **Posting in another channel.** `post_in_channel` lets an agent post its own message in a channel it's in, so a merge line is a real message there (case 6).
- **Plain notes and header.** "O Tucano chamou X: motivo"; the channel name stays visible with a thread open (cases 2, 7, 8).

Not in this PR: a hand-off landing in the origin conversation when the receiver isn't a member there (today it goes to the receiver's DM, which keeps private conversations private), a merge queue with its own Merge buttons, and deduplicating open questions across agents beyond the tool's instruction.
