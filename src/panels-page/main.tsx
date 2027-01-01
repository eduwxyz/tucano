// tucano.sh/paineis/: where the panels the app shows are written, sent and read (docs/panels.md). For whoever is in the
// site's LOJA_ADMINS; the page itself holds nothing, and the site refuses the rest.
import '@fontsource-variable/inter/opsz.css'
import '../renderer/src/styles.css'
import '../renderer/src/skins.css'
import '../renderer/src/panels.css'
import './page.css'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { PanelCard } from '../renderer/src/components/PanelCard'
import { Icon, TucaMark } from '../renderer/src/components/ui'
import { setLang } from '../shared/lang'
import { langsOf, panelIn, readPanel, type PanelDoc, type PanelLang } from '../shared/panels'
import { ApiError, enter, erase, leave, list, save, sendCode, setState, type PanelState, type Row } from './api'
import { Editor } from './Editor'
import { Replies } from './Replies'
import { TEMPLATES } from './templates'

setLang('pt')
document.documentElement.dataset['skin'] = 'mata'
const STATE: Record<PanelState, string> = { draft: 'Rascunho', live: 'No ar', ended: 'Encerrado' }
const wrong = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

function App(): ReactNode {
  const [rows, setRows] = useState<Row[] | null | undefined>(undefined) // null: signed out
  const load = useCallback(() => list().then(setRows, (e: unknown) => (e instanceof ApiError && e.status === 404 ? setRows(null) : setRows([]))), [])
  useEffect(() => void load(), [load])
  if (rows === undefined) return null
  return rows === null ? <SignIn onIn={load} /> : <Desk rows={rows} reload={load} onOut={() => void leave().finally(() => setRows(null))} />
}

function SignIn({ onIn }: { onIn: () => Promise<void> }): ReactNode {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const go = async (e: { preventDefault: () => void }): Promise<void> => {
    e.preventDefault()
    setError('')
    try {
      if (!sent) return void (await sendCode(email), setSent(true))
      await enter(email, code)
      await onIn()
      setError('Esse e-mail não cuida dos painéis.')
    } catch (x) {
      setError(wrong(x))
    }
  }
  return (
    <form className="pp-in" onSubmit={(e) => void go(e)}>
      <TucaMark size={64} />
      <h1>Painéis do Tucano</h1>
      <p>{sent ? `Mandei um código pra ${email}.` : 'Entre com o e-mail de quem cuida do Tucano.'}</p>
      {sent ? <input key="code" inputMode="numeric" autoComplete="one-time-code" autoFocus aria-label="Código" placeholder="Código" value={code} onChange={(e) => setCode(e.target.value)} /> : <input key="email" type="email" autoFocus aria-label="E-mail" placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} />}
      <button className="btn btn--primary">{sent ? 'Entrar' : 'Receber o código'}</button>
      {error && <small role="alert">{error}</small>}
    </form>
  )
}

interface Draft { panel: PanelDoc; saved?: Row }

