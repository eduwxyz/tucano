// What came back: each question with how many chose each thing, what was written, and the emails left.
import { useEffect, useState, type ReactNode } from 'react'
import type { PanelDoc, StepDoc } from '../shared/panels'
import { results, type Results } from './api'

const words = (w: { pt?: string; en?: string } | undefined): string => w?.pt ?? w?.en ?? ''

export function Replies({ panel }: { panel: PanelDoc }): ReactNode {
  const [got, setGot] = useState<Results | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => void results(panel.id).then(setGot, () => setGot({ results: [], emails: [] })), [panel.id])
  if (!got) return null
  if (!got.results.length && !got.emails.length) return <p className="pp-none">Ninguém respondeu ainda.</p>
  return (
    <div className="pp-replies">
      {panel.steps.map((s) => {
        const said = got.results.filter((r) => r.step === s.id)
        return said.length ? <Question key={s.id} step={s} said={said} /> : null
      })}
      {got.emails.length > 0 && (
        <section>
          <header>
            <h3>{got.emails.length === 1 ? '1 e-mail' : `${got.emails.length} e-mails`}</h3>
            <button className="btn btn--sm" onClick={() => void navigator.clipboard.writeText(got.emails.map((e) => e.email).join('\n')).then(() => setCopied(true))}>{copied ? 'Copiados' : 'Copiar todos'}</button>
          </header>
          <ul>{got.emails.map((e) => <li key={e.email}>{e.email}</li>)}</ul>
        </section>
      )}
    </div>
  )
}

function Question({ step, said }: { step: StepDoc; said: Results['results'] }): ReactNode {
  const { ask } = step
  const pressed = said.filter((r) => r.value.startsWith('go:') && ask?.kind !== 'text')
  const rest = said.filter((r) => !pressed.includes(r))
  const button = (v: string): string => words(step.buttons?.find((b) => v === `go:${b.do === 'open' ? 'link' : b.to}`)?.label) || v
  const bars =
    ask?.kind === 'choice' || ask?.kind === 'many'
      ? ask.options.map((o) => ({ label: words(o.label), n: rest.find((r) => r.value === o.id)?.answers ?? 0 }))
      : ask?.kind === 'rating'
        ? [5, 4, 3, 2, 1].map((n) => ({ label: String(n), n: rest.find((r) => r.value === String(n))?.answers ?? 0 }))
        : []
  const all = [...bars, ...pressed.map((r) => ({ label: `Clicou em “${button(r.value)}”`, n: r.answers }))]
  const total = bars.reduce((sum, b) => sum + b.n, 0)
  const most = Math.max(1, ...all.map((b) => b.n))
  return (
    <section>
      <h3>{words(step.title)}</h3>
      {all.map((b) => (
        <div className="pp-row" key={b.label}>
          <span>{b.label}</span>
          <i><b style={{ width: `${(b.n / most) * 100}%` }} /></i>
          <em>{b.n}{total > 0 && bars.includes(b) && <small> {Math.round((b.n / total) * 100)}%</small>}</em>
        </div>
      ))}
      {ask?.kind === 'text' && <ul>{rest.map((r) => <li key={r.value}>{r.value}{r.answers > 1 && ` (${r.answers})`}</li>)}</ul>}
    </section>
  )
}
