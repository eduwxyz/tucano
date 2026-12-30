// Writing a panel: how it looks, its steps, and who sees it. Every change is drawn beside it at once.
import type { ReactNode } from 'react'
import { AgentAvatar, AVATARS, Icon, TucaMark } from '../renderer/src/components/ui'
import { Landscape } from '../renderer/src/components/Landscape'
import { FACE_COLORS } from '../renderer/src/components/PanelCard'
import { PANEL_FACES, PANEL_SCENES, type AskDoc, type ButtonDoc, type PanelDoc, type PanelFace, type PanelLang, type PanelScene, type StepDoc, type WhoDoc, type Words } from '../shared/panels'

const SCENES: Record<PanelScene, string> = { own: 'Da pessoa', mata: 'Mata', praia: 'Praia', ipe: 'Ipê', sertao: 'Sertão', serra: 'Serra', cidade: 'Cidade', olinda: 'Olinda' }
const ASKS: [AskDoc['kind'] | '', string][] = [['', 'Nada, só o texto'], ['choice', 'Escolher uma'], ['many', 'Marcar várias'], ['rating', 'Nota de 1 a 5'], ['text', 'Escrever'], ['email', 'Deixar o e-mail'], ['qr', 'QR code pro celular'], ['list', 'Lista de pontos'], ['picture', 'Imagem']]
const DOES: [ButtonDoc['do'], string][] = [['next', 'Vai pra outro passo'], ['open', 'Abre um site'], ['screen', 'Abre uma tela do app'], ['close', 'Fecha']]
const SCREENS: [string, string][] = [['phone', 'Conectar o celular'], ['models', 'Modelos de IA'], ['servers', 'Servidores'], ['appearance', 'Aparência'], ['updates', 'Atualizações'], ['connectors', 'Conectores'], ['routines', 'Rotinas'], ['skills', 'Skills'], ['store', 'Loja'], ['feedback', 'Enviar feedback']]

const blankAsk = (kind: AskDoc['kind']): AskDoc => {
  if (kind === 'choice' || kind === 'many') return { kind, options: [{ id: 'a', label: {} }, { id: 'b', label: {} }] }
  if (kind === 'qr') return { kind, url: 'https://tucano.sh/' }
  if (kind === 'list') return { kind, items: [{}] }
  if (kind === 'picture') return { kind, data: '' }
  return { kind }
}
const slug = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)
const freeId = (used: string[], base: string): string => {
  let n = 1
  while (used.includes(`${base}${n}`)) n++
  return `${base}${n}`
}
// A copy without what was left empty: the format has no empty fields.
const without = <T extends object>(o: T, key: keyof T): T => {
  const { [key]: _, ...rest } = o
  return rest as T
}

