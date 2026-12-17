// The bar of Tucano na tela: what was picked on screen as a chip, a big field for the question, and
// who answers (the router picks; Tab picks by hand, before or after sending; "@nome" goes straight).
// The question lands in that agent's DM, and the answer streams in here. Enter sends, Esc closes,
// ⌘/Ctrl+Enter opens the DM in Tucano.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import remarkGfm from 'remark-gfm'
import { L, isLang, setLang } from '../../../shared/lang'
import type { AskPayload } from '../../../shared/screen'
import type { ScreenAgent, ScreenAnswer, ScreenAsked } from '../../../shared/types'
import { AgentAvatar } from '../components/ui'
import { StreamingMarkdown } from '../components/StreamingMarkdown'

declare global {
  interface Window {
    tucanoAsk: {
      onShow: (cb: (payload: AskPayload) => void) => void
      onHidden: (cb: () => void) => void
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
type ListKind = 'suggest' | 'agents' | null

const mac = navigator.platform.toLowerCase().includes('mac')
const MOD = mac ? '⌘' : 'Ctrl'

// The picture as sent: the window with what was clicked outlined in orange (the agent sees what was meant).
async function outlined(p: AskPayload): Promise<{ name: string; mime: string; data: string } | undefined> {
  if (!p.image) return undefined
  const img = new Image()
  img.src = `data:${p.image.mime};base64,${p.image.data}`
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const g = canvas.getContext('2d')!
  g.drawImage(img, 0, 0)
  if (p.outline) {
    const k = Math.max(1, img.naturalWidth / 900)
    const pad = 3 * k
    g.strokeStyle = '#ff7a1a'
    g.lineWidth = 3 * k
    g.shadowColor = 'rgba(255,122,26,.6)'
    g.shadowBlur = 10 * k
    g.beginPath()
    g.roundRect(p.outline.x - pad, p.outline.y - pad, p.outline.w + pad * 2, p.outline.h + pad * 2, 6 * k)
    g.stroke()
  }
  const data = canvas.toDataURL('image/jpeg', 0.88).split(',')[1] ?? ''
  return { name: `${p.screen.app}.jpg`, mime: 'image/jpeg', data }
}

function Shot({ p }: { p: AskPayload }): ReactNode {
  if (!p.image) return <span className="ask-shot ask-shot--empty" />
  const { width, height } = p.image
  const o = p.outline
  return (
    <span className="ask-shot">
      <img src={`data:${p.image.mime};base64,${p.image.data}`} alt="" />
      {o && <b style={{ left: `${(o.x / width) * 100}%`, top: `${(o.y / height) * 100}%`, width: `${(o.w / width) * 100}%`, height: `${(o.h / height) * 100}%` }} />}
    </span>
  )
}

export function Ask(): ReactNode {
  const [p, setP] = useState<AskPayload | null>(null)
  const [agents, setAgents] = useState<ScreenAgent[]>([])
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState<string | undefined>() // picked with Tab before sending
  const [phase, setPhase] = useState<Phase>('compose')
  const [question, setQuestion] = useState('')
  const [asked, setAsked] = useState<ScreenAsked | undefined>()
  const [answer, setAnswer] = useState<ScreenAnswer | undefined>()
  const [list, setList] = useState<ListKind>('suggest')
  const [sel, setSel] = useState(0)
  const [error, setError] = useState('')
  const [pop, setPop] = useState(0)
  const [entering, setEntering] = useState(0)
  const card = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const following = useRef<string | undefined>(undefined)

  useEffect(() => {
    api.onShow((payload) => {
      if (isLang(payload.lang)) setLang(payload.lang)
      following.current = undefined
      setP(payload)
      setText('')
      setChosen(undefined)
      setPhase('compose')
      setQuestion('')
      setAsked(undefined)
      setAnswer(undefined)
      setList('suggest')
      setSel(0)
      setError('')
      setEntering((n) => n + 1)
      requestAnimationFrame(() => input.current?.focus())
      call<ScreenAgent[]>('screenAgents').then(setAgents, (e: Error) => setError(e.message))
    })
    api.onHidden(() => {
      following.current = undefined
    })
  }, [])

  // The window follows the card's height.
  useLayoutEffect(() => {
    const el = card.current
    if (!el) return
    const ro = new ResizeObserver(() => api.resize(el.getBoundingClientRect().height))
    ro.observe(el)
    return () => ro.disconnect()
  }, [p])

  const suggestions = useMemo(() => {
    if (!p) return []
    const role = p.screen.element?.role
    const field = role === 'field' || role === 'text' || role === 'cell'
    return [
      [L('ui.ask.suggestExplain'), '?'],
      [L('ui.ask.suggestSummary'), '≡'],
      [L('ui.ask.suggestTodo'), '✓'],
      [field ? L('ui.ask.suggestReply') : L('ui.ask.suggestNext'), '↩']
    ] as [string, string][]
  }, [p])

  const agentOf = (id?: string): ScreenAgent | undefined => agents.find((a) => a.id === id)
  const named = /^@([\p{L}\p{N}_.-]+)/u.exec(text)?.[1]?.toLowerCase()
  const typedAgent = named ? agents.find((a) => a.handle.toLowerCase() === named || a.name.toLowerCase() === named) : undefined
  const who = agentOf(asked?.agentId) ?? agentOf(chosen) ?? typedAgent

  // The answer, as it comes: read a few times a second until it ends.
  const follow = useCallback((messageId: string) => {
    following.current = messageId
    const tick = async (): Promise<void> => {
      if (following.current !== messageId) return
      try {
        const a = await call<ScreenAnswer>('screenAnswer', { messageId })
        if (following.current !== messageId) return
        setAnswer(a)
        if (a.state === 'waiting' || a.state === 'working') setTimeout(() => void tick(), 300)
      } catch (e) {
        setError((e as Error).message)
      }
    }
    void tick()
  }, [])

  const send = async (raw: string): Promise<void> => {
    if (!p || !raw.trim() || phase !== 'compose') return
    setQuestion(raw.replace(/^@[\p{L}\p{N}_.-]+[\s,:]*/u, '').trim() || raw.trim())
    setList(null)
    setError('')
    setPhase('routing')
    try {
      const image = await outlined(p)
      const r = await call<ScreenAsked>('screenAsk', { text: raw, screen: p.screen, ...(image ? { image } : {}), ...(chosen ? { agentId: chosen } : {}) })
      setAsked(r)
      setPop((n) => n + 1)
      setPhase('answering')
      follow(r.messageId)
      card.current?.focus()
    } catch (e) {
      setPhase('compose')
      setError((e as Error).message)
    }
  }

  const pickAgent = async (id: string): Promise<void> => {
    setList(null)
    if (!asked) {
      setChosen(id)
      setPop((n) => n + 1)
      input.current?.focus()
      return
    }
    if (id === asked.agentId) return
    // After sending: the question moves to the other agent's DM, and the answer starts over.
    following.current = undefined
    setAnswer(undefined)
    setPhase('routing')
    try {
      const r = await call<ScreenAsked>('screenMove', { messageId: asked.messageId, agentId: id })
      setAsked(r)
      setPop((n) => n + 1)
      setPhase('answering')
      follow(r.messageId)
    } catch (e) {
      setPhase('answering')
      setError((e as Error).message)
    }
  }

  const rows = list === 'agents' ? agents.length : list === 'suggest' && !text && phase === 'compose' ? suggestions.length : 0

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      if (list === 'agents') return setList(phase === 'compose' && !text ? 'suggest' : null)
      return api.close()
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      if (asked) api.open(asked.conversationId)
      return
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      if (list === 'agents') return setList(phase === 'compose' && !text ? 'suggest' : null)
      setList('agents')
      const at = agents.findIndex((a) => a.id === (asked?.agentId ?? chosen))
      setSel(Math.max(0, at))
      return
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows > 0) {
      e.preventDefault()
      setSel((s) => (s + (e.key === 'ArrowDown' ? 1 : rows - 1)) % rows)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (list === 'agents' && agents[sel]) return void pickAgent(agents[sel].id)
      if (rows > 0 && list === 'suggest') {
        const s = suggestions[sel]?.[0]
        if (s) {
          setText(s)
          return void send(s)
        }
      }
      if (phase === 'compose') void send(text)
    }
  }

  if (!p) return null
  const thinking = phase === 'routing' && !who
  const answering = phase !== 'compose'
  const state = answer?.state ?? 'waiting'
  const where = p.server ? `${L('ui.ask.tucano')} · ${p.server}` : L('ui.ask.tucano')

  return (
    <div className="ask-wrap">
      <div ref={card} key={entering} className="ask-card" tabIndex={-1} onKeyDown={(e) => e.target === card.current && onKey(e)}>
        <div className="ask-chips">
          <span className="ask-chip" title={p.screen.title ?? p.label}>
            <Shot p={p} />
            <span>
              <strong>{p.label}</strong>
              {p.screen.element?.name && <> · {p.screen.element.name.slice(0, 80)}</>}
            </span>
          </span>
        </div>

        <div className="ask-input">
          {answering ? (
            <div className="ask-asked">{question}</div>
          ) : (
            <input
              ref={input}
              value={text}
              placeholder={L('ui.ask.placeholder')}
              spellCheck={false}
              onChange={(e) => {
                setText(e.target.value)
                setSel(0)
                if (list !== 'agents') setList(e.target.value ? null : 'suggest')
              }}
              onKeyDown={onKey}
            />
          )}
          <button
            type="button"
            key={pop}
            className={`ask-who ${thinking ? 'is-thinking' : who ? 'is-picked' : 'is-auto'}`}
            onClick={() => {
              setList(list === 'agents' ? null : 'agents')
              input.current?.focus()
            }}
            onKeyDown={onKey}
            title={L('ui.ask.tabToChange')}
          >
            {thinking ? (
              L('ui.ask.picking')
            ) : who ? (
              <>
                <AgentAvatar agent={who} size={22} busy={state === 'working'} still />
                {who.name}
              </>
            ) : (
              L('ui.ask.tucanoPicks')
            )}
          </button>
        </div>

        {list === 'suggest' && !text && phase === 'compose' && (
          <div className="ask-list" role="listbox">
            <div className="ask-sec">{L('ui.ask.suggestions')}</div>
            {suggestions.map(([t, g], i) => (
              <button type="button" key={t} className={`ask-row ${i === sel ? 'is-on' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => (setText(t), void send(t))}>
                <span className="ask-g">{g}</span>
                <span>{t}</span>
                <span className="ask-meta">
                  <kbd>↵</kbd>
                </span>
              </button>
            ))}
          </div>
        )}

        {list === 'agents' && (
          <div className="ask-list" role="listbox">
            <div className="ask-sec">{asked ? L('ui.ask.moveTo') : L('ui.ask.whoAnswers')}</div>
            {agents.map((a, i) => (
              <button type="button" key={a.id} className={`ask-row ${i === sel ? 'is-on' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => void pickAgent(a.id)}>
                <AgentAvatar agent={a} size={24} still />
                <span>
                  {a.name}
                  {a.role && <small>{a.role}</small>}
                </span>
                <span className="ask-meta">{a.id === asked?.agentId ? L('ui.ask.answering') : <kbd>↵</kbd>}</span>
              </button>
            ))}
          </div>
        )}

        {answering && list !== 'agents' && (
          <div className="ask-answer">
            {state === 'waiting' || (state === 'working' && !answer?.text) ? (
              <div className="ask-status shimmer">{phase === 'routing' ? (who ? L('ui.ask.sending', { name: who.name }) : L('ui.ask.pickingWho')) : answer?.doing || L('ui.ask.thinking', { name: who?.name ?? '' })}</div>
            ) : (
              <div className="ask-ans">
                <StreamingMarkdown remarkPlugins={[remarkGfm]}>{answer?.text ?? ''}</StreamingMarkdown>
                {state === 'working' && answer?.doing && <div className="ask-status shimmer">{answer.doing}</div>}
                {state === 'asking' && <div className="ask-note">{L('ui.ask.answerInTucano')}</div>}
                {state === 'failed' && <div className="ask-note ask-note--bad">{answer?.error}</div>}
              </div>
            )}
          </div>
        )}

        {error && <div className="ask-error">{error}</div>}

        <div className="ask-foot">
          <span className="ask-mark">
            <i>T</i>
            {where}
          </span>
          {asked && who && <span className="ask-saved">{L('ui.ask.inDm', { name: who.name })}</span>}
          <span className="ask-keys">
            {!answering && (
              <span>
                <kbd>↵</kbd> {L('ui.ask.send')}
              </span>
            )}
            <span>
              <kbd>⇥</kbd> {asked ? L('ui.ask.move') : L('ui.ask.agent')}
            </span>
            {asked && (
              <span>
                <kbd>{MOD}</kbd>
                <kbd>↵</kbd> {L('ui.ask.openInTucano')}
              </span>
            )}
            <span>
              <kbd>esc</kbd>
            </span>
          </span>
        </div>
      </div>
    </div>
  )
}
