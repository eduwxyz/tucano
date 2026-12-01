// The one question behind "follow without @": the person's message has no @, but they called an agent a
// moment ago. Does it go on with that agent? Asked of a classifier (Settings › Classifiers), and only after the
// deterministic rules (src/shared/continuation.ts) found an agent to ask about.
import type { ClassifierConfig } from '../shared/classifiers'
import { L } from '../shared/lang'
import type { Agent } from '../shared/types'
import { ask, type ClassifierQuestion } from './classifiers'

export const FOLLOW_RUN_AT = 0.75 // at least this: the agent answers, as if it had been called
export const FOLLOW_OFFER_AT = 0.4 // from here to the line above: the person is asked ("Chamar?")
const TIMEOUT_MS = 4000

// How likely the last line of the transcript goes on with `agent`; undefined when the classifier fails.
export async function decideFollow(opts: {
  target: ClassifierConfig
  key: string
  agent: Pick<Agent, 'name' | 'handle'>
  transcript: { who: string; text: string }[]
  fetch?: typeof fetch
}): Promise<number | undefined> {
  const name = opts.agent.name
  const questions: ClassifierQuestion[] = [
    {
      name: 'follow',
      type: 'choice',
      instructions: L(
        `A última mensagem da conversa continua o papo com ${name} (o agente que respondeu antes), ou é de outro assunto ou pra outras pessoas?`,
        `Does the last message of the conversation go on with ${name} (the agent that answered before), or is it about something else or for other people?`
      ),
      criteria: {
        continua: L(
          `A última mensagem continua a conversa com ${name}: pede algo a ele, corrige, responde ou acrescenta ao que ele fez.`,
          `The last message goes on with ${name}: it asks them something, corrects, answers or adds to what they did.`
        ),
        pessoas: L('A última mensagem fala com ou sobre outras pessoas do grupo.', 'The last message talks to or about other people in the group.'),
        encerra: L('A última mensagem agradece, diz ok ou fecha o assunto, sem pedir nada.', 'The last message thanks, says ok or closes the subject, asking nothing.'),
        novo: L(`A última mensagem é de um assunto novo, que não é pra ${name}.`, `The last message is a new subject that is not for ${name}.`)
      }
    }
  ]
  const state = opts.transcript.map((l) => `${l.who}: ${l.text}`).join('\n')
  const answers = await ask({ target: opts.target, key: opts.key, state, questions, timeoutMs: TIMEOUT_MS, fetch: opts.fetch })
  if ('error' in answers) return undefined
  const a = answers['follow']
  if (typeof a?.probabilities?.['continua'] === 'number') return a.probabilities['continua']
  return a?.choice === undefined ? undefined : a.choice === 'continua' ? 1 : 0
}