export function Editor({ panel, onChange, fixed, lang, onLang, step: at, onStep, errors, others }: { panel: PanelDoc; onChange: (p: PanelDoc) => void; fixed: boolean; lang: PanelLang; onLang: (l: PanelLang) => void; step: number; onStep: (n: number) => void; errors: string[]; others: PanelDoc[] }): ReactNode {
  const index = Math.min(at, panel.steps.length - 1)
  const step = panel.steps[index]!
  const set = (patch: Partial<PanelDoc>): void => onChange({ ...panel, ...patch })
  const setStep = (s: StepDoc): void => set({ steps: panel.steps.map((x, i) => (i === index ? s : x)) })
  const addStep = (): void => {
    const id = freeId(panel.steps.map((s) => s.id), 'passo-')
    set({ steps: [...panel.steps, { id, title: {} }] })
    onStep(panel.steps.length)
  }
  // Whatever led to the step that goes leads to the next one instead.
  const dropStep = (): void => {
    const gone = step.id
    const unlink = <T extends { go?: string }>(o: T): T => (o.go === gone ? without(o, 'go') : o)
    const steps = panel.steps.filter((s) => s.id !== gone).map((s): StepDoc => ({
      ...s,
      ...(s.ask?.kind === 'choice' || s.ask?.kind === 'many' ? { ask: { ...s.ask, options: s.ask.options.map(unlink) } } : s.ask?.kind === 'rating' ? { ask: unlink(s.ask) } : {}),
      ...(s.buttons ? { buttons: s.buttons.map((b) => (b.do === 'next' && b.to === gone ? without(b, 'to') : b)) } : {})
    }))
    set({ steps })
    onStep(Math.max(0, index - 1))
  }
  return (
    <div className="pp-form">
      <section>
        <h3>Visual</h3>
        <div className="pp-scenes" role="radiogroup" aria-label="Paisagem">
          {PANEL_SCENES.map((s) => (
            <button key={s} role="radio" aria-checked={panel.scene === s} title={SCENES[s]} onClick={() => set({ scene: s })}>
              {s === 'own' ? <span className="pp-own"><Icon name="user" size={17} /></span> : <span className="skin-tile" data-skin={s}><Landscape skin={s} /></span>}
              <small>{SCENES[s]}</small>
            </button>
          ))}
        </div>
        <div className="pp-faces" role="radiogroup" aria-label="Personagem">
          {PANEL_FACES.map((f) => <button key={f} role="radio" aria-checked={panel.face === f} aria-label={f} onClick={() => set({ face: f })}><Face face={f} /></button>)}
        </div>
        <div className="pp-pick" role="radiogroup" aria-label="Lugar">
          <button role="radio" aria-checked={panel.place === 'corner'} onClick={() => set({ place: 'corner' })}>No canto</button>
          <button role="radio" aria-checked={panel.place === 'center'} onClick={() => set({ place: 'center' })}>No meio, com o fundo escurecido</button>
        </div>
      </section>

      <section>
        <header>
          <h3>Passos</h3>
          <div className="pp-pick" role="radiogroup" aria-label="Idioma dos textos">
            <button role="radio" aria-checked={lang === 'pt'} onClick={() => onLang('pt')}>Português</button>
            <button role="radio" aria-checked={lang === 'en'} onClick={() => onLang('en')}>Inglês</button>
          </div>
        </header>
        <div className="pp-steps" role="tablist">
          {panel.steps.map((s, i) => (
            <button key={s.id} role="tab" aria-selected={i === index} onClick={() => onStep(i)}>
              <b>{i + 1}</b>
              <span>{s.title[lang] || s.title.pt || 'Sem título'}</span>
            </button>
          ))}
          {panel.steps.length < 8 && <button aria-label="Mais um passo" onClick={addStep}><Icon name="plus" size={15} /></button>}
        </div>
        <Text label="Título" value={step.title} lang={lang} max={90} onChange={(title) => setStep({ ...step, title })} />
        <Text label="Texto" optional value={step.body ?? {}} lang={lang} max={400} long onChange={(body) => setStep(Object.keys(body).length ? { ...step, body } : without(step, 'body'))} />
        <label className="pp-field">
          <span>O que pede</span>
          <select value={step.ask?.kind ?? ''} onChange={(e) => setStep(e.target.value ? { ...step, ask: blankAsk(e.target.value as AskDoc['kind']) } : without(step, 'ask'))}>
            {ASKS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
        </label>
        {step.ask && <Ask ask={step.ask} lang={lang} steps={panel.steps} here={step.id} onChange={(ask) => setStep({ ...step, ask })} />}
        <Buttons buttons={step.buttons ?? []} lang={lang} steps={panel.steps} here={step.id} onChange={(buttons) => setStep(buttons.length ? { ...step, buttons } : without(step, 'buttons'))} />
        {panel.steps.length > 1 && <button className="pp-drop" onClick={dropStep}>Tirar este passo</button>}
      </section>

      <Who panel={panel} set={set} others={others} />

      <section>
        <h3>Nome interno</h3>
        <label className="pp-field">
          <span>Aparece nos números e nos links</span>
          <input value={panel.id} disabled={fixed} onChange={(e) => set({ id: slug(e.target.value) })} />
        </label>
      </section>
      {errors.length > 0 && <p className="pp-missing">Ainda falta: {[...new Set(errors.map(missing))].join('; ')}.</p>}
    </div>
  )
}

// The check speaks of fields; whoever writes, of steps.
function missing(e: string): string {
  const m = /^steps\.(\d+)\.?(title|body|ask|buttons)?/.exec(e)
  const what = { title: 'o título', body: 'o texto', ask: 'a pergunta', buttons: 'o botão' }
  if (m) return `${m[2] ? what[m[2] as keyof typeof what] : 'algo'} do passo ${Number(m[1]) + 1}`
  if (e.startsWith('no language')) return 'um idioma com todos os textos'
  if (e === 'who.min') return 'a versão com três números, como 0.9.3'
  return e === 'id' ? 'o nome interno' : e
}

export function Face({ face, size = 44 }: { face: PanelFace; size?: number }): ReactNode {
  const drawn = AVATARS.find((a) => a.id === face)
  return drawn ? <AgentAvatar still agent={{ name: '', color: 'sky', customColor: FACE_COLORS[face] ?? '#7FB6E6', avatar: drawn, avatarFinish: 'felt' }} size={size} /> : <TucaMark size={size - 6} />
}

function Text({ label, value, lang, max, long, optional, onChange }: { label: string; value: Words; lang: PanelLang; max: number; long?: boolean; optional?: boolean; onChange: (w: Words) => void }): ReactNode {
  const typed = value[lang] ?? ''
  const change = (t: string): void => onChange(t ? { ...value, [lang]: t } : without(value, lang))
  const other = lang === 'en' ? value.pt : undefined
  return (
    <label className="pp-field">
      <span>{label}{optional && <small> (se quiser)</small>}</span>
      {long ? <textarea rows={2} maxLength={max} placeholder={other} value={typed} onChange={(e) => change(e.target.value)} /> : <input maxLength={max} placeholder={other} value={typed} onChange={(e) => change(e.target.value)} />}
    </label>
  )
}

function Goes({ to, steps, here, onChange }: { to: string | undefined; steps: StepDoc[]; here: string; onChange: (to: string | undefined) => void }): ReactNode {
  return (
    <select aria-label="Leva pra" value={to ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">Passo seguinte</option>
      {steps.map((s, i) => s.id !== here && <option key={s.id} value={s.id}>{`Passo ${i + 1}: ${(s.title.pt ?? s.title.en ?? '').slice(0, 28)}`}</option>)}
      <option value="end">Fecha o painel</option>
    </select>
  )
}

function Ask({ ask, lang, steps, here, onChange }: { ask: AskDoc; lang: PanelLang; steps: StepDoc[]; here: string; onChange: (a: AskDoc) => void }): ReactNode {
  if (ask.kind === 'choice' || ask.kind === 'many') {
    const { options } = ask
    const put = (i: number, o: (typeof options)[number]): void => onChange({ ...ask, options: options.map((x, j) => (j === i ? o : x)) })
    return (
      <div className="pp-options">
        {options.map((o, i) => (
          <div key={o.id}>
            <input aria-label={`Opção ${i + 1}`} maxLength={80} placeholder={(lang === 'en' && o.label.pt) || `Opção ${i + 1}`} value={o.label[lang] ?? ''} onChange={(e) => put(i, { ...o, label: e.target.value ? { ...o.label, [lang]: e.target.value } : without(o.label, lang) })} />
            {ask.kind === 'choice' && <Goes to={o.go} steps={steps} here={here} onChange={(go) => put(i, go ? { ...o, go } : without(o, 'go'))} />}
            <button className="icon-btn" aria-label="Tirar a opção" disabled={options.length <= 2} onClick={() => onChange({ ...ask, options: options.filter((_, j) => j !== i) })}><Icon name="x" size={14} /></button>
          </div>
        ))}
        {options.length < 6 && <button className="pp-add" onClick={() => onChange({ ...ask, options: [...options, { id: freeId(options.map((o) => o.id), 'opcao-'), label: {} }] })}><Icon name="plus" size={14} /> Opção</button>}
      </div>
    )
  }
  if (ask.kind === 'rating')
    return (
      <div className="pp-two">
        <Text label="Embaixo do 1" optional value={ask.low ?? {}} lang={lang} max={30} onChange={(low) => onChange(Object.keys(low).length ? { ...ask, low } : without(ask, 'low'))} />
        <Text label="Embaixo do 5" optional value={ask.high ?? {}} lang={lang} max={30} onChange={(high) => onChange(Object.keys(high).length ? { ...ask, high } : without(ask, 'high'))} />
      </div>
    )
  if (ask.kind === 'text') return <Text label="Dica dentro do campo" optional value={ask.hint ?? {}} lang={lang} max={80} onChange={(hint) => onChange(Object.keys(hint).length ? { ...ask, hint } : without(ask, 'hint'))} />
  if (ask.kind === 'qr') return <label className="pp-field"><span>Endereço que o celular abre</span><input value={ask.url} onChange={(e) => onChange({ ...ask, url: e.target.value })} /></label>
  if (ask.kind === 'list')
    return (
      <div className="pp-options">
        {ask.items.map((t, i) => (
          <div key={i}>
            <input aria-label={`Ponto ${i + 1}`} maxLength={100} placeholder={(lang === 'en' && t.pt) || `Ponto ${i + 1}`} value={t[lang] ?? ''} onChange={(e) => onChange({ ...ask, items: ask.items.map((x, j) => (j !== i ? x : e.target.value ? { ...x, [lang]: e.target.value } : without(x, lang))) })} />
            <button className="icon-btn" aria-label="Tirar o ponto" disabled={ask.items.length <= 1} onClick={() => onChange({ ...ask, items: ask.items.filter((_, j) => j !== i) })}><Icon name="x" size={14} /></button>
          </div>
        ))}
        {ask.items.length < 5 && <button className="pp-add" onClick={() => onChange({ ...ask, items: [...ask.items, {}] })}><Icon name="plus" size={14} /> Ponto</button>}
      </div>
    )
  if (ask.kind === 'picture') return <label className="pp-field"><span>Imagem</span><input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && void shrink(e.target.files[0]).then((data) => onChange({ ...ask, data }))} /></label>
  return null
}

// A picture small enough to go inside the panel, which every app reads: 816 px is the card's width twice.
async function shrink(file: File): Promise<string> {
  const picture = await createImageBitmap(file)
  for (const [side, quality] of [[816, 0.86], [816, 0.7], [600, 0.6]] as const) {
    const by = Math.min(1, side / picture.width)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(picture.width * by)
    canvas.height = Math.round(picture.height * by)
    canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height)
    const data = canvas.toDataURL('image/webp', quality)
    if (data.length < 390_000) return data
  }
  return ''
}

