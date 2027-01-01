// "Tirar <Nome> do Tucano?": what removing someone does, said before it is done.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import type { Person } from '../../../../../shared/types'
import { ownClick } from '../../../repeat-click'
import { removePerson, toast, useStore } from '../../../store'
import { Icon } from '../../ui'
import { message as errorText } from '../../Invite'
import { Sheet, firstName, roleWords } from './bits'
import { removalLines } from './people-data'

export function RemoveSheet({ person, onClose, onDone }: { person: Person; onClose: () => void; onDone: () => void }): ReactNode {
  const agents = useStore((s) => s.agents)
  const routines = useStore((s) => s.routines)
  const people = useStore((s) => s.people)
  const you = useStore((s) => s.you)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const name = firstName(person.name)
  const remove = (): void => {
    if (busy) return
    setBusy(true)
    removePerson(person.id)
      .then(() => {
        toast(L('ui.leve.team.peopleRemove.nameNoLongerHasAccessToTucano', { name }))
        onDone()
      })
      .catch((e: unknown) => {
        setError(errorText(e))
        setBusy(false)
      })
  }
  return (
    <Sheet title={L('ui.leve.team.peopleRemove.removeNameFromTucano', { name })} lead={[person.name, person.about.trim(), roleWords(person.role)].filter(Boolean).join(' · ')} onClose={onClose} id="lvt-remove">
      <div className="lvt-points">
        {removalLines(person, { agents, routines, people, you }).map((line) => (
          <div key={line.icon} className="lvt-point">
            <span className="lvt-point__icon" aria-hidden>
              <Icon name={line.icon} size={17} />
            </span>
            <span className="lvt-point__text">
              <strong>{line.title}</strong>
              <span>{line.text}</span>
            </span>
          </div>
        ))}
      </div>
      {error && <p className="lv-field__bad">{error}</p>}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
          {L('ui.leve.team.peopleRemove.cancel')}
        </button>
        {/* The sheet opens over the button pressed: the second click of a double click there may land on this one. */}
        <button type="button" className="lv-btn lv-btn--tall lvt-pbad" disabled={busy} onClick={ownClick(remove)}>
          {L('ui.leve.team.peopleRemove.removeName', { name })}
        </button>
      </div>
    </Sheet>
  )
}
