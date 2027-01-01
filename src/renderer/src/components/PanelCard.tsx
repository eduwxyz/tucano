// A panel as it looks: a place of Brazil, one of the characters behind the page's edge, and one thing at a time to
// read or answer. It knows nothing of the app around it (Panels.tsx says when it shows and what each press does), so the
// page where panels are written draws this same one (src/panels-page).
import qrcode from 'qrcode-generator'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { PanelScreen, PanelView, StepView } from '../../../shared/panels'
import type { Skin } from '../../../shared/skins'
import { Landscape } from './Landscape'
import { AgentAvatar, AVATARS, Icon, TucaMark } from './ui'

export const GOODBYE_MS = 5_000 // how long the last words stay
export interface PanelDeeds {
  // What was answered on a step. Whatever fails to go is the caller's to say: the panel goes on.
  answer: (step: string, value: string[]) => void
  open: (url: string) => void
  screen: (screen: PanelScreen) => void
  // by the X, or gone through to the end
  close: (finished: boolean) => void
  arrived?: (step: string) => void // on a step after the first
}

export const FACE_COLORS: Record<string, string> = { cloud: '#7FB6E6', star: '#F2B632', rocket: '#E8674A', controller: '#8B7BE0', chat: '#4FA98B', lightbulb: '#F2B632', magnifier: '#6A8FE0', mug: '#D9824B', sprout: '#6DAF5A', camera: '#7A8698', ghost: '#A79BE8', cat: '#E8965A', bunny: '#E59BB0', shield: '#5C9BD6', book: '#C77B58' }
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/
// A step with nothing to answer and nowhere to go: the goodbye.
const isEnd = (s: StepView): boolean => !s.buttons?.length && (!s.ask || s.ask.kind === 'list' || s.ask.kind === 'picture')

export function PanelCard({ panel, skin, deeds, start, more }: { panel: PanelView; skin: Skin | null; deeds: PanelDeeds; start?: string; more?: ReactNode }): ReactNode {
  const [at, setAt] = useState(start ?? panel.steps[0]!.id)
  const index = Math.max(0, panel.steps.findIndex((s) => s.id === at))
  const step = panel.steps[index]!
  const page = useRef<HTMLDivElement>(null)
  const first = useRef(true)
  // The next step takes the focus, or a keyboard would be left on a button that is gone.
  useEffect(() => {
    if (first.current) return void (first.current = false)
    page.current?.focus({ preventScroll: true })
    deeds.arrived?.(step.id)
  }, [step.id])
  const go = (to: string | undefined): void => {
    const next = to ? panel.steps.find((s) => s.id === to) : panel.steps[index + 1]
    if (to === 'end' || !next) deeds.close(true)
    else setAt(next.id)
  }
  const own = !skin || skin === 'papel' ? 'mata' : skin
  const scene = panel.scene === 'own' ? own : panel.scene
  const end = index > 0 && isEnd(step)
  const leave = useRef(deeds.close)
  leave.current = deeds.close
  useEffect(() => {
    if (!end) return
    const t = setTimeout(() => leave.current(true), GOODBYE_MS)
    return () => clearTimeout(t)
  }, [end])
  return (
    <section className={`panel-card is-${panel.place}`} role={panel.place === 'center' ? 'dialog' : 'complementary'} aria-modal={panel.place === 'center' || undefined} aria-label={step.title}>
      <div className="panel-card__scene skin-tile" data-skin={scene} aria-hidden>
        <Landscape skin={scene} />
        <Face panel={panel} happy={end} />
      </div>
      <button type="button" className="panel-card__x" aria-label={L('ui.panels.close')} onClick={() => deeds.close(end)}>
        <Icon name="x" size={15} />
      </button>
      <div className="panel-card__page" key={step.id} ref={page} tabIndex={-1} aria-live="polite">
        <Step step={step} more={index === 0 ? more : undefined} deeds={deeds} go={go} />
      </div>
    </section>
  )
}

function Face({ panel, happy }: { panel: PanelView; happy: boolean }): ReactNode {
  const drawn = useMemo(() => AVATARS.find((a) => a.id === panel.face), [panel.face])
  const [cheer, setCheer] = useState(false)
  useEffect(() => {
    if (!happy) return
    setCheer(true) // the plush cheers when what it was doing ends
    const t = setTimeout(() => setCheer(false), 60)
    return () => clearTimeout(t)
  }, [happy])
  return (
    <span className={`panel-card__face ${drawn ? '' : 'is-tuca'}`}>
      {drawn ? <AgentAvatar agent={{ name: '', color: 'sky', customColor: panel.color ?? FACE_COLORS[panel.face] ?? '#7FB6E6', avatar: drawn, avatarFinish: 'felt' }} size={124} busy={cheer} /> : <TucaMark size={96} happy={happy} />}
    </span>
  )
}

