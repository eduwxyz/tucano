// The balloon of Tucano on screen: it opens beside what was clicked, with the face of who answers standing on
// its edge. First the Tuca's, with a field and a few ways to start; once the question is sent, the agent's the
// router picked (a click on the face picks another, before or after sending). The question lands in that agent's
// DM and the answer streams in here, where it can be replied to, a call allowed, a question answered, and a text
// put in the field it was written for. Left alone while the agent works, it waits as a face in the corner.
// Enter sends, Tab opens the agents, Esc closes, ⌘/Ctrl+Enter opens the DM in Tucano.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import remarkGfm from 'remark-gfm'
import { L, isLang, setLang } from '../../../shared/lang'
import { splitDraft, suggestionsFor, type AskPayload, type Suggestion } from '../../../shared/screen'
import type { ScreenAgent, ScreenAnswer, ScreenApproval, ScreenAsked } from '../../../shared/types'
import { agentHex, AgentAvatar, TucaMark } from '../components/ui'
import { StreamingMarkdown } from '../components/StreamingMarkdown'
import { ownClick } from '../repeat-click'

declare global {
  interface Window {
    tucanoAsk: {
      onShow: (cb: (payload: AskPayload) => void) => void
      onHidden: (cb: () => void) => void
      onPicked: (cb: (hit: Picked) => void) => void
      onMini: (cb: (mini: boolean) => void) => void
      call: (method: string, params?: unknown) => Promise<unknown>
      resize: (width: number, height: number) => void
      busy: (on: boolean) => void
      ring: (color: string) => void
      expand: () => void
      write: (text?: string) => Promise<boolean>
      copy: (text: string) => void
      area: () => void
      recording: (yes: boolean) => void
      close: () => void
      open: (conversationId: string) => void
    }
  }
}

type Picked = { name?: string; role?: string; editable?: true; area?: true } & Pick<AskPayload, 'grows' | 'max' | 'stand'>
type Turn = { question: string; asked?: ScreenAsked; answer?: ScreenAnswer }

const api = window.tucanoAsk
const call = <T,>(method: string, params?: unknown): Promise<T> => api.call(method, params) as Promise<T>
const going = (a?: ScreenAnswer): boolean => !a || a.state === 'waiting' || a.state === 'working'
const FACE = 46
const offer = (s: Suggestion): string =>
  ({
    better: () => L('ui.ask.s.better'),
    shorter: () => L('ui.ask.s.shorter'),
    mistakes: () => L('ui.ask.s.mistakes'),
    write: () => L('ui.ask.s.write'),
    explain: () => L('ui.ask.s.explain'),
    solve: () => L('ui.ask.s.solve'),
    why: () => L('ui.ask.s.why'),
    reply: () => L('ui.ask.s.reply'),
    summary: () => L('ui.ask.s.summary'),
    todo: () => L('ui.ask.s.todo')
  })[s]()
const UNREAD = 400 // a button that just appeared under the pointer takes no click meant for what was there

// The picture as sent: the window with what was clicked outlined in orange (the agent sees what was meant).
async function outlined(p: AskPayload): Promise<{ name: string; mime: string; data: string } | undefined> {
  if (!p.image) return undefined
  if (!p.outline) return { name: `${p.screen.app}.jpg`, mime: p.image.mime, data: p.image.data }
  const img = new Image()
  img.src = `data:${p.image.mime};base64,${p.image.data}`
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const g = canvas.getContext('2d')!
  g.drawImage(img, 0, 0)
  const k = Math.max(1, img.naturalWidth / 900)
  const pad = 3 * k
  g.strokeStyle = '#ff7a1a'
  g.lineWidth = 3 * k
  g.beginPath()
  g.roundRect(p.outline.x - pad, p.outline.y - pad, p.outline.w + pad * 2, p.outline.h + pad * 2, 6 * k)
  g.stroke()
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.86))
  const data = blob ? await new Promise<string>((r) => {
    const fr = new FileReader()
    fr.onload = () => r(String(fr.result).split(',')[1] ?? '')
    fr.readAsDataURL(blob)
  }) : ''
  return { name: `${p.screen.app}.jpg`, mime: 'image/jpeg', data }
}

