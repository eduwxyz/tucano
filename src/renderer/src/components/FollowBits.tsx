// Following a conversation without an @ (src/shared/continuation.ts), as the screens show it: the line
// over the field that says who may reply (and Esc keeps it among people), the pill under a reply that
// came from a follow, and the question only the writer sees when the core wasn't sure.
import type { ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { followAccept, followDecline, useStore, agentById, isMine, messageById, type Agent, type Message } from '../store'
import { AgentAvatar } from './ui'
import { PersonFace } from './leve/team/bits'

export type FollowChipState =
  | { mode: 'agent'; agent: Pick<Agent, 'name' | 'color'> & Partial<Pick<Agent, 'kind' | 'customColor' | 'picture' | 'avatar' | 'avatarFinish'>>; question: boolean }
  | { mode: 'quiet' }
  | { mode: 'people'; person: { id: string; name: string }; agentName: string }

const first = (name: string): string => name.split(' ')[0] ?? name

// Over the field. Clicking it does what Esc does. `aria-live` stays on the wrapper so a change is read out.
export function FollowChip({ chip, onToggle }: { chip: FollowChipState | undefined; onToggle: () => void }): ReactNode {
  return (
    <div className="follow-chip-wrap" aria-live="polite">
      {chip?.mode === 'agent' && (
        <button type="button" className="follow-chip" onMouseDown={(e) => e.preventDefault()} onClick={onToggle}>
          <AgentAvatar agent={chip.agent} size={18} still />
          <span className="follow-chip__text">{chip.question ? L(`Sua resposta vai para ${first(chip.agent.name)}`, `Your answer goes to ${first(chip.agent.name)}`) : L(`${first(chip.agent.name)} pode responder`, `${first(chip.agent.name)} may reply`)}</span>
          <kbd>Esc</kbd>
          <span className="follow-chip__aside">{L('só pras pessoas', 'people only')}</span>
        </button>
      )}
      {chip?.mode === 'quiet' && (
        <button type="button" className="follow-chip follow-chip--quiet" onMouseDown={(e) => e.preventDefault()} onClick={onToggle}>
          {L('Só pras pessoas', 'People only')}
          <span className="follow-chip__aside">· {L('Esc volta', 'Esc undoes')}</span>
        </button>
      )}
      {chip?.mode === 'people' && (
        <div className="follow-chip follow-chip--people">
          <PersonFace id={chip.person.id} name={chip.person.name} size={18} />
          <span className="follow-chip__text">{L(`Só ${first(chip.person.name)} · ${first(chip.agentName)} não responde`, `Just ${first(chip.person.name)} · ${first(chip.agentName)} won't reply`)}</span>
        </div>
      )}
    </div>
  )
}

// Under a message: the pill and "not for X" under a reply that continued a conversation (the "not for" only
// while it works, and only for whoever it answers), and "Was this for X?" under my own message when the core
// wasn't sure (only the writer gets it).
export function FollowMessageBits({ message }: { message: Message }): ReactNode {
  const run = message.run
  const agent = useStore((s) => (message.author.kind === 'agent' ? agentById(s, message.author.id) : undefined))
  const mineToStop = useStore((s) => {
    if (message.author.kind !== 'agent' || !run?.followed || run.status !== 'working') return false
    const asked = run.replyTo ? messageById(s, run.replyTo, message.conversationId) : undefined
    return !asked || (asked.author.kind === 'person' && isMine(s, asked.author)) // no way to tell whose: everyone
  })
  const offer = useStore((s) => (message.author.kind === 'person' ? s.followOffers[message.id] : undefined))
  const offered = useStore((s) => (offer ? agentById(s, offer.agentId) : undefined))
  const name = first(agent?.name ?? L('o agente', 'the agent'))
  if (message.author.kind === 'agent' && run?.followed)
    return (
      <div className="follow-line">
        <span className="follow-pill">
          <span className="follow-pill__icon" aria-hidden="true">↳</span> {L('continuou a conversa', 'kept the conversation going')}
        </span>
        {mineToStop && (
          <button type="button" className="link follow-line__stop" onClick={() => followDecline(message.id)}>
            {L(`não era pra ${name}`, `not for ${name}`)}
          </button>
        )}
      </div>
    )
  if (offer && offered)
    return (
      <div className="follow-offer" role="group" aria-label={L(`Era pra ${first(offered.name)}?`, `Was this for ${first(offered.name)}?`)}>
        <small>{L('só você vê', 'only you see this')}</small>
        <span className="follow-offer__ask">{L(`Era pra ${first(offered.name)}?`, `Was this for ${first(offered.name)}?`)}</span>
        <button type="button" className="btn btn--primary btn--sm" onClick={() => followAccept(message.id, offer.agentId)}>
          {L(`Chamar ${first(offered.name)}`, `Call ${first(offered.name)}`)}
        </button>
        <button type="button" className="btn btn--sm" onClick={() => followDecline(message.id)}>
          {L('Não', 'No')}
        </button>
      </div>
    )
  return null
}