function Buttons({ buttons, lang, steps, here, onChange }: { buttons: ButtonDoc[]; lang: PanelLang; steps: StepDoc[]; here: string; onChange: (b: ButtonDoc[]) => void }): ReactNode {
  const put = (i: number, b: ButtonDoc): void => onChange(buttons.map((x, j) => (j === i ? b : x)))
  return (
    <div className="pp-options">
      <span className="pp-label">Botões{buttons.length === 2 && <small> (o segundo é o destacado)</small>}</span>
      {buttons.map((b, i) => (
        <div key={i}>
          <input aria-label={`Botão ${i + 1}`} maxLength={40} placeholder={(lang === 'en' && b.label.pt) || 'O que diz'} value={b.label[lang] ?? ''} onChange={(e) => put(i, { ...b, label: e.target.value ? { ...b.label, [lang]: e.target.value } : without(b.label, lang) })} />
          <select aria-label="O que faz" value={b.do} onChange={(e) => put(i, { label: b.label, do: e.target.value as ButtonDoc['do'], ...(e.target.value === 'open' ? { to: 'https://tucano.sh/' } : e.target.value === 'screen' ? { to: 'phone' } : {}) })}>
            {DOES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
          {b.do === 'next' && <Goes to={b.to} steps={steps} here={here} onChange={(to) => put(i, to ? { ...b, to } : without(b, 'to'))} />}
          {b.do === 'open' && <input aria-label="Endereço" value={b.to ?? ''} onChange={(e) => put(i, { ...b, to: e.target.value })} />}
          {b.do === 'screen' && <select aria-label="Tela" value={b.to} onChange={(e) => put(i, { ...b, to: e.target.value })}>{SCREENS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>}
          <button className="icon-btn" aria-label="Tirar o botão" onClick={() => onChange(buttons.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button>
        </div>
      ))}
      {buttons.length < 2 && <button className="pp-add" onClick={() => onChange([...buttons, { label: {}, do: 'next' }])}><Icon name="plus" size={14} /> Botão</button>}
    </div>
  )
}

function Who({ panel, set, others }: { panel: PanelDoc; set: (p: Partial<PanelDoc>) => void; others: PanelDoc[] }): ReactNode {
  const { who } = panel
  const put = <K extends keyof WhoDoc>(key: K, value: WhoDoc[K] | undefined): void => set({ who: value === undefined ? without(who, key) : { ...who, [key]: value } })
  const number = (key: 'days' | 'sent', label: string): ReactNode => <label className="pp-field"><span>{label}</span><input type="number" min={0} placeholder="Tanto faz" value={who[key] ?? ''} onChange={(e) => put(key, e.target.value === '' ? undefined : Math.max(0, Math.round(Number(e.target.value))))} /></label>
  const yesNo = (key: 'phone' | 'routines', label: string): ReactNode => (
    <label className="pp-field">
      <span>{label}</span>
      <select value={who[key] === undefined ? '' : String(who[key])} onChange={(e) => put(key, e.target.value === '' ? undefined : e.target.value === 'true')}>
        <option value="">Tanto faz</option>
        <option value="true">Já tem</option>
        <option value="false">Ainda não tem</option>
      </select>
    </label>
  )
  const some = <T extends string>(key: 'os' | 'surface', label: string, of: [T, string][]): ReactNode => {
    const on = (who[key] ?? []) as string[]
    return (
      <div className="pp-field">
        <span>{label}</span>
        <div className="pp-pick">
          {of.map(([v, t]) => (
            <button key={v} role="checkbox" aria-checked={!on.length || on.includes(v)} onClick={() => {
              const next = (on.length ? on : of.map(([x]) => x)).includes(v) ? (on.length ? on : of.map(([x]) => x)).filter((x) => x !== v) : [...on, v]
              put(key, (!next.length || next.length === of.length ? undefined : next) as never)
            }}>{t}</button>
          ))}
        </div>
      </div>
    )
  }
  const asked = others.flatMap((p) => p.steps.flatMap((s) => (s.ask?.kind === 'choice' || s.ask?.kind === 'many' ? s.ask.options.map((o) => ({ value: `${p.id} ${o.id}`, text: `“${o.label.pt ?? o.label.en ?? o.id}” em ${p.id}` })) : [])))
  return (
    <section>
      <h3>Quem vê</h3>
      <div className="pp-two">
        {some('os', 'Sistema', [['mac', 'Mac'], ['windows', 'Windows'], ['linux', 'Linux']])}
        {some('surface', 'Onde roda', [['desktop', 'Computador'], ['server', 'Servidor'], ['pro', 'Pro']])}
        <label className="pp-field">
          <span>Momento</span>
          <select value={who.failing ? 'failing' : who.happy ? 'happy' : ''} onChange={(e) => { const { failing: _f, happy: _h, ...rest } = who; set({ who: e.target.value ? { ...rest, [e.target.value]: true } : rest }) }}>
            <option value="">Qualquer hora calma</option>
            <option value="failing">Quando os agentes estão dando erro</option>
            <option value="happy">Logo depois de um agente terminar bem</option>
          </select>
        </label>
        <label className="pp-field">
          <span>Versão do app, a partir da</span>
          <input inputMode="decimal" placeholder="Qualquer uma com painéis" value={who.min ?? ''} onChange={(e) => put('min', e.target.value.trim() || undefined)} />
        </label>
        {yesNo('phone', 'Celular conectado')}
        {yesNo('routines', 'Rotina ligada')}
        {number('days', 'Usa há pelo menos (dias)')}
        {number('sent', 'Mandou pelo menos (mensagens)')}
        <label className="pp-field">
          <span>Respondeu antes</span>
          <select value={who.answered ? `${who.answered.panel} ${who.answered.choice}` : ''} onChange={(e) => { const [p, c] = e.target.value.split(' '); put('answered', p && c ? { panel: p, choice: c } : undefined) }}>
            <option value="">Tanto faz</option>
            {asked.map((a) => <option key={a.value} value={a.value}>{a.text}</option>)}
          </select>
        </label>
        <label className="pp-field">
          <span>Se fechar sem responder</span>
          <select value={panel.again ?? ''} onChange={(e) => set(e.target.value ? { again: Number(e.target.value) } : { again: undefined })}>
            <option value="">Não aparece mais</option>
            {[7, 14, 21, 30].map((d) => <option key={d} value={d}>{`Volta em ${d} dias, até 2 vezes`}</option>)}
          </select>
        </label>
        <label className="pp-field">
          <span>Ordem</span>
          <select value={panel.first ? '1' : ''} onChange={(e) => set({ first: e.target.value ? true : undefined })}>
            <option value="">Na vez dele</option>
            <option value="1">Passa na frente dos outros</option>
          </select>
        </label>
      </div>
      <p className="pp-hint">No máximo um painel por dia pra cada pessoa. Quem decide é o app, no computador dela: nada disso é enviado.</p>
    </section>
  )
}