const Up = (): ReactNode => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 19V5M6 11l6-6 6 6" />
  </svg>
)
const Out = (): ReactNode => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M8 16 17 7M9 7h8v8" />
  </svg>
)

function Field({ value, onChange, onSend, hint, reply, inputRef }: { value: string; onChange: (v: string) => void; onSend: () => void; hint: string; reply?: boolean; inputRef: RefObject<HTMLInputElement | null> }): ReactNode {
  const submit = (e: FormEvent): void => {
    e.preventDefault()
    onSend()
  }
  return (
    <form className={`ask-field ${reply ? 'ask-field--reply' : ''}`} onSubmit={submit}>
      <input ref={inputRef} value={value} placeholder={hint} aria-label={hint} spellCheck={false} autoComplete="off" onChange={(e) => onChange(e.target.value)} />
      <button type="submit" className={`ask-go ${value.trim() ? 'is-on' : ''}`} aria-label={L('ui.ask.send')} disabled={!value.trim()}>
        <Up />
      </button>
    </form>
  )
}

const Words = ({ children }: { children: string }): ReactNode => <StreamingMarkdown remarkPlugins={[remarkGfm]}>{children}</StreamingMarkdown>

// A call the agent asks leave for, said whole. "Change" says what, and the agent asks again with it changed.
function Allow({ approval, onDecide }: { approval: ScreenApproval; onDecide: (yes: boolean, reason?: string) => void }): ReactNode {
  const [changing, setChanging] = useState(false)
  const [reason, setReason] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const since = useRef(Date.now())
  const decide = (yes: boolean, why?: string) => ownClick(() => Date.now() - since.current > UNREAD && onDecide(yes, why))
  return (
    <>
      <div className="ask-say">{approval.why || L('ui.ask.mayI')}</div>
      <div className="ask-draft">
        <small>{approval.action} · {approval.connector}</small>
        {approval.lines.map((l) => (
          <p key={l.label} className="ask-line">
            <span>{l.label}</span> {l.value}
          </p>
        ))}
        {approval.texts.map((t) => (
          <p key={t.label} className="ask-text">{t.value}</p>
        ))}
      </div>
      {changing ? (
        <Field value={reason} onChange={setReason} onSend={() => reason.trim() && onDecide(false, reason.trim())} hint={L('ui.ask.whatToChange')} reply inputRef={input} />
      ) : (
        <div className="ask-acts">
          <button type="button" className="ask-yes" onClick={decide(true)}>{L('ui.ask.allow')}</button>
          <button type="button" onClick={() => (setChanging(true), requestAnimationFrame(() => input.current?.focus()))}>{L('ui.ask.change')}</button>
          <button type="button" className="ask-quiet" onClick={decide(false)}>{L('ui.ask.notNow')}</button>
        </div>
      )}
    </>
  )
}

// A text written for the field that was clicked: it goes there in the place of what it held, or to the clipboard
// where a program doesn't take it.
function Draft({ text, empty, field }: { text: string; empty: boolean; field: boolean }): ReactNode {
  const [said, setSaid] = useState<{ text: string; undo?: boolean }>()
  const put = async (): Promise<void> => {
    if (await api.write(text)) return setSaid({ text: L('ui.ask.textPut'), undo: true })
    api.copy(text)
    setSaid({ text: L('ui.ask.textCopied') })
  }
  return (
    <>
      <div className="ask-draft ask-text">{text}</div>
      {said ? (
        <div className="ask-said-done" role="status">
          {said.text}
          {said.undo && (
            <button type="button" className="ask-link" onClick={() => void api.write().then((ok) => setSaid({ text: ok ? L('ui.ask.undone') : L('ui.ask.notUndone') }))}>
              {L('ui.ask.undo')}
            </button>
          )}
        </div>
      ) : (
        <div className="ask-acts">
          {field && <button type="button" className="ask-yes" onClick={ownClick(() => void put())}>{empty ? L('ui.ask.putTextEmpty') : L('ui.ask.putText')}</button>}
          <button type="button" className={field ? undefined : 'ask-yes'} onClick={() => (api.copy(text), setSaid({ text: L('ui.ask.copied') }))}>{L('ui.ask.copy')}</button>
        </div>
      )}
    </>
  )
}

