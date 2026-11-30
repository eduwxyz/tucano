// Under a message of a group, in Leve: the way to answer that message apart ("Responder"), or, once it has
// replies, how many and when the last came. It opens the replies on the side. Where the group keeps each
// message's replies inside it, the line also says how it ended, in the last reply's first words.
import type { ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import type { Message } from '../../../../../shared/types'
import { isMine, openThread, personName, useStore } from '../../../store'
import { Icon } from '../../ui'
import { clock, firstLine } from '../leve-data'
import { firstName } from './bits'

export function LeveReplyLink({ message, replies }: { message: Message; replies: Message[] }): ReactNode {
  const open = useStore((s) => s.panel?.kind === 'thread' && s.panel.id === message.id)
  const each = useStore((s) => !!s.conversations.find((c) => c.id === message.conversationId)?.threads)
  const seen = useStore((s) => s.threadSeen[message.id] ?? 0)
  const you = useStore((s) => s.you)
  const said = replies.filter((m) => m.author.kind !== 'system')
  const done = said.filter((m) => m.run?.status !== 'working')
  const last = done.at(-1)
  const lastWho = useStore((s) => {
    if (!last) return ''
    if (last.author.kind === 'agent') return s.agents.find((a) => a.id === (last.author as { id: string }).id)?.name ?? ''
    if (last.author.kind === 'person') return isMine(s, last.author) ? L('Você', 'You') : firstName(personName(s, last.author.id))
    return ''
  })
  const working = said.some((m) => m.run?.status === 'working')
  const waits = said.findLast((m) => m.run?.status === 'waiting_input' || m.run?.status === 'waiting_approval')
  const fresh = open ? 0 : done.filter((m) => !isMine({ you }, m.author) && (m.run?.endedAt ?? m.at) > seen).length
  if (said.length === 0)
    return (
      <button className={`lvt-reply ${open ? 'is-on' : ''}`} onClick={() => openThread(message.id)}>
        <Icon name="thread" size={13} /> {L('Responder', 'Reply')}
      </button>
    )
  const n = done.length
  return (
    <button className={`lvt-replies-link ${open ? 'is-on' : ''}`} onClick={() => openThread(message.id)}>
      {fresh > 0 && <span className="lv-dot" aria-label={L('Tem resposta nova', 'There is a new reply')} />}
      {each && last && lastWho && (
        <span className="lvt-replies-link__last">
          <strong>{lastWho}:</strong> {firstLine(last.text, 90)}
        </span>
      )}
      <span className="lvt-replies-link__count">
        {working
          ? L('Respondendo…', 'Replying…')
          : waits
            ? L('Esperando uma resposta', 'Waiting for an answer')
            : n === 0
              ? L('Responder', 'Reply')
              : `${L(`${n} ${n === 1 ? 'resposta' : 'respostas'}`, `${n} ${n === 1 ? 'reply' : 'replies'}`)}${last ? L(` · última às ${clock(last.run?.endedAt ?? last.at)}`, ` · last at ${clock(last.run?.endedAt ?? last.at)}`) : ''}`}
      </span>
    </button>
  )
}
