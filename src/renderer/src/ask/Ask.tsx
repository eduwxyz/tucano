// The bar of Tucano na tela: one line saying what the question is about (the window in front; a click
// on anything on screen while the bar is open points it there), a big field for the question, and who
// answers (the router picks; Tab picks by hand, before or after sending; "@nome" goes straight). The
// question lands in that agent's DM, the answer streams in here, and more questions can follow it.
// Enter sends, ↓ shows suggestions, Esc closes, ⌘/Ctrl+Enter opens the DM in Tucano.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import remarkGfm from 'remark-gfm'
import { L, isLang, setLang } from '../../../shared/lang'
import { placeParts, type AskPayload } from '../../../shared/screen'
import type { ScreenAgent, ScreenAnswer, ScreenAsked } from '../../../shared/types'
import { AgentAvatar, Icon, type IconName } from '../components/ui'
import { StreamingMarkdown } from '../components/StreamingMarkdown'

declare global {
  interface Window {
    tucanoAsk: {
      onShow: (cb: (payload: AskPayload) => void) => void
      onHidden: (cb: () => void) => void
      onPicked: (cb: (hit: { name?: string; role?: string }) => void) => void
      onPointing: (cb: (on: boolean) => void) => void
      point: () => void
      call: (method: string, params?: unknown) => Promise<unknown>
      resize: (height: number) => void
      close: () => void
      open: (conversationId: string) => void
    }
  }
}

const api = window.tucanoAsk
const call = <T,>(method: string, params?: unknown): Promise<T> => api.call(method, params) as Promise<T>

type Phase = 'compose' | 'routing' | 'answering'
type Turn = { question: string; asked?: ScreenAsked; answer?: ScreenAnswer }

const mac = navigator.platform.toLowerCase().includes('mac')
const MOD = mac ? '⌘' : 'Ctrl'
const done = (a?: ScreenAnswer): boolean => !!a && a.state !== 'waiting' && a.state !== 'working'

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

// The window's picture, bigger, while the pointer is on the first line.
function Peek({ p, peekRef }: { p: AskPayload; peekRef: RefObject<HTMLSpanElement | null> }): ReactNode {
  if (!p.image) return null
  const { width, height } = p.image
  const o = p.outline
  return (
    <span ref={peekRef} className="ask-peek">
      <img src={`data:${p.image.mime};base64,${p.image.data}`} alt="" style={{ aspectRatio: `${width} / ${height}` }} />
      {o && <b style={{ left: `${(o.x / width) * 100}%`, top: `${(o.y / height) * 100}%`, width: `${(o.w / width) * 100}%`, height: `${(o.h / height) * 100}%` }} />}
    </span>
  )
}

function Context({ p, peek, onPeek, peekRef }: { p: AskPayload; peek: boolean; onPeek: (on: boolean) => void; peekRef: RefObject<HTMLSpanElement | null> }): ReactNode {
  const { app, place } = placeParts(p.screen)
  const el = p.screen.element?.name
  return (
    <span className={`ask-ctx ${p.pending ? 'is-pending' : ''} ${peek ? 'is-peek' : ''}`} onMouseEnter={() => onPeek(!!p.image)} onMouseLeave={() => onPeek(false)}>
      {p.icon ? <img className="ask-ctx-icon" src={p.icon} alt="" /> : <span className="ask-ctx-icon ask-ctx-icon--letter">{app.slice(0, 1)}</span>}
      <span className="ask-ctx-text">
        <strong>{app}</strong>
        {place && <span className="ask-ctx-place">{place}</span>}
        {el && <span className="ask-ctx-el">{el.slice(0, 60)}</span>}
      </span>
      {p.server && <span className="ask-ctx-server">{L('ui.ask.onServer', { name: p.server })}</span>}
      {peek && <Peek p={p} peekRef={peekRef} />}
    </span>
  )
}