function Step({ step, more, deeds, go }: { step: StepView; more?: ReactNode; deeds: PanelDeeds; go: (to: string | undefined) => void }): ReactNode {
  const { ask, buttons = [] } = step
  const [picked, setPicked] = useState<string[]>([])
  const [text, setText] = useState('')
  const [wrong, setWrong] = useState(false)
  const said = (value: string[], to?: string): void => {
    deeds.answer(step.id, value)
    go(to)
  }
  const waits = ask?.kind === 'many' || ask?.kind === 'text' || ask?.kind === 'email'
  // The button that goes on sends what the step asked. A step that asks and brings none gets one of the app's.
  const send = (to?: string): void => {
    if (ask?.kind === 'many' && picked.length) return said(picked, to)
    if (ask?.kind === 'text' && text.trim()) return said([text.trim()], to)
    if (ask?.kind === 'email') {
      if (!EMAIL.test(text.trim())) return setWrong(true)
      return said([text.trim()], to)
    }
    go(to)
  }
  const next = buttons.find((b) => b.do === 'next')
  const shown = waits && !next ? [...buttons, { label: L('ui.panels.send'), do: 'next' as const }] : buttons
  return (
    <>
      <h2>{step.title}</h2>
      {step.body && <p>{step.body}</p>}
      {ask?.kind === 'choice' && (
        <div className="panel-card__options">
          {ask.options.map((o) => (
            <button key={o.id} type="button" className="panel-card__option" onClick={() => said([o.id], o.go)}>
              <span>{o.label}</span>
              <Icon name="chevron" size={15} />
            </button>
          ))}
        </div>
      )}
      {ask?.kind === 'many' && (
        <div className="panel-card__options">
          {ask.options.map((o) => {
            const on = picked.includes(o.id)
            return (
              <button key={o.id} type="button" role="checkbox" aria-checked={on} className="panel-card__option is-check" onClick={() => setPicked(on ? picked.filter((x) => x !== o.id) : [...picked, o.id])}>
                <i aria-hidden>{on && <Icon name="check" size={13} />}</i>
                <span>{o.label}</span>
              </button>
            )
          })}
        </div>
      )}
      {ask?.kind === 'rating' && (
        <div className="panel-card__rating">
          <div role="group" aria-label={step.title}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" onClick={() => said([String(n)], ask.go)}>
                {n}
              </button>
            ))}
          </div>
          {(ask.low || ask.high) && (
            <small>
              <span>{ask.low}</span>
              <span>{ask.high}</span>
            </small>
          )}
        </div>
      )}
      {ask?.kind === 'text' && <textarea rows={3} maxLength={2000} autoFocus aria-label={step.title} placeholder={ask.hint} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && send(next?.to)} />}
      {ask?.kind === 'email' && (
        <label className="panel-card__email">
          <input type="email" maxLength={254} autoFocus autoComplete="email" spellCheck={false} aria-label={L('ui.panels.yourEmail')} aria-invalid={wrong} placeholder={L('ui.panels.yourEmail')} value={text} onChange={(e) => (setText(e.target.value), setWrong(false))} onKeyDown={(e) => e.key === 'Enter' && send(next?.to)} />
          {wrong && <small role="alert">{L('ui.panels.checkTheEmail')}</small>}
        </label>
      )}
      {ask?.kind === 'qr' && <Code url={ask.url} />}
      {ask?.kind === 'list' && (
        <ul>
          {ask.items.map((t) => (
            <li key={t}>
              <Icon name="check" size={14} />
              <span>{t}</span>
            </li>
          ))}
        </ul>
      )}
      {ask?.kind === 'picture' && <img src={ask.data} alt="" />}
      {more && <div className="panel-card__more">{more}</div>}
      {shown.length > 0 && (
        <div className="panel-card__buttons">
          {shown.map((b, i) => (
            <button
              key={`${b.do} ${b.label}`}
              type="button"
              className={`btn ${i === shown.length - 1 ? 'btn--primary' : 'btn--ghost'}`}
              disabled={b.do === 'next' && waits && !(ask?.kind === 'many' ? picked.length : text.trim())}
              onClick={() => {
                if (b.do === 'next') return send(b.to)
                if (b.do === 'close') return deeds.close(false)
                deeds.answer(step.id, [`go:${b.do === 'open' ? 'link' : b.to}`])
                if (b.do === 'open') deeds.open(b.to!)
                else deeds.screen(b.to as PanelScreen)
                go(b.do === 'screen' ? 'end' : undefined)
              }}
            >
              {b.label}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

// The address for a phone's camera, drawn here.
function Code({ url }: { url: string }): ReactNode {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M')
    q.addData(url)
    q.make()
    return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true })
  }, [url])
  return <div className="panel-card__qr" role="img" aria-label={L('ui.panels.qrCode')} dangerouslySetInnerHTML={{ __html: svg }} />
}
