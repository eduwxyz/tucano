// What a reply settled, as a card under it (deliver_result, src/core/result-card.ts): the picture that
// shows it (or the one from before and the one from now), a title, where it stands, a few lines, what was
// run to check it, a page to open, and what could come next. A click on one of those last sends it as my
// message in the same conversation, and the buttons rest once anyone wrote after it: the answer comes as
// the next reply.
import { useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { ranLine, resultBadge, resultRows, resultTone } from '../../../shared/result'
import type { Artifact, Message, ResultProof, Step } from '../../../shared/types'
import { openImageMenu } from '../image-menu'
import { artifactUrl, computerOf, isLeve, messageById, messagesIn, openExternal, openPanel, reachable, sendMessage, stepOutput, useStore, useWholeSteps, windowless, type State } from '../store'
import { ArtifactCard, ArtifactGallery, showImages } from './Panel'
import { Icon } from './ui'

export function ResultCard({ message }: { message: Message }): ReactNode {
  const leve = useStore(isLeve)
  const [sent, setSent] = useState<string | null>(null)
  // Someone already wrote after it (clicked here before, or answered in words): its moment has passed.
  const after = useStore((s) => messagesIn(s, message.conversationId).some((m) => m.author.kind === 'person' && m.at > (message.run?.endedAt ?? message.at)))
  const r = message.run?.result
  const agentId = message.author.kind === 'agent' ? message.author.id : ''
  const open = useStore((s) => (r?.link ? wayTo(s, agentId, r.link.url) : undefined))
  if (!r) return null
  const go = (action: string): void => {
    setSent(action)
    sendMessage(message.conversationId, action, [], message.threadId)
  }
  const button = (primary: boolean): string => (leve ? `lv-btn ${primary ? 'lv-btn--go' : ''} lv-btn--tall` : `btn ${primary ? 'btn--primary' : ''} btn--sm`)
  const tone = resultTone(r)
  const badge = resultBadge(r)
  // Ready, the page is what the person wants first. Halfway, it is what gets the work going again; and a pull
  // request is looked at on the way to the next step, not the end of it.
  const linkFirst = !r.actions?.length || (r.state !== 'stopped' && !/\/(pull|pull-requests|merge_requests)\/\d+/.test(r.link?.url ?? ''))
  const link = r.link && open && (
    <button key="link" className={button(linkFirst)} title={r.link.url} onClick={() => follow(agentId, open)}>
      <Icon name="out" size={13} /> {r.link.label ?? L('ui.resultCard.open')}
    </button>
  )
  return (
    <section className="rcard" aria-label={r.title}>
      {r.proof?.image && <ProofPictures proof={r.proof} />}
      <header className="rcard__head">
        <h3 className="rcard__title">{r.title}</h3>
        {badge && <span className={`rcard__badge is-${tone}`}>{badge}</span>}
      </header>
      <dl className="rcard__rows">
        {resultRows(r).map((row, i) => (
          <div key={i}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      {r.proof?.step && <ProofStep step={r.proof.step} />}
      {link || r.actions?.length ? (
        <div className="rcard__actions">
          {linkFirst && link}
          {r.actions?.map((a, i) => (
            <button key={a} className={button(i === 0 && !(link && linkFirst))} disabled={sent !== null || after} onClick={() => go(a)}>
              {a}
            </button>
          ))}
          {!linkFirst && link}
        </div>
      ) : null}
    </section>
  )
}

// ---------- the page to open ----------

type Way = { service: string } | { url: string }

// Where the card's link goes. A page of the web opens in the browser. A localhost address is a service on
// the agent's computer: it opens as its own card does (Panel.tsx), by the address this window reaches it at.
// With none running there is nothing to open on a server; on this computer it may be one started by hand.
export function wayTo(s: State, agentId: string, href: string): Way | undefined {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return undefined
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
  if (!/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])$/.test(url.hostname)) return { url: href }
  const service = computerOf(s, agentId)?.services.find((x) => String(x.port) === url.port)
  if (service) {
    if (!service.running || !service.url) return undefined
    const rest = url.pathname + url.search + url.hash
    return rest === '/' ? { service: service.name } : { url: reachable(service.url.replace(/\/$/, '') + rest) }
  }
  return windowless() ? undefined : { url: href }
}

const follow = (agentId: string, way: Way): void => ('service' in way ? openPanel({ kind: 'service', agentId, name: way.service }) : openExternal(way.url))

// ---------- the proof ----------

function ProofPictures({ proof }: { proof: ResultProof }): ReactNode {
  const now = useStore((s) => s.artifacts.find((a) => a.id === proof.image))
  const before = useStore((s) => (proof.imageBefore ? s.artifacts.find((a) => a.id === proof.imageBefore) : undefined))
  if (!now) return null
  if (!before)
    return (
      <div className="rcard__proof">
        <Picture of={now} />
      </div>
    )
  return (
    <div className="rcard__proof rcard__proof--pair">
      {([[L('shared.result.before'), before], [L('shared.result.after'), now]] as const).map(([label, a]) => (
        <figure key={a.id}>
          <figcaption>{label}</figcaption>
          <Picture of={a} />
        </figure>
      ))}
    </div>
  )
}

function Picture({ of: a }: { of: Artifact }): ReactNode {
  const [wide, setWide] = useState(false)
  return (
    <button
      className="rcard__picture"
      title={a.title}
      onClick={() => showImages(a)}
      onContextMenu={(e) => {
        e.preventDefault()
        openImageMenu({ url: artifactUrl(a), title: a.title, surface: 'reply', conversationId: a.conversationId }, { x: e.clientX, y: e.clientY })
      }}
    >
      <img src={artifactUrl(a)} alt={a.title} className={wide ? 'is-wide' : undefined} onLoad={(e) => setWide(e.currentTarget.naturalWidth > e.currentTarget.naturalHeight)} />
    </button>
  )
}

// What the app saw run, and on a click what it was and what came back, as the reply's steps keep it.
function ProofStep({ step }: { step: NonNullable<ResultProof['step']> }): ReactNode {
  const [open, setOpen] = useState(false)
  const reply = useStore((s) => messageById(s, step.messageId))
  const whole = useWholeSteps([step.messageId], open)
  const kept = reply?.run?.steps.find((x) => x.id === step.id)
  const line = ranLine(step)
  if (!kept) return <p className="rcard__ran">{line}</p>
  return (
    <div className={`rcard__ran ${open ? 'is-open' : ''}`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="chevron" size={11} />
        <span>{line}</span>
      </button>
      {open && (reply?.run?.brief ? <p>{whole.failed ? L('ui.conversation.couldNotLoadTheSteps') : L('ui.conversation.loadingTheSteps')}</p> : <StepOutput messageId={step.messageId} step={kept} />)}
    </div>
  )
}

function StepOutput({ messageId, step }: { messageId: string; step: Step }): ReactNode {
  const [all, setAll] = useState<string>()
  const said = all ?? step.error ?? step.output
  return (
    <>
      <code>{step.input || step.detail || step.label}</code>
      {said && <pre>{said}</pre>}
      {/* The whole of it goes to whoever asked for the work and to admins: the core refuses anyone else, and the summary stays. */}
      {step.outputMore && all === undefined && (
        <button type="button" className="link" onClick={() => void stepOutput(messageId, step.id).then((r) => setAll(r.text), () => setAll(step.error ?? step.output ?? ''))}>
          {L('ui.conversation.seeAll')}
        </button>
      )}
    </>
  )
}

// ---------- the reply's other files ----------

// The pictures taken along the way, when the reply has a card to say which one shows the result: none of
// them competes with it. A card from before proofs says nothing of its pictures, so they stay out.
const foldsPictures = (m: Message): boolean => !!m.run?.result?.state
const NONE: string[] = []

// The reply's files under it: all of them, or, with a card, the ones that aren't pictures.
export function ReplyFiles({ message, leve = false }: { message: Message; leve?: boolean }): ReactNode {
  const ids = message.run?.artifactIds ?? NONE
  const pictures = useStore((s) => (foldsPictures(message) ? s.artifacts.filter((a) => a.kind === 'image' && ids.includes(a.id)).map((a) => a.id).join(',') : ''))
  const shown = pictures ? ids.filter((id) => !pictures.split(',').includes(id)) : ids
  if (!shown.length) return null
  return <div className="artifacts">{leve ? shown.map((id) => <ArtifactCard key={id} id={id} plain />) : <ArtifactGallery ids={shown} />}</div>
}

// "4 imagens dos testes": the pictures the card left out, a click away.
export function TestPictures({ message }: { message: Message }): ReactNode {
  const [open, setOpen] = useState(false)
  const ids = message.run?.artifactIds ?? NONE
  const proof = message.run?.result?.proof
  const key = useStore((s) => (foldsPictures(message) ? s.artifacts.filter((a) => a.kind === 'image' && ids.includes(a.id) && a.id !== proof?.image && a.id !== proof?.imageBefore).map((a) => a.id).join(',') : ''))
  if (!key) return null
  const pictures = key.split(',')
  return (
    <div className={`test-pictures ${open ? 'is-open' : ''}`}>
      <button type="button" className="activity__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{L('ui.resultCard.nTestPictures', { n: pictures.length })}</span>
        <Icon name="chevron" size={11} />
      </button>
      {open && (
        <div className="artifacts">
          <ArtifactGallery ids={pictures} />
        </div>
      )}
    </div>
  )
}