export function Ask(): ReactNode {
  const [p, setP] = useState<AskPayload | null>(null)
  const [agents, setAgents] = useState<ScreenAgent[]>([])
  const [text, setText] = useState('')
  const [more, setMore] = useState('') // the next question, under the answer
  const [chosen, setChosen] = useState<string | undefined>() // picked with Tab before sending
  const [phase, setPhase] = useState<Phase>('compose')
  const [turns, setTurns] = useState<Turn[]>([])
  const [list, setList] = useState<'suggest' | 'agents' | null>(null)
  const [sel, setSel] = useState(0)
  const [error, setError] = useState('')
  const [pointing, setPointing] = useState(false)
  const [entering, setEntering] = useState(0)
  const [chipPop, setChipPop] = useState(0)
  const [menuRoom, setMenuRoom] = useState(0)
  const [peek, setPeek] = useState(false)
  const [peekRoom, setPeekRoom] = useState(0)
  const peekRef = useRef<HTMLSpanElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const moreInput = useRef<HTMLInputElement>(null)
  const following = useRef<string | undefined>(undefined)
  const latest = useRef<AskPayload | null>(null)
  const waiting = useRef<((p: AskPayload) => void)[]>([])

  useEffect(() => {
    api.onShow((payload) => {
      if (isLang(payload.lang)) setLang(payload.lang)
      latest.current = payload
      if (!payload.pending) for (const w of waiting.current.splice(0)) w(payload)
      // The rest of what was read, or something else clicked on screen: the same question, about it.
      if (payload.update) {
        setP(payload)
        if (payload.screen.element) setChipPop((n) => n + 1)
        return
      }
      following.current = undefined
      setP(payload)
      setText('')
      setMore('')
      setChosen(undefined)
      setPhase('compose')
      setTurns([])
      setList(null)
      setSel(0)
      setError('')
      setEntering((n) => n + 1)
      requestAnimationFrame(() => input.current?.focus())
      call<ScreenAgent[]>('screenAgents').then(setAgents, (e: Error) => setError(e.message))
    })
    // A click on screen: the bar says what it is at once, before its picture arrives.
    api.onPicked((hit) => {
      setP((prev) => (prev ? { ...prev, pending: true, screen: { ...prev.screen, element: { role: hit.role ?? 'group', ...(hit.name ? { name: hit.name } : {}) } } } : prev))
      setChipPop((n) => n + 1)
      requestAnimationFrame(() => input.current?.focus())
    })
    api.onPointing(setPointing)
    api.onHidden(() => {
      following.current = undefined
      setPointing(false)
    })
  }, [])

  // The window follows the card's height (one frame at a time, so typing doesn't shake it).
  useLayoutEffect(() => {
    const el = card.current
    if (!el) return
    let frame = 0
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => api.resize(el.getBoundingClientRect().height))
    })
    ro.observe(el)
    api.resize(el.getBoundingClientRect().height)
    return () => (ro.disconnect(), cancelAnimationFrame(frame))
  }, [p?.id])

  // The agents' menu sits over the card; the card makes room for it when it would spill.
  useLayoutEffect(() => {
    if (list !== 'agents' || !menu.current || !card.current) return setMenuRoom(0)
    const c = card.current.getBoundingClientRect()
    const m = menu.current.getBoundingClientRect()
    setMenuRoom(Math.max(0, m.bottom - c.top + 10))
  }, [list, agents.length])
  useLayoutEffect(() => {
    if (!peek || !peekRef.current || !card.current) return setPeekRoom(0)
    const c = card.current.getBoundingClientRect()
    const m = peekRef.current.getBoundingClientRect()
    setPeekRoom(Math.max(0, m.bottom - c.top + 10))
  }, [peek, p?.image?.data])

  const suggestions = useMemo((): [string, IconName][] => {
    if (!p) return []
    const role = p.screen.element?.role
    const field = role === 'field' || role === 'text' || role === 'cell'
    return [
      [L('ui.ask.suggestExplain'), 'ask'],
      [L('ui.ask.suggestSummary'), 'lines'],
      [L('ui.ask.suggestTodo'), 'check'],
      [field ? L('ui.ask.suggestReply') : L('ui.ask.suggestNext'), 'send']
    ]
  }, [p])

  const first = turns[0]?.asked
  const last = turns.at(-1)
  const agentOf = (id?: string): ScreenAgent | undefined => agents.find((a) => a.id === id)
  const named = /^@([\p{L}\p{N}_.-]+)/u.exec(text)?.[1]?.toLowerCase()
  const typedAgent = named ? agents.find((a) => a.handle.toLowerCase() === named || a.name.toLowerCase() === named) : undefined
  const who = agentOf(first?.agentId) ?? agentOf(chosen) ?? typedAgent
  const canMove = turns.length === 1

  // The answer, as it comes: read often until it ends.
  const follow = useCallback((messageId: string) => {
    following.current = messageId
    const tick = async (): Promise<void> => {
      if (following.current !== messageId) return
      try {
        const a = await call<ScreenAnswer>('screenAnswer', { messageId })
        if (following.current !== messageId) return
        setTurns((ts) => ts.map((t) => (t.asked?.messageId === messageId ? { ...t, answer: a } : t)))
        if (a.state === 'waiting' || a.state === 'working') setTimeout(() => void tick(), 120)
        else requestAnimationFrame(() => moreInput.current?.focus())
      } catch (e) {
        setError((e as Error).message)
      }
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
    if (!p || !raw.trim() || phase !== 'compose') return
    const question = raw.replace(/^@[\p{L}\p{N}_.-]+[\s,:]*/u, '').trim() || raw.trim()
    setTurns([{ question }])
    setList(null)
    setError('')
    setPhase('routing')
    try {
      const now = (await ready()) ?? p
      const image = await outlined(now)
      const r = await call<ScreenAsked>('screenAsk', { text: raw, screen: now.screen, ...(image ? { image } : {}), ...(chosen ? { agentId: chosen } : {}) })
      setTurns([{ question, asked: r }])
      setPhase('answering')
      follow(r.messageId)
    } catch (e) {
      setTurns([])
      setPhase('compose')
      setError((e as Error).message)
    }
  }

  const sendMore = async (): Promise<void> => {
    const q = more.trim()
    if (!p || !q || !first || !done(last?.answer)) return
    setMore('')
    setError('')
    setTurns((ts) => [...ts, { question: q }])
    try {
      const r = await call<ScreenAsked>('screenAsk', { text: q, screen: p.screen, agentId: first.agentId, followUp: first.messageId })
      setTurns((ts) => ts.map((t, i) => (i === ts.length - 1 ? { ...t, asked: r } : t)))
      follow(r.messageId)
    } catch (e) {
      setTurns((ts) => ts.slice(0, -1))
      setMore(q)
      setError((e as Error).message)
    }
  }

  const pickAgent = async (id: string): Promise<void> => {
    setList(null)
    if (!first) {
      setChosen(id)
      input.current?.focus()
      return
    }
    if (id === first.agentId || !canMove) return
    // After sending: the question moves to the other agent's DM, and the answer starts over.
    following.current = undefined
    setTurns((ts) => [{ question: ts[0]!.question }])
    setPhase('routing')
    try {
      const r = await call<ScreenAsked>('screenMove', { messageId: first.messageId, agentId: id })
      setTurns((ts) => [{ question: ts[0]!.question, asked: r }])
      setPhase('answering')
      follow(r.messageId)
    } catch (e) {
      setPhase('answering')
      setError((e as Error).message)
    }
  }

  const rows = list === 'agents' ? agents.length : list === 'suggest' ? suggestions.length : 0

  // Keys for the whole bar, wherever the focus is (a click on the answer keeps them working).
  const onKey = (e: KeyboardEvent): void => {
    if (!p) return
    if (e.key === 'Escape') {
      e.preventDefault()
      if (list) return setList(null)
      return api.close()
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      if (first) api.open(first.conversationId)
      return
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      if (first && !canMove) return
      if (list === 'agents') return setList(null)
      setList('agents')
      setSel(Math.max(0, agents.findIndex((a) => a.id === (first?.agentId ?? chosen))))
      return
    }
    if (e.key === 'ArrowDown' && !list && phase === 'compose' && !text) {
      e.preventDefault()
      setList('suggest')
      setSel(0)
      return
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows > 0) {
      e.preventDefault()
      if (e.key === 'ArrowUp' && sel === 0 && list === 'suggest') return setList(null)
      setSel((s) => (s + (e.key === 'ArrowDown' ? 1 : rows - 1)) % rows)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (list === 'agents' && agents[sel]) return void pickAgent(agents[sel].id)
      if (list === 'suggest') {
        const s = suggestions[sel]?.[0]
        if (s) return (setText(s), void send(s))
      }
      if (phase === 'compose') return void send(text)
      if (document.activeElement === moreInput.current) void sendMore()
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
  const routing = phase === 'routing' && !who

  return (
    <div className="ask-wrap">
      <div ref={card} key={entering} className="ask-card" style={menuRoom || peekRoom ? { minHeight: Math.max(menuRoom, peekRoom) } : undefined}>
        <div className="ask-head">
          <span key={chipPop} className={chipPop ? 'ask-pop' : undefined}>
            <Context p={p} peek={peek && !pointing} onPeek={setPeek} peekRef={peekRef} />
          </span>
          {p.canPick && phase === 'compose' && (
            <button type="button" className={`ask-aim ${pointing ? 'is-on' : ''}`} onClick={() => api.point()} title={L('ui.ask.pointAgain')}>
              <Icon name="pointer" size={14} />
            </button>
          )}
        </div>

        <div className="ask-input">
          {phase === 'compose' ? (
            <input
              ref={input}
              value={text}
              placeholder={L('ui.ask.placeholder')}
              spellCheck={false}
              onChange={(e) => {
                setText(e.target.value)
                setSel(0)
                if (list === 'suggest') setList(null)
              }}
            />
          ) : (
            <div className="ask-asked">{turns[0]?.question}</div>
          )}
          <button
            type="button"
            className={`ask-who ${routing ? 'is-thinking' : who ? 'is-picked' : ''}`}
            disabled={!!first && !canMove}
            onClick={() => {
              setList(list === 'agents' ? null : 'agents')
              setSel(Math.max(0, agents.findIndex((a) => a.id === (first?.agentId ?? chosen))))
            }}
            title={L('ui.ask.tabToChange')}
          >
            {routing ? (
              <span className="shimmer">{L('ui.ask.picking')}</span>
            ) : who ? (
              <>
                <AgentAvatar agent={who} size={20} busy={last?.answer?.state === 'working'} still />
                {who.name}
              </>
            ) : (
              L('ui.ask.tucanoPicks')
            )}
            {(!first || canMove) && <Icon name="caret" size={12} />}
          </button>
          {list === 'agents' && (
            <div ref={menu} className="ask-menu" role="listbox">
              <div className="ask-sec">{first ? L('ui.ask.moveTo') : L('ui.ask.whoAnswers')}</div>
              {agents.map((a, i) => (
                <button type="button" key={a.id} className={`ask-row ${i === sel ? 'is-on' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => void pickAgent(a.id)}>
                  <AgentAvatar agent={a} size={22} still />
                  <span>
                    {a.name}
                    {a.role && <small>{a.role}</small>}
                  </span>
                  {a.id === first?.agentId && <span className="ask-meta">{L('ui.ask.answering')}</span>}
                </button>
              ))}
              {first && <div className="ask-menu-note">{L('ui.ask.moveNote')}</div>}
            </div>
          )}
        </div>

        {list === 'suggest' && phase === 'compose' && (
          <div className="ask-list" role="listbox">
            {suggestions.map(([t, g], i) => (
              <button type="button" key={t} className={`ask-row ${i === sel ? 'is-on' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => (setText(t), void send(t))}>
                <span className="ask-g">
                  <Icon name={g} size={14} />
                </span>
                <span>{t}</span>
              </button>
            ))}
          </div>
        )}

        {phase !== 'compose' && (
          <div className="ask-answer">
            {turns.map((t, i) => {
              const a = t.answer
              const live = i === turns.length - 1
              return (
                <div key={i} className="ask-turn">
                  {i > 0 && <div className="ask-q">{t.question}</div>}
                  {!a || a.state === 'waiting' || (a.state === 'working' && !a.text) ? (
                    <div className="ask-status shimmer">{!t.asked ? (who ? L('ui.ask.sending', { name: who.name }) : L('ui.ask.pickingWho')) : a?.doing || L('ui.ask.thinking', { name: who?.name ?? '' })}</div>
                  ) : (
                    <div className="ask-ans">
                      <StreamingMarkdown remarkPlugins={[remarkGfm]}>{a.text}</StreamingMarkdown>
                      {live && a.state === 'working' && a.doing && <div className="ask-status shimmer">{a.doing}</div>}
                      {a.state === 'asking' && <div className="ask-note">{L('ui.ask.answerInTucano')}</div>}
                      {a.state === 'failed' && <div className="ask-note ask-note--bad">{a.error}</div>}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {first && done(last?.answer) && (
          <div className="ask-more">
            <input ref={moreInput} value={more} placeholder={L('ui.ask.askMore', { name: who?.name ?? '' })} spellCheck={false} onChange={(e) => setMore(e.target.value)} />
          </div>
        )}

        {error && <div className="ask-error">{error}</div>}

        <div className="ask-foot">
          <span className="ask-hint">{first && who ? L('ui.ask.inDm', { name: who.name }) : pointing ? L('ui.ask.pointHint') : p.canPick && phase === 'compose' ? L('ui.ask.pointAgainHint') : ''}</span>
          <span className="ask-keys">
            {phase === 'compose' && !text && (
              <span>
                <kbd>↓</kbd> {L('ui.ask.suggestions')}
              </span>
            )}
            {(!first || canMove) && (
              <span>
                <kbd>⇥</kbd> {first ? L('ui.ask.move') : L('ui.ask.agent')}
              </span>
            )}
            {first && (
              <span>
                <kbd>{MOD}↵</kbd> {L('ui.ask.openInTucano')}
              </span>
            )}
          </span>
        </div>
      </div>
    </div>
  )
}
