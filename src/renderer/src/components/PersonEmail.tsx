// A person's email on a Tucano server (the Tucano account signs them in with it) and, for whoever looks
// after them, "Pedir e-mail": write the email they'll sign in with, the same trust as an invite. The
// Tucano sends no email of its own, so once saved it hands over a message to pass on to them.
import { useState, type ReactNode } from 'react'
import { accountEmail } from '../../../shared/account-email'
import { L } from '../../../shared/lang'
import type { Person } from '../../../shared/types'
import { setPersonEmail, toast } from '../store'

export function PersonEmail({ person, can, leve = false }: { person: Person; can: boolean; leve?: boolean }): ReactNode {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(person.email ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('') // set once saved: what to send them
  const name = person.name.trim().split(/\s+/)[0] ?? person.name
  const btn = leve ? 'lv-btn lv-btn--small' : 'btn btn--sm'
  const go = leve ? 'lv-btn lv-btn--small lv-btn--go' : 'btn btn--primary btn--sm'
  const quiet = leve ? 'lv-btn lv-btn--small lv-btn--quiet' : 'btn btn--ghost btn--sm'

  const save = (): void => {
    const email = accountEmail(value)
    if (!email) return setError(L('ui.account.invalidEmail'))
    setBusy(true)
    setError('')
    void setPersonEmail(person.id, email).then(
      () => {
        setBusy(false)
        setEditing(false)
        setMessage(L('ui.account.askMessage', { address: location.host, email }))
      },
      (e: unknown) => (setBusy(false), setError(e instanceof Error ? e.message : String(e)))
    )
  }
  const copy = (): void =>
    void navigator.clipboard?.writeText(message).then(
      () => toast(L('ui.account.copied')),
      () => toast(message)
    )

  if (editing)
    return (
      <form className="person-email person-email--edit" onSubmit={(e) => (e.preventDefault(), save())}>
        <label htmlFor={`email-${person.id}`} className="person-email__label">
          {L('ui.account.emailOf', { name })}
        </label>
        <input id={`email-${person.id}`} type="email" autoFocus required maxLength={254} value={value} disabled={busy} onChange={(e) => (setValue(e.target.value), setError(''))} />
        <button type="submit" className={go} disabled={busy}>
          {L('ui.account.save')}
        </button>
        <button type="button" className={quiet} disabled={busy} onClick={() => (setEditing(false), setError(''), setValue(person.email ?? ''))}>
          {L('ui.account.cancel')}
        </button>
        {error && <span className="person-email__error" role="alert">{error}</span>}
      </form>
    )

  return (
    <span className="person-email">
      {person.email ? <span className="muted small">{person.email}</span> : <span className={leve ? 'lvt-ptag' : 'tag'}>{L('ui.account.noEmail')}</span>}
      {person.email && person.emailBy && <span className={leve ? 'lvt-ptag' : 'tag'}>{L('ui.account.notConfirmedYet')}</span>}
      {/* An email they showed is theirs is theirs to change: writing another would let its holder in as them. */}
      {can && (!person.email || person.emailBy) && (
        <button type="button" className={person.email ? quiet : btn} onClick={() => (setEditing(true), setMessage(''))}>
          {person.email ? L('ui.account.change') : L('ui.account.ask')}
        </button>
      )}
      {message && (
        <span className="person-email__sent" role="status">
          <span>{L('ui.account.sendThis', { name })}</span>
          <q>{message}</q>
          <span className="person-email__actions">
            <button type="button" className={btn} onClick={copy}>
              {L('ui.account.copyMessage')}
            </button>
            <button type="button" className={quiet} onClick={() => setMessage('')}>
              {L('ui.account.close')}
            </button>
          </span>
        </span>
      )}
    </span>
  )
}
