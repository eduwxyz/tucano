// One page of what the team knows, as Leve reads it (prototype "O que o time sabe · Uma página"):
// a tile and the title, who changed it last, and the page in sections whose "Label: value" lines
// read as rows. "Editar" opens the wiki's own editor, where everything can be changed.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { WikiPage as Page } from '../../../../shared/types'
import { call } from '../../rpc'
import { navigate, useStore } from '../../store'
import { ReplyText } from '../Conversation'
import { WikiView } from '../Wiki'
import { Icon } from '../ui'
import { useNow } from './hooks'
import { ago, sectionsOf } from './leve-data'

export function LeveWikiPage({ title }: { title: string }): ReactNode {
  const rev = useStore((s) => s.wikiRev)
  const agents = useStore((s) => s.agents)
  const now = useNow()
  const [page, setPage] = useState<Page | null | undefined>(undefined)
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    let on = true
    void call('wikiPage', { title })
      .then((p: unknown) => on && setPage(p as Page))
      .catch(() => on && setPage(null))
    return () => {
      on = false
    }
  }, [title, rev])
  const back = (
    <button className="lv-back" onClick={() => (editing ? setEditing(false) : navigate({ kind: 'arquivos', tab: 'sabe' }))}>
      <Icon name="chevronBack" size={15} /> {editing ? title : L('O que o time sabe', 'What the team knows')}
    </button>
  )
  if (editing)
    return (
      <div className="lv-page lv-mid">
        {back}
        <div className="lv-inside">
          <WikiView />
        </div>
      </div>
    )
  if (page === undefined) return <div className="lv-page lv-wiki" />
  if (!page)
    return (
      <div className="lv-page lv-wiki">
        {back}
        <p className="lv-calm">{L('Essa página não existe mais.', 'This page no longer exists.')}</p>
      </div>
    )
  const who = page.updatedBy === 'me' ? L('Você', 'You') : page.updatedBy === 'outside' ? L('Outro app', 'Another app') : (agents.find((a) => a.id === page.updatedBy)?.name ?? L('O time', 'The team'))
  return (
    <div className="lv-page lv-wiki">
      <div className="lv-wiki__top">
        {back}
        <button className="lv-btn" onClick={() => setEditing(true)}>
          {L('Editar', 'Edit')}
        </button>
      </div>
      <header className="lv-wiki__head">
        <span className="lv-wiki__tile" aria-hidden>
          <Icon name="book" size={24} />
        </span>
        <div>
          <h1 className="lv-wiki__title">{page.title}</h1>
          <p className="lv-wiki__by">{L(`${who} atualizou ${ago(page.updatedAt, now)}.`, `${who} updated it ${ago(page.updatedAt, now)}.`)}</p>
        </div>
      </header>
      {sectionsOf(page.body).map((s, i) => (
        <section key={i} className="lv-wiki__sec">
          {s.title && <h2>{s.title}</h2>}
          {s.blocks.map((b, j) =>
            b.kind === 'row' ? (
              <div key={j} className="lv-wiki__row">
                <span>{b.label}</span>
                <span>
                  <ReplyText text={b.value} />
                </span>
              </div>
            ) : (
              <div key={j} className="md lv-wiki__text">
                <ReplyText text={b.text} />
              </div>
            )
          )}
        </section>
      ))}
    </div>
  )
}
