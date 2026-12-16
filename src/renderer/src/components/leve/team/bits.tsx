// Leve with a team: the pieces its pages share. A person's face (a circle with their initials, as an
// agent's is a rounded square with eyes), the words for a role, a sheet over the page, and a pill that
// turns on and off.
import { useEffect, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import type { Person } from '../../../../../shared/types'
import { initials, personName, useStore, type State } from '../../../store'

// The warm, pale colours people wear, by who they are: the same person, the same colour, everywhere.
const FACES = ['#dcd4c7', '#e3ddf5', '#d6e4f2', '#e6dfd2', '#f3dcd6', '#d9ead6', '#f1e3c4', '#d6e9ec', '#ecd9ec', '#dfe3d0', '#e8dccc', '#d8dff0']
export function faceColor(id: string): string {
  let n = 0
  for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) >>> 0
  return FACES[n % FACES.length]!
}

export function PersonFace({ id, name, size = 36 }: { id: string; name?: string; size?: number }): ReactNode {
  const shown = useStore((s) => name ?? personName(s, id))
  const picture = useStore((s) => s.people.find((p) => p.id === id)?.picture)
  return (
    <span className={`lvt-face ${picture ? 'has-photo' : ''}`} aria-hidden style={{ width: size, height: size, fontSize: Math.max(9.5, Math.round(size * 0.36)), background: faceColor(id) }}>
      {picture ? <img className="lvt-face__photo" src={picture} alt="" /> : initials(shown.replace(/\s*\((saiu|left)\)$/, ''))}
    </span>
  )
}

// What a person is here, in Leve's words (Completo says Dono, Admin, Membro).
export const roleWords = (role: Person['role']): string => (role === 'owner' ? L('ui.leve.team.bits.owner') : role === 'admin' ? L('ui.leve.team.bits.looksAfterTucano') : L('ui.leve.team.bits.worksHere'))
export const roleLine = (role: Person['role']): string =>
  role === 'owner'
    ? L('ui.leve.team.bits.everythingIncludingPicking')
    : role === 'admin'
      ? L('ui.leve.team.bits.setsUpColleaguesLinksServices')
      : L('ui.leve.team.bits.asksMakesGroupsAndRoutines')
// "Trabalha aqui · cuida do comercial · vê tudo": an invite (or whoever came in with one) in a line.
export const inviteLine = (role: Exclude<Person['role'], 'owner'>, about: string, picked: boolean): string =>
  [roleWords(role), about.trim(), role === 'member' && picked ? L('ui.leve.team.inviteSheets.seesOnlyWhatYouPicked') : L('ui.leve.team.inviteSheets.seesEverything')].filter(Boolean).join(' · ')
// The line under a person's name: what they do here ("Financeiro"), or what they are.
export const personLine = (p: Pick<Person, 'role' | 'about'>): string => (p.role === 'owner' ? roleWords('owner') : p.about.trim() || roleWords(p.role))
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] || name

// Everyone but me, by name.
export const othersOf = (s: Pick<State, 'people' | 'you'>): Person[] => s.people.filter((p) => p.id !== s.you).sort((a, b) => a.name.localeCompare(b.name))

// A sheet over the page: the page stays behind a veil, Esc or a click outside closes it.
export function Sheet({ title, lead, onClose, children, wide, id = 'lvt-sheet-title', form }: { title: string; lead?: string; onClose: () => void; children: ReactNode; wide?: boolean; id?: string; form?: () => void }): ReactNode {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const inner = (
    <>
      <div className="lvt-sheet__head">
        <h2 id={id} className="lvt-sheet__title">
          {title}
        </h2>
        {lead && <p className="lvt-sheet__lead">{lead}</p>}
      </div>
      {children}
    </>
  )
  return (
    <div className="lv-sheet" role="presentation" onClick={onClose}>
      {form ? (
        <form
          className={`lv-sheet__box lvt-sheet ${wide ? 'lvt-sheet--wide' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby={id}
          onClick={(e) => e.stopPropagation()}
          onSubmit={(e) => {
            e.preventDefault()
            form()
          }}
        >
          {inner}
        </form>
      ) : (
        <div className={`lv-sheet__box lvt-sheet ${wide ? 'lvt-sheet--wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id} onClick={(e) => e.stopPropagation()}>
          {inner}
        </div>
      )}
    </div>
  )
}

// A pill that is on or off: a person or a colleague picked for something.
export function Pick({ on, onChange, children, disabled }: { on: boolean; onChange: (on: boolean) => void; children: ReactNode; disabled?: boolean }): ReactNode {
  return (
    <button type="button" className={`lvt-pick ${on ? 'is-on' : ''}`} aria-pressed={on} disabled={disabled} onClick={() => onChange(!on)}>
      {children}
    </button>
  )
}

// One of a few choices, each with a line saying what it means.
export function Choice({ on, pick, title, text }: { on: boolean; pick: () => void; title: string; text?: string }): ReactNode {
  return (
    <button type="button" role="radio" aria-checked={on} className={`lvt-choice ${on ? 'is-on' : ''}`} onClick={pick}>
      <span className="lvt-choice__dot" aria-hidden>
        <span />
      </span>
      <span className="lvt-choice__text">
        <strong>{title}</strong>
        {text && <span>{text}</span>}
      </span>
    </button>
  )
}

// A calm note in blue: something worth knowing, nothing to do about it.
export function Calm({ children }: { children: ReactNode }): ReactNode {
  return <div className="lvt-calm">{children}</div>
}
