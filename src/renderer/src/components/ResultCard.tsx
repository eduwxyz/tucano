// What a reply settled, as a card under it (entregar_resultado, src/core/result-card.ts): a title, where
// it stands, a few lines, and what could come next. A click on one of those sends it as my message in
// the same conversation, and the buttons rest once anyone wrote after it: the answer comes as the next reply.
import { useState, type ReactNode } from 'react'
import type { Message } from '../../../shared/types'
import { isLeve, messagesIn, sendMessage, useStore } from '../store'

export function ResultCard({ message }: { message: Message }): ReactNode {
  const leve = useStore(isLeve)
  const [sent, setSent] = useState<string | null>(null)
  // Someone already wrote after it (clicked here before, or answered in words): its moment has passed.
  const after = useStore((s) => messagesIn(s, message.conversationId).some((m) => m.author.kind === 'person' && m.at > (message.run?.endedAt ?? message.at)))
  const r = message.run?.result
  if (!r) return null
  const go = (action: string): void => {
    setSent(action)
    sendMessage(message.conversationId, action, [], message.threadId)
  }
  const button = (primary: boolean): string => (leve ? `lv-btn ${primary ? 'lv-btn--go' : ''} lv-btn--tall` : `btn ${primary ? 'btn--primary' : ''} btn--sm`)
  return (
    <section className="rcard" aria-label={r.title}>
      <header className="rcard__head">
        <h3 className="rcard__title">{r.title}</h3>
        {r.badge && <span className="rcard__badge">{r.badge}</span>}
      </header>
      <dl className="rcard__rows">
        {r.rows.map((row, i) => (
          <div key={i}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      {r.actions?.length ? (
        <div className="rcard__actions">
          {r.actions.map((a, i) => (
            <button key={a} className={button(i === 0)} disabled={sent !== null || after} onClick={() => go(a)}>
              {a}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  )
}
