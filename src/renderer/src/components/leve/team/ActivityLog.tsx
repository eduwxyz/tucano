// Quem fez o quê: the team's log as Leve reads it, newest first. Who came in, who left, who approved and
// who changed what in the company; never what people say to each other. Only whoever looks after the
// Tucano gets here (the core checks again).
import { useEffect, useState, type ReactNode } from 'react'
import { L, locale } from '../../../../../shared/lang'
import type { ActivityEntry } from '../../../../../shared/types'
import { loadActivity, removedPeople, toast, useStore } from '../../../store'
import { message as errorText } from '../../Invite'
import { activityText } from '../../People'
import { Icon } from '../../ui'
import { useNow } from '../hooks'
import { ago } from '../leve-data'
import { Calm, PersonFace } from './bits'
import { activityWords } from './shared-data'

// How many the core sends at a time: a full page means there may be older ones.
const PAGE = 50

export function ActivityLog(): ReactNode {
  const people = useStore((s) => s.people)
  const agents = useStore((s) => s.agents)
  const now = useNow()
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  // Whoever left keeps their name in what they did.
  const [removed, setRemoved] = useState<Map<string, string>>(new Map())
  const load = (before?: number): void => {
    setBusy(true)
    void loadActivity(before ? { before } : {}).then(
      (page) => {
        setEntries((cur) => (before ? [...(cur ?? []), ...page] : page))
        setMore(page.length >= PAGE)
        setBusy(false)
      },
      (e: unknown) => {
        toast(errorText(e))
        setEntries((cur) => cur ?? [])
        setBusy(false)
      }
    )
  }
  useEffect(() => load(), [])
  useEffect(() => void removedPeople().then((r) => setRemoved(new Map(r.map((p) => [p.id, p.name]))), () => {}), [])
  const person = (id: string): string | undefined => people.find((p) => p.id === id)?.name ?? removed.get(id)
  const name = (id?: string): string => (id ? (person(id) ?? L('Alguém', 'Someone')) : 'Tucano')
  const words = (e: ActivityEntry): string =>
    activityWords(e, { person, agent: (id) => agents.find((a) => a.id === id)?.name, date: (at) => new Date(at).toLocaleDateString(locale(), { day: 'numeric', month: 'numeric' }) }) ?? activityText(e, { people, agents }, removed)
  return (
    <div className="lvt-log">
      <div className="lvt-log__head">
        <p className="lvt-log__lead">{L('Quem entrou, saiu, aprovou e mudou o quê na empresa.', 'Who came in, left, approved and changed what in the company.')}</p>
        <span className="lvt-only">
          <Icon name="lock" size={13} /> {L('Só quem cuida do Tucano', 'Only who looks after Tucano')}
        </span>
      </div>
      <Calm>{L('Aqui nunca aparece o que as pessoas conversam.', 'What people say to each other never shows up here.')}</Calm>
      {entries === null ? (
        <p className="lv-calm">{L('Abrindo…', 'Opening…')}</p>
      ) : entries.length === 0 ? (
        <p className="lv-calm">{L('Nada por aqui ainda.', 'Nothing here yet.')}</p>
      ) : (
        <div className="lv-card lvt-rows" role="list" aria-label={L('Quem fez o quê', 'Who did what')}>
          {entries.map((e) => (
            <div key={e.id} role="listitem" className="lvt-rows__row lvt-log__row">
              {e.personId ? (
                <PersonFace id={e.personId} name={name(e.personId)} size={32} />
              ) : (
                <span className="lvt-log__app" aria-hidden>
                  <Icon name="clock" size={15} />
                </span>
              )}
              <span className="lvt-log__text">
                <strong>{name(e.personId)}</strong> {words(e)}
              </span>
              <span className="lvt-log__when">{ago(e.at, now)}</span>
            </div>
          ))}
        </div>
      )}
      {more && (
        <button className="lv-btn lvt-log__more" disabled={busy} onClick={() => load(entries?.at(-1)?.at)}>
          {busy ? L('Abrindo…', 'Opening…') : L('Ver mais', 'See more')}
        </button>
      )}
    </div>
  )
}