export function Ask(): ReactNode {
  const [p, setP] = useState<AskPayload | null>(null)
  const [agents, setAgents] = useState<ScreenAgent[]>([])
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState<string | undefined>() // picked by hand before sending
  const [turns, setTurns] = useState<Turn[]>([])
  const [picking, setPicking] = useState(false) // the card shows the agents
  const [sel, setSel] = useState(0)
  const [error, setError] = useState('')
  const [mini, setMini] = useState(false)
  const [landed, setLanded] = useState(0)
  const card = useRef<HTMLDivElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const following = useRef<string | undefined>(undefined)
  const latest = useRef<AskPayload | null>(null)
  const waiting = useRef<((p: AskPayload) => void)[]>([])

  useEffect(() => {
    const focus = (): void => void requestAnimationFrame(() => input.current?.focus())
    api.onShow((payload) => {
      if (isLang(payload.lang)) setLang(payload.lang)
      latest.current = payload
      if (!payload.pending) for (const w of waiting.current.splice(0)) w(payload)
      // The rest of what was read, or something else clicked: the same question, about it.
      if (payload.update) return setP(payload)
      following.current = undefined
      setP(payload)
      setText('')
      setChosen(undefined)
      setTurns([])
      setPicking(false)
      setError('')
      setMini(false)
      setLanded((n) => n + 1)
      focus()
      call<ScreenAgent[]>('screenAgents').then(setAgents, (e: Error) => setError(e.message))
    })
    // A click on screen, or an area drawn on it: the balloon is there at once, before the picture arrives.
    api.onPicked(({ grows, max, stand, name, role, editable, area }) => {
      setP((prev) => {
        if (!prev) return prev
        const { app, title, url } = prev.screen
        const place = { app, ...(title ? { title } : {}), ...(url ? { url } : {}) }
        const next: AskPayload = { ...prev, grows, max, stand, pending: true, screen: area ? { ...place, area: {} } : { ...place, element: { role: role ?? 'group', ...(name ? { name } : {}), ...(editable ? { editable } : {}) } } }
        latest.current = next
        return next
      })
      setPicking(false)
      setLanded((n) => n + 1)
      focus()
    })
    api.onMini((on) => {
      setMini(on)
      if (!on) focus()
    })
    api.onHidden(() => void (following.current = undefined))
  }, [])

  // The window follows the card's size (one frame at a time, so typing doesn't shake it). Each landing is a new card.
  useLayoutEffect(() => {
    const el = card.current
    if (!el) return
    let frame = 0
    // Its own size, not the one it has for a moment as it opens (ask-land scales it).
    const tell = (): void => api.resize(el.offsetWidth, el.offsetHeight)
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(tell)
    })
    ro.observe(el)
    tell()
    return () => (ro.disconnect(), cancelAnimationFrame(frame))
  }, [p?.id, mini, landed])

  const first = turns[0]?.asked
  const last = turns.at(-1)
  const answer = last?.answer
  const sent = turns.length > 0
  const working = sent && going(answer)
  const agentOf = (id?: string): ScreenAgent | undefined => agents.find((a) => a.id === id)
  const named = /^@([\p{L}\p{N}_.-]+)/u.exec(text)?.[1]?.toLowerCase()
  const who = agentOf(first?.agentId) ?? agentOf(chosen) ?? (named && !sent ? agents.find((a) => a.handle.toLowerCase() === named || a.name.toLowerCase() === named) : undefined)
  const name = who?.name ?? 'Tuca'
  const canMove = turns.length <= 1

  useEffect(() => void api.busy(sent && (working || answer?.state === 'asking')), [sent, working, answer?.state])
  useEffect(() => {
    if (first && who && who.kind !== 'tuca') api.ring(agentHex(who))
  }, [first?.messageId, who?.id])
  // What is being written stays in sight, and so does what comes after it.
  useEffect(() => {
    const el = scroll.current
    if (el && turns.length > 1) el.scrollTop = el.scrollHeight
  }, [turns.length, answer?.text])

  // The answer, as it comes: read often until it ends, and now and then while it waits on the person (they may
  // answer in Tucano).
  const follow = useCallback((messageId: string) => {
    following.current = messageId
    const tick = async (): Promise<void> => {
      if (following.current !== messageId) return
      let wait = 120
      try {
        const a = await call<ScreenAnswer>('screenAnswer', { messageId })
        if (following.current !== messageId) return
        setTurns((ts) => ts.map((t) => (t.asked?.messageId === messageId ? { ...t, answer: a } : t)))
        if (a.state === 'asking') wait = 1000
        else if (!going(a)) return void requestAnimationFrame(() => input.current?.focus())
      } catch (e) {
        return setError((e as Error).message)
      }
      setTimeout(() => void tick(), wait)
    }
    void tick()
  }, [])

  // Sent before the picture arrived: it waits for it a moment.
  const ready = async (): Promise<AskPayload | null> => {
    const now = latest.current
    if (!now?.pending) return now
    return Promise.race([new Promise<AskPayload>((r) => waiting.current.push(r)), new Promise<AskPayload | null>((r) => setTimeout(() => r(latest.current), 3000))])
  }

  const send = async (raw: string): Promise<void> => {
    if (!p || !raw.trim() || sent) return
    const question = raw.replace(/^@[\p{L}\p{N}_.-]+[\s,:]*/u, '').trim() || raw.trim()
    setTurns([{ question }])
    setText('')
    setError('')
    try {
      const now = (await ready()) ?? p
      const image = await outlined(now)
      const r = await call<ScreenAsked>('screenAsk', { text: raw, screen: now.screen, ...(image ? { image } : {}), ...(chosen ? { agentId: chosen } : {}) })
      setTurns([{ question, asked: r }])
      follow(r.messageId)
    } catch (e) {
      setTurns([])
      setText(raw)
      setError((e as Error).message)
    }
  }

  const sendMore = async (raw: string): Promise<void> => {
    const q = raw.trim()
    if (!p || !q || !first || working) return
    setText('')
    setError('')
    setTurns((ts) => [...ts, { question: q }])
    try {
      const r = await call<ScreenAsked>('screenAsk', { text: q, screen: p.screen, agentId: first.agentId, followUp: first.messageId })
      setTurns((ts) => ts.map((t, i) => (i === ts.length - 1 ? { ...t, asked: r } : t)))
      follow(r.messageId)
    } catch (e) {
      setTurns((ts) => ts.slice(0, -1))
      setText(q)
      setError((e as Error).message)
    }
  }

  const decide = async (id: string, yes: boolean, reason?: string): Promise<void> => {
    const of = last?.asked?.messageId
    if (!of) return
    following.current = undefined
    setTurns((ts) => ts.map((t, i) => (i === ts.length - 1 ? { ...t, answer: { state: 'working', text: '' } } : t)))
    try {
      await call('decideApproval', { id, decision: yes ? 'approved' : 'refused', ...(reason ? { reason } : {}) })
    } catch (e) {
      setError((e as Error).message)
    }
    follow(of)
  }

  const pickAgent = async (id: string | undefined): Promise<void> => {
    setPicking(false)
    if (!first) {
      setChosen(id)
      return void requestAnimationFrame(() => input.current?.focus())
    }
    if (!id || id === first.agentId || !canMove) return
    // After sending: the question moves to the other agent's DM, and the answer starts over.
    const before = turns[0]!
    following.current = undefined
    setTurns([{ question: before.question }])
    setChosen(id)
    try {
      const r = await call<ScreenAsked>('screenMove', { messageId: first.messageId, agentId: id })
      setTurns([{ question: before.question, asked: r }])
      follow(r.messageId)
    } catch (e) {
      setTurns([before])
      setError((e as Error).message)
      if (going(before.answer)) follow(first.messageId)
    }
  }
  const openAgents = (): void => {
    if (!canMove) return
    setPicking(!picking)
    setSel(Math.max(0, agents.findIndex((a) => a.id === (first?.agentId ?? chosen))))
  }

  // Keys for the whole balloon, wherever the focus is (a click on the answer keeps them working).
  const onKey = (e: KeyboardEvent): void => {
    if (!p) return
    if (e.key === 'Escape') {
      e.preventDefault()
      return picking ? setPicking(false) : api.close()
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      return first && api.open(first.conversationId)
    }
    if (e.key === 'Tab' && !e.shiftKey && !sent) {
      e.preventDefault()
      return openAgents()
    }
    if (!picking || !agents.length) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setSel((s) => (s + (e.key === 'ArrowDown' ? 1 : agents.length - 1)) % agents.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      void pickAgent(agents[sel]?.id)
    }
  }
  const keys = useRef(onKey)
  keys.current = onKey
  useEffect(() => {
    const h = (e: KeyboardEvent): void => keys.current(e)
    window.addEventListener('keydown', h, true)
    return () => window.removeEventListener('keydown', h, true)
  }, [])

  if (!p) return null
  const face = (size: number): ReactNode => (who && who.kind !== 'tuca' ? <AgentAvatar agent={who} size={size} busy={working} asks={answer?.state === 'asking'} /> : <TucaMark size={size} busy={working} />)

  if (mini)
    return (
      <div className="ask-wrap is-up">
        <div ref={card} className="ask-mini">
          <button type="button" className="ask-mini__open" onClick={() => api.expand()}>
            {face(36)}
            <span role="status">{working ? L('ui.ask.working', { name }) : answer?.state === 'asking' ? L('ui.ask.needsYou', { name }) : answer?.state === 'failed' ? L('ui.ask.failed', { name }) : L('ui.ask.finished', { name })}</span>
          </button>
          <button type="button" className="ask-mini__x" aria-label={L('ui.ask.close')} onClick={() => api.close()}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" /></svg>
          </button>
        </div>
      </div>
    )

  const el = p.screen.element
  const offers = suggestionsFor(p.screen)
  const hint = p.screen.area ? L('ui.ask.askArea') : !el
    ? p.canPick ? L('ui.ask.placeholder') : L('ui.ask.placeholderNoPick')
    : el.editable
      ? (el.value ?? '').trim() ? L('ui.ask.askText') : L('ui.ask.askWrite')
      : offers.includes('solve') ? L('ui.ask.askError') : offers[0] === 'why' ? L('ui.ask.askNumber') : L('ui.ask.askThis')

  const body = (): ReactNode => {
    if (p.needs === 'recording' && !sent)
      return (
        <>
          <div className="ask-say ask-say--first">
            <strong>{L('ui.ask.recordingTitle')}</strong>
            <p className="ask-soft">{L('ui.ask.recordingWhy')}</p>
          </div>
          <div className="ask-acts">
            <button type="button" className="ask-yes" onClick={() => api.recording(true)}>{L('ui.ask.recordingAllow')}</button>
            <button type="button" onClick={() => (api.recording(false), setP({ ...p, needs: undefined }), requestAnimationFrame(() => input.current?.focus()))}>{L('ui.ask.notNow')}</button>
          </div>
        </>
      )
    if (picking)
      return (
        <div className="ask-agents" role="listbox" aria-label={L('ui.ask.whoAnswers')}>
          <div className="ask-sec">{L('ui.ask.whoAnswers')}</div>
          {agents.map((a, i) => (
            <button type="button" role="option" aria-selected={a.id === (first?.agentId ?? chosen)} key={a.id} className={`ask-row ${i === sel ? 'is-on' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => void pickAgent(a.id)}>
              <AgentAvatar agent={a} size={34} still />
              <span>
                <b>{a.name}</b>
                {a.role && <small>{a.role}</small>}
              </span>
            </button>
          ))}
        </div>
      )
    if (!sent)
      return (
        <>
          <Field value={text} onChange={setText} onSend={() => void send(text)} hint={hint} inputRef={input} />
          {(el || p.screen.area || p.canArea) && (
            <div className="ask-chips">
              {p.canArea && (
                <button type="button" disabled={!p.image} onClick={() => api.area()}>
                  {L('ui.ask.selectArea')}
                </button>
              )}
              {(el || p.screen.area) && offers.map((s) => (
                <button type="button" key={s} onClick={ownClick(() => void send(offer(s)))}>
                  {offer(s)}
                </button>
              ))}
            </div>
          )}
          {p.server && <div className="ask-server">{L('ui.ask.onServer', { name: p.server })}</div>}
        </>
      )
    return (
      <>
        <div ref={scroll} className="ask-scroll">
          {turns.map((t, i) => {
            const a = t.answer
            const live = i === turns.length - 1
            // A text ready to use: for the field that was clicked, or to copy. Code stays code.
            const split = a?.state === 'done' ? splitDraft(a.text) : undefined
            const draft = el?.editable || !split?.code ? split : undefined
            return (
              <div key={i} className="ask-turn">
                <div className="ask-q">
                  <span>{t.question}</span>
                  {i === 0 && first && (
                    <button type="button" title={L('ui.ask.openInTucano')} aria-label={L('ui.ask.openInTucano')} onClick={() => api.open(first.conversationId)}>
                      <Out />
                    </button>
                  )}
                </div>
                {draft ? (
                  <>
                    {draft.before && <div className="ask-say"><Words>{draft.before}</Words></div>}
                    <Draft key={draft.draft} text={draft.draft} field={!!el?.editable} empty={!(el?.value ?? '').trim()} />
                    {draft.after && <div className="ask-say"><Words>{draft.after}</Words></div>}
                  </>
                ) : (
                  a?.text && <div className="ask-say"><Words>{a.text}</Words></div>
                )}
                {going(a) && <div className="ask-doing" role="status">{!t.asked ? (who ? L('ui.ask.sending', { name }) : L('ui.ask.pickingWho')) : a?.doing || L('ui.ask.thinking', { name })}</div>}
                {live && a?.approval && <Allow key={a.approval.id} approval={a.approval} onDecide={(yes, why) => void decide(a.approval!.id, yes, why)} />}
                {live && a?.options && (
                  <div className="ask-opts">
                    {a.options.map((o) => (
                      <button type="button" key={o} onClick={ownClick(() => void sendMore(o))}>{o}</button>
                    ))}
                  </div>
                )}
                {a?.state === 'failed' && a.error && <div className="ask-say ask-soft">{a.error}</div>}
                {live && a?.inApp && first && (
                  <div className="ask-acts">
                    <button type="button" className="ask-yes" onClick={() => api.open(first.conversationId)}>{L('ui.ask.openInTucano')}</button>
                  </div>
                )}
                {live && a?.state === 'failed' && (
                  <div className="ask-acts">
                    <button type="button" className="ask-yes" onClick={ownClick(() => void sendMore(t.question))}>{L('ui.ask.tryAgain')}</button>
                    {canMove && agents.length > 1 && <button type="button" onClick={openAgents}>{L('ui.ask.askOther')}</button>}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        {first && !working && !answer?.approval && !answer?.inApp && answer?.state !== 'failed' && (
          <Field value={text} onChange={setText} onSend={() => void sendMore(text)} hint={L('ui.ask.askMore', { name })} reply inputRef={input} />
        )}
      </>
    )
  }

  return (
    <div className={`ask-wrap ${p.grows === 'up' ? 'is-up' : ''}`} style={{ ['--stand' as string]: `${p.stand}px`, ['--max' as string]: `${p.max}px` }}>
      <div key={landed} className="ask-balloon">
        <button type="button" key={who?.id ?? 'tuca'} className={`ask-face ${working ? 'is-busy' : ''}`} disabled={!canMove} aria-label={L('ui.ask.changeAgent', { name })} title={name} onClick={openAgents}>
          {face(FACE)}
        </button>
        <div ref={card} className="ask-card">
          {body()}
          {error && <div className="ask-error" role="alert">{error}</div>}
        </div>
      </div>
    </div>
  )
}