function Desk({ rows, reload, onOut }: { rows: Row[]; reload: () => Promise<void>; onOut: () => void }): ReactNode {
  const [open, setOpen] = useState<Draft | null>(rows[0] ? { panel: rows[0].panel, saved: rows[0] } : null)
  const [tab, setTab] = useState<'write' | 'read'>('write')
  const [step, setStep] = useState(0)
  const [lang, setLangTo] = useState<PanelLang>('pt')
  const [dark, setDark] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    document.documentElement.dataset['theme'] = dark ? 'dark' : 'light'
  }, [dark])
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(''), 5_000)
    return () => clearTimeout(t)
  }, [note])
  const start = (d: Draft | null): void => (setOpen(d), setStep(0), setTab('write'), setNote(''))
  const changed = !!open && (!open.saved || !same(open.panel, open.saved.panel))
  const leaveOk = (): boolean => !changed || !open?.saved || window.confirm('As mudanças deste painel não foram salvas. Sair assim mesmo?')
  // Two panels never share a name: the answers of one would be the other's.
  const fresh = (p: PanelDoc): Draft => {
    let id = p.id
    for (let n = 2; rows.some((r) => r.id === id); n++) id = `${p.id}-${n}`
    return { panel: structuredClone({ ...p, id }) }
  }
  const errors = useMemo(() => (open ? readPanel(open.panel).errors : []), [open])
  const does = async (f: () => Promise<unknown>, done: string): Promise<void> => {
    setBusy(true)
    try {
      await f()
      await reload()
      setNote(done)
    } catch (e) {
      setNote(e instanceof ApiError && e.fields.length ? `Falta: ${e.fields.join(', ')}` : `Não deu certo: ${wrong(e)}`)
    } finally {
      setBusy(false)
    }
  }
  const keep = async (): Promise<Row> => {
    const { panel } = open!
    const { state } = await save(panel, !open!.saved)
    const row: Row = { id: panel.id, panel, state, liveAt: open!.saved?.liveAt ?? null, people: open!.saved?.people ?? 0, emails: open!.saved?.emails ?? 0 }
    setOpen({ panel, saved: row })
    return row
  }
  const to = async (state: 'live' | 'ended'): Promise<void> => {
    if (state === 'live' && changed) await keep()
    await setState(open!.panel.id, state)
    setOpen((o) => o && { ...o, saved: { ...o.saved!, panel: o.panel, state } })
  }
  const state = open?.saved?.state ?? 'draft'
  const both = open ? langsOf(open.panel) : []
  return (
    <div className="pp">
      <aside className="pp-side">
        <header>
          <TucaMark size={30} />
          <b>Painéis</b>
          <button className="icon-btn" aria-label={dark ? 'Claro' : 'Escuro'} onClick={() => setDark(!dark)}>
            <Icon name={dark ? 'sun' : 'moon'} />
          </button>
        </header>
        <button className="btn btn--primary" onClick={() => leaveOk() && start(null)}>
          <Icon name="plus" size={15} /> Novo painel
        </button>
        <nav>
          {rows.map((r) => (
            <button key={r.id} aria-current={open?.saved?.id === r.id} onClick={() => leaveOk() && start({ panel: r.panel, saved: r })}>
              <i className={`is-${r.state}`} />
              <span>
                {r.panel.steps[0]?.title.pt ?? r.id}
                <small>
                  {STATE[r.state]}
                  {r.people > 0 && ` · ${r.people} ${r.people === 1 ? 'resposta' : 'respostas'}`}
                </small>
              </span>
            </button>
          ))}
        </nav>
        <button className="pp-out" onClick={onOut}>Sair</button>
      </aside>
      {!open ? (
        <main className="pp-new">
          <h1>Começar de quê?</h1>
          <div>
            {TEMPLATES.map((t) => (
              <button key={t.name} onClick={() => start(fresh(t.panel))}>
                <span className="pp-mini" inert>
                  {langsOf(t.panel).length ? <PanelCard panel={{ ...panelIn(t.panel, 'pt'), place: 'corner' }} skin="mata" deeds={NOTHING} /> : <Icon name="plus" size={34} />}
                </span>
                <b>{t.name}</b>
                <small>{t.about}</small>
              </button>
            ))}
          </div>
        </main>
      ) : (
        <>
          <main className="pp-main">
            <div className="pp-bar">
              <div className="pp-tabs" role="tablist">
                <button role="tab" aria-selected={tab === 'write'} onClick={() => setTab('write')}>Painel</button>
                <button role="tab" aria-selected={tab === 'read'} disabled={!open.saved} onClick={() => setTab('read')}>Respostas{open.saved?.people ? ` ${open.saved.people}` : ''}</button>
              </div>
              <span className={`pp-state is-${state}`}>{STATE[state]}</span>
              {note && <span className="pp-note" role="status">{note}</span>}
              <span className="grow" />
              {state === 'draft' && open.saved && <button className="btn btn--ghost" disabled={busy} onClick={() => window.confirm('Apagar este rascunho?') && void does(() => erase(open.panel.id).then(() => start(null)), 'Apagado.')}>Apagar</button>}
              {state === 'live' && <button className="btn" disabled={busy} onClick={() => void does(() => to('ended'), 'Encerrado: ninguém mais vê.')}>Encerrar</button>}
              {(changed || !open.saved) && <button className="btn" disabled={busy || errors.length > 0} onClick={() => void does(keep, state === 'live' ? 'Atualizado no ar.' : 'Salvo.')}>{state === 'live' ? 'Atualizar no ar' : 'Salvar'}</button>}
              {state !== 'live' && <button className="btn btn--primary" disabled={busy || errors.length > 0} onClick={() => window.confirm('Colocar no ar? Quem se encaixa começa a ver em até meia hora.') && void does(() => to('live'), 'No ar. Os apps pegam em até meia hora.')}>{state === 'ended' ? 'Colocar no ar de novo' : 'Colocar no ar'}</button>}
            </div>
            {tab === 'write' ? <Editor panel={open.panel} onChange={(panel) => setOpen({ ...open, panel })} fixed={!!open.saved} lang={lang} onLang={setLangTo} step={step} onStep={setStep} errors={errors} others={rows.filter((r) => r.id !== open.panel.id).map((r) => r.panel)} /> : <Replies panel={open.panel} />}
          </main>
          <Preview panel={open.panel} lang={lang} step={step} whole={both.includes(lang)} />
        </>
      )}
    </div>
  )
}

const NOTHING = { answer: () => {}, open: () => {}, screen: () => {}, close: () => {} }

// The app's own component, on the step being written. Pressing it walks it as a person would.
function Preview({ panel, lang, step, whole }: { panel: PanelDoc; lang: PanelLang; step: number; whole: boolean }): ReactNode {
  const [turn, setTurn] = useState(0)
  const [did, setDid] = useState('')
  const view = useMemo(() => panelIn(panel, lang), [panel, lang])
  const at = view.steps[step]?.id ?? view.steps[0]!.id
  const again = (what: string): void => (setDid(what), setTurn((n) => n + 1))
  setLang(lang)
  return (
    <aside className={`pp-stage is-${panel.place}`}>
      <div>
        <PanelCard key={`${at} ${lang} ${turn}`} panel={view} skin="mata" start={at} deeds={{ answer: (_, v) => setDid(`Respondeu: ${v.join(', ')}`), open: (u) => setDid(`Abre ${u}`), screen: (s) => setDid(`Abre a tela: ${s}`), close: (f) => again(f ? 'Fim do painel' : 'Fechou') }} />
      </div>
      <small>{did || (whole ? 'Clique pra testar, como no app' : lang === 'en' ? 'Sem o inglês inteiro, só aparece em português' : 'Faltam textos em português')}</small>
    </aside>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
