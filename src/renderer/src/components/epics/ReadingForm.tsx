// "Atualizar": the person takes a reading of a goal's number (or says whether its condition holds) right on
// the goal's card, when no agent takes them.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { Goal, Reading } from '../../../../shared/goals'
import { call } from '../../rpc'
import { toast } from '../../store'
import { act } from './epics'

export function ReadingForm({ goal, last, onClose }: { goal: Goal; last: Reading | undefined; onClose: () => void }): ReactNode {
  const check = goal.measure.how === 'check'
  const [value, setValue] = useState('')
  const [holds, setHolds] = useState<boolean | null>(null)
  const [note, setNote] = useState('')
  const [guard, setGuard] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const save = async (): Promise<void> => {
    const n = check ? (holds ? 1 : 0) : Number(value.replace(',', '.'))
    if (check ? holds === null : !value.trim() || !Number.isFinite(n)) return setError(check ? L('Escolha uma das duas respostas.', 'Pick one of the two answers.') : L('Escreva o número de hoje, só com dígitos.', "Type today's number, digits only."))
    const g = guard.trim() ? Number(guard.replace(',', '.')) : undefined
    if (g !== undefined && !Number.isFinite(g)) return setError(L('O valor da proteção precisa ser um número.', 'The guard value has to be a number.'))
    setError('')
    setBusy(true)
    const r = await act(() => call('addReading', { goalId: goal.id, value: n, ...(note.trim() ? { note: note.trim() } : {}), ...(g !== undefined ? { guardValue: g } : {}) }), L('Não consegui anotar.', "I couldn't save it."))
    setBusy(false)
    if (!r) return
    toast(L('Anotado. O gráfico já mudou.', 'Saved. The chart already changed.'))
    onClose()
  }

  return (
    <div className="ep-read" role="group" aria-label={L('Atualizar o objetivo', 'Update the goal')}>
      <div className="row">
        {check ? (
          <span className="bd-pick txt" role="group" aria-label={L('A condição vale?', 'Does the condition hold?')}>
            <button type="button" aria-pressed={holds === true} onClick={() => setHolds(true)}>{L('Vale', 'It holds')}</button>
            <button type="button" aria-pressed={holds === false} onClick={() => setHolds(false)}>{L('Ainda não vale', 'Not yet')}</button>
          </span>
        ) : (
          <label>
            {L('Quanto está agora?', 'Where is it now?')}
            <input type="number" step="any" inputMode="decimal" value={value} placeholder={last ? String(last.value) : ''} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void save()} autoFocus />
          </label>
        )}
        {goal.guard && (
          <label>
            {L(`${goal.guard.label} hoje`, `${goal.guard.label} today`)}
            <input type="number" step="any" inputMode="decimal" value={guard} placeholder={L('opcional', 'optional')} onChange={(e) => setGuard(e.target.value)} />
          </label>
        )}
      </div>
      <label>
        {check ? L('O que mostra isso? (opcional)', 'What shows it? (optional)') : L('Alguma observação? (opcional)', 'Any note? (optional)')}
        <textarea value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <div className="ep-err" role="alert">{error}</div>}
      <div className="row">
        <button className="bd-btn ink sm" disabled={busy} onClick={() => void save()}>{L('Anotar', 'Save')}</button>
        <button className="bd-btn quiet sm" disabled={busy} onClick={onClose}>{L('Cancelar', 'Cancel')}</button>
      </div>
    </div>
  )
}
