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

// Something of the wiki, read when the screen opens and again each time the wiki changes. A reading that fails is never an
// answer: `lost` says why ('' when nobody said), and what was read before stays.
interface WikiReading<T> {
  value: T | undefined
  lost: string | undefined
  asking: boolean
  retry: () => void
}
export function useWikiRead<T>(read: () => Promise<T>): WikiReading<T> {
  const rev = useStore((s) => s.wikiRev)
  const [value, setValue] = useState<T | undefined>(undefined)
  const [lost, setLost] = useState<string | undefined>(undefined)
  const [asking, setAsking] = useState(false)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let on = true
    const ended = (why: string | undefined): void => {
      setLost(why)
      setAsking(false)
    }
    read().then(
      (v) => {
        if (!on) return
        setValue(v)
        ended(undefined)
      },
      // With no answer, the transport speaks of an operation to look for in the conversation: a reading has none.
      (e: Error) => on && ended(e.message === L('ui.rpc.noConfirmation') ? '' : e.message)
    )
    return () => {
      on = false
    }
  }, [rev, tries])
  const retry = (): void => {
    setAsking(true)
    setTries((n) => n + 1)
  }
  return { value, lost, asking, retry }
}

// The button stays while it asks, and asks again if pressed: a reading that hangs isn't waited for.
export function WikiNotRead({ couldnt, reading: { lost, asking, retry } }: { couldnt: string; reading: WikiReading<unknown> }): ReactNode {
  if (lost === undefined) return null
  return (
    <p className="lv-calm" role="alert">
      {couldnt} {lost}{' '}
      <button className="lv-link" aria-busy={asking} onClick={retry}>
        {asking ? L('ui.leve.folder.opening') : L('ui.leve.folder.tryAgain')}
      </button>
    </p>
  )
}

// One per page: Files.tsx gives each title its own.
export function LeveWikiPage({ title }: { title: string }): ReactNode {
  const agents = useStore((s) => s.agents)
  const now = useNow()
  const reading = useWikiRead<Page | null>(() => call('wikiPage', { title }))
  const page = reading.value
  const [editing, setEditing] = useState(false)
  const back = (
    <button className="lv-back" onClick={() => (editing ? setEditing(false) : navigate({ kind: 'arquivos', tab: 'sabe' }))}>
      <Icon name="chevronBack" size={15} /> {editing ? title : L('ui.leve.wikiPage.whatTheTeamKnows')}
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
  if (page === undefined && reading.lost === undefined) return <div className="lv-page lv-wiki" />
  const notRead = <WikiNotRead couldnt={L('ui.leve.wikiPage.iCouldntOpenThisPage')} reading={reading} />
  if (!page)
    return (
      <div className="lv-page lv-wiki">
        {back}
        {notRead}
        {reading.lost === undefined && <p className="lv-calm">{L('ui.leve.wikiPage.thisPageNoLongerExists')}</p>}
      </div>
    )
  const who = page.updatedBy === 'me' ? L('ui.leve.wikiPage.you') : page.updatedBy === 'outside' ? L('ui.leve.wikiPage.anotherApp') : (agents.find((a) => a.id === page.updatedBy)?.name ?? L('ui.leve.wikiPage.team'))
  return (
    <div className="lv-page lv-wiki">
      <div className="lv-wiki__top">
        {back}
        <button className="lv-btn" onClick={() => setEditing(true)}>
          {L('ui.leve.wikiPage.edit')}
        </button>
      </div>
      {notRead}
      <header className="lv-wiki__head">
        <span className="lv-wiki__tile" aria-hidden>
          <Icon name="book" size={24} />
        </span>
        <div>
          <h1 className="lv-wiki__title">{page.title}</h1>
          <p className="lv-wiki__by">{L('ui.leve.wikiPage.whoUpdatedItAgo', { who, ago: ago(page.updatedAt, now) })}</p>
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
