// What a reply settled, as a card under it (deliver_result, src/core/result-card.ts): the picture that
// shows it (or the one from before and the one from now), a title, where it stands, a few lines, what was
// run to check it, a page to open, and what could come next. A click on one of those last sends it as my
// message in the same conversation, and the buttons rest once anyone wrote after it: the answer comes as
// the next reply.
import { useState, type CSSProperties, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { ranLine, resultBadge, resultFigure, resultRows, resultTone, type ResultFigure } from '../../../shared/result'
import type { Artifact, Message, ResultProof, Step } from '../../../shared/types'
import { openImageMenu } from '../image-menu'
import { artifactUrl, computerOf, isLeve, messageById, messagesIn, openExternal, openPanel, reachable, sendMessage, stepOutput, useStore, useWholeSteps, windowless, type State } from '../store'
import { useSkin } from '../skin'
import { carriesWork, isLive, useFollowed } from '../work'
import { WorkScene } from './Landscape'
import { ArtifactCard, ArtifactGallery, showImages } from './Panel'
import { Picture } from './Picture'
import { Icon } from './ui'
import { Crew, HowItWasDone } from './WorkCard'

export function ResultCard({ message }: { message: Message }): ReactNode {
  const leve = useStore(isLeve)
  const [sent, setSent] = useState<string | null>(null)
  // Someone already wrote after it (clicked here before, or answered in words): its moment has passed.
  const after = useStore((s) => messagesIn(s, message.conversationId).some((m) => m.author.kind === 'person' && m.at > (message.run?.endedAt ?? message.at)))
  const r = message.run?.result
  // A longer piece of work ends with who did it, over the place of the look the app wears, and the way back into it.
  const carries = useStore((s) => !leve && carriesWork(s, message))
  const followed = useFollowed(carries ? message.run?.job : undefined)
  const work = followed && !isLive(followed.work) ? followed : undefined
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
  const figure = leve ? undefined : resultFigure(r)
  // What is left for the person and what nobody checked read as sentences, under the facts; the number drawn isn't told twice.
  const closing = (r.needs ? 1 : 0) + (r.unchecked ? 1 : 0)
  const all = resultRows(r)
  const notes = closing ? all.slice(-closing) : []
  const told = figure && figure.row === undefined ? [r.proof?.before, r.proof?.now] : []
  const facts = all.slice(0, all.length - closing).filter((x, i) => !told.includes(x.value) && !(figure?.kind === 'share' && figure.row !== undefined && i === figure.row + all.length - closing - r.rows.length))
  const scene = !!work && !r.proof?.image && r.state !== 'stopped'
  const justEnded = !!work && Date.now() - (message.run?.endedAt ?? 0) < 4_000
  const link = r.link && open && (
    <button key="link" data-use="result_link" className={button(linkFirst)} title={r.link.url} onClick={() => follow(agentId, open)}>
      <Icon name="out" size={13} /> {r.link.label ?? L('ui.resultCard.open')}
    </button>
  )
  return (
    <section className={`rcard ${scene ? 'has-scene' : ''}`} aria-label={r.title}>
      {r.proof?.image && <ProofPictures proof={r.proof} />}
      {scene && <Scene crew={work.work.crew} at={work.work.endedAt ?? work.now} isNew={justEnded} />}
      <header className="rcard__head">
        <h3 className="rcard__title">{r.title}</h3>
        {badge && <span className={`rcard__badge is-${tone}`}>{badge}</span>}
      </header>
      {figure && <Figure of={figure} />}
      {facts.length > 0 && (
        <dl className={`rcard__rows ${facts.every(isShort) && facts.length > 1 ? 'is-facts' : ''}`}>
          {facts.map((row, i) => (
            <div key={i}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {notes.map((row) => (
        <p key={row.label} className="rcard__note">
          <b>{row.label}:</b> {row.value}
        </p>
      ))}
      {r.proof?.step && <ProofStep step={r.proof.step} />}
      {link || r.actions?.length ? (
        <div className="rcard__actions">
          {linkFirst && link}
          {r.actions?.map((a, i) => (
            <button key={a} data-use="result_action" className={button(i === 0 && !(link && linkFirst))} disabled={sent !== null || after} onClick={() => go(a)}>
              {a}
            </button>
          ))}
          {!linkFirst && link}
        </div>
      ) : null}
      {work && <HowItWasDone work={work.work} now={work.now} faces={!scene} />}
    </section>
  )
}

// Who did it, standing in the place of the look the app wears; with a look that has none, only them.
function Scene({ crew, at, isNew }: { crew: string[]; at: number; isNew: boolean }): ReactNode {
  const skin = useSkin()
  return (
    <div className={`rcard__scene ${skin && skin !== 'papel' ? '' : 'is-plain'} ${isNew ? 'is-new' : ''}`}>
      <WorkScene skin={skin} at={at} />
      <Crew ids={crew} size={46} />
    </div>
  )
}

// A value that reads at a glance, over its label; anything longer keeps a line of its own.
const isShort = (x: { label: string; value: string }): boolean => x.value.length <= 34 && x.label.length <= 24

const DOTS = 40
function Figure({ of: f }: { of: ResultFigure }): ReactNode {
  if (f.kind === 'change') {
    const most = Math.max(f.before, f.now)
    return (
      <div className="figure">
        <p>
          <b>{f.figure}</b>
          {L('ui.resultCard.beforeItWas', { was: f.was })}
        </p>
        <div className="figure__bars" aria-hidden>
          {([[L('shared.result.before'), f.before, f.was], [L('shared.result.now'), f.now, f.figure]] as const).map(([label, n, said]) => (
            <span key={label}>
              {label}
              <i>
                <u style={{ width: `${(n / most) * 100}%` }} />
              </i>
              {said}
            </span>
          ))}
        </div>
      </div>
    )
  }
  return (
    <div className="figure">
      <p>
        <b>{f.figure}</b>
        {[f.words, f.before !== undefined ? L('ui.resultCard.beforeItWas', { was: f.before }) : ''].filter(Boolean).join(' · ')}
      </p>
      {f.of <= DOTS ? (
        <span className="figure__dots" style={{ '--n': f.of > 20 ? 10 : Math.min(10, f.of) } as CSSProperties} aria-hidden>
          {Array.from({ length: f.of }, (_, i) => (
            <i key={i} className={i < f.ok ? 'is-ok' : ''} style={{ animationDelay: `${0.4 + i * 0.03}s` }} />
          ))}
        </span>
      ) : (
        <span className="figure__share" aria-hidden>
          <u style={{ width: `${(f.ok / f.of) * 100}%` }} />
        </span>
      )}
    </div>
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
        <ProofPicture of={now} />
      </div>
    )
  return (
    <div className="rcard__proof rcard__proof--pair">
      {([[L('shared.result.before'), before], [L('shared.result.after'), now]] as const).map(([label, a]) => (
        <figure key={a.id}>
          <figcaption>{label}</figcaption>
          <ProofPicture of={a} />
        </figure>
      ))}
    </div>
  )
}

function ProofPicture({ of: a }: { of: Artifact }): ReactNode {
  const [wide, setWide] = useState(false)
  return (
    <Picture title={a.title} url={artifactUrl(a)}>
      {({ attempt, frame, img }) => (
        <button
          {...frame}
          className="rcard__picture"
          title={a.title}
          onClick={() => showImages(a)}
          onContextMenu={(e) => {
            e.preventDefault()
            openImageMenu({ url: artifactUrl(a), title: a.title, surface: 'reply', conversationId: a.conversationId }, { x: e.clientX, y: e.clientY })
          }}
        >
          <img
            key={attempt}
            {...img}
            alt={a.title}
            className={wide ? 'is-wide' : undefined}
            onLoad={(e) => {
              setWide(e.currentTarget.naturalWidth > e.currentTarget.naturalHeight)
              img.onLoad()
            }}
          />
        </button>
      )}
    </Picture>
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

export function StepOutput({ messageId, step }: { messageId: string; step: Step }): ReactNode {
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

// The reply's files under it: all of them, or the ones that aren't pictures when a card has those: its result's, or the
// one that follows the work while it goes on (`onCard`).
export function ReplyFiles({ message, leve = false, onCard = false }: { message: Message; leve?: boolean; onCard?: boolean }): ReactNode {
  const ids = message.run?.artifactIds ?? NONE
  const pictures = useStore((s) => (onCard || foldsPictures(message) ? s.artifacts.filter((a) => a.kind === 'image' && ids.includes(a.id)).map((a) => a.id).join(',') : ''))
  // The pictures a question offers are on it already.
  const offered = (message.run?.questions ?? []).flatMap((q) => (q.options ?? []).flatMap((o) => o.image ?? []))
  const shown = (pictures ? ids.filter((id) => !pictures.split(',').includes(id)) : ids).filter((id) => !offered.includes(id))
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
