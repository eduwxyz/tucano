import { memo, useEffect, useMemo, useState, type ReactNode } from 'react'
import { L, locale } from '../../../shared/lang'
import { readable } from '../../../shared/reading'
import { saidAt, type Delegation, type Message } from '../../../shared/types'
import type { Step, StepState } from '../backstage'
import { runStep } from '../board'
import { firstSentence } from '../plain'
import type { Shown } from '../routine-runs'
import { agentById, useStore, type Agent } from '../store'
import { AgentAvatar, Icon, roughly } from './ui'

// One agent's part of the work, for a line to add up: from a step of a thread, or from work asked in another place.
export interface Part {
  to: string
  state: StepState
  from: number
  until: number
  doing?: string
}
export const partsOfSteps = (steps: Step[]): Part[] =>
  steps.map((s) => ({ to: s.to, state: s.state, from: s.request.at, until: Math.max(...[s.request, ...s.replies].map(saidAt)), doing: runStep(s.replies.at(-1)?.run) }))
// `approval`: whether the approval a piece of work stopped on still waits on the person.
export const partsOfDelegations = (list: Delegation[], approval: (id: string) => boolean): Part[] =>
  list.map((d) => ({
    to: d.to,
    state: d.state === 'open' ? ((d.asking && !d.askingTold) || (d.approval && approval(d.approval)) ? 'waiting' : 'live') : d.state === 'cancelled' ? 'stopped' : d.state,
    from: d.createdAt,
    until: d.endedAt ?? d.createdAt
  }))

const lower = (t: string): string => (/^\p{Lu}\p{Ll}/u.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t)
const listed = (names: string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(', ')} ${L('ui.waiting.and')} ${names.at(-1)}` : (names[0] ?? ''))

export interface LineText {
  tone: '' | 'is-live' | 'is-warn'
  agents: string[] // the faces: who it is about right now, or everyone once it's over
  text: string
  side: string
}

// The whole work in a few words: who it waits on, who is at it, or how many steps it took. A step that didn't
// finish only counts against it when it was the agent's last.
export function lineOf(parts: Part[], nameOf: (agentId: string) => string): LineText {
  const of = (state: StepState): string[] => [...new Set(parts.filter((p) => p.state === state).map((p) => p.to))]
  const names = (ids: string[]): string => listed(ids.map(nameOf))
  const n = parts.length
  const count = n > 1 ? L('ui.backstage.steps', { n }) : ''
  const waiting = of('waiting')
  if (waiting.length) return { tone: 'is-warn', agents: waiting, text: L('ui.backstage.waitsOnYou', { names: names(waiting), n: waiting.length }), side: count }
  const live = of('live')
  if (live.length) {
    const doing = live.length === 1 ? parts.findLast((p) => p.state === 'live')?.doing : undefined
    return { tone: 'is-live', agents: live, text: doing ? `${names(live)} · ${lower(doing)}` : L('ui.backstage.atWork', { names: names(live), n: live.length }), side: count }
  }
  const all = [...new Set(parts.map((p) => p.to))]
  const last = new Map(parts.map((p) => [p.to, p.state]))
  const unfinished = all.filter((id) => last.get(id) === 'failed')
  const stopped = parts.every((p) => p.state === 'stopped')
  const what = all.length > 1 ? L('ui.backstage.stepsWithAgents', { n, agents: all.length }) : L('ui.backstage.stepsWithName', { n, name: names(all) })
  const took = Math.max(...parts.map((p) => p.until)) - Math.min(...parts.map((p) => p.from))
  return {
    tone: unfinished.length ? 'is-warn' : '',
    agents: all,
    text: unfinished.length ? `${what} · ${L('ui.backstage.didNotFinish', { names: names(unfinished), n: unfinished.length })}` : stopped ? `${what} · ${L('ui.backstage.stopped')}` : what,
    side: took >= 1000 ? roughly(took) : ''
  }
}

const Faces = ({ ids, busy }: { ids: string[]; busy: boolean }): ReactNode => {
  const agents = useStore((s) => s.agents)
  return (
    <span className="backstage__faces" aria-hidden>
      {ids.slice(0, 4).map((id) => {
        const a = agents.find((x) => x.id === id)
        return a && <AgentAvatar key={id} agent={a} size={20} busy={busy} still={!busy} />
      })}
    </span>
  )
}

// The line itself, in a thread and on the card in the channel.
export function WorkLine({ line, open, onToggle }: { line: LineText; open: boolean; onToggle?: () => void }): ReactNode {
  const inner = (
    <>
      <Faces ids={line.agents} busy={line.tone === 'is-live'} />
      <span className={`backstage__text ${line.tone}`}>{line.text}</span>
      {line.side && <span className="backstage__side">{line.side}</span>}
      {onToggle && (
        <span className="backstage__chev" aria-hidden>
          <Icon name="chevron" size={12} />
        </span>
      )}
    </>
  )
  return onToggle ? (
    <button type="button" className="backstage__line" aria-expanded={open} onClick={onToggle}>
      {inner}
    </button>
  ) : (
    <div className="backstage__line">{inner}</div>
  )
}

// What the agents did between themselves in a thread, as one line. It opens to the steps, and each step to
// everything it was: the request, the replies with their files and activity, and what was said on the way.
// `row`: a message as the conversation draws it.
export const BackstageLine = memo(function BackstageLine({ line, focus, row }: { line: Extract<Shown, { kind: 'backstage' }>; focus?: string; row: (message: Message) => ReactNode }): ReactNode {
  const steps = line.stretch.steps
  // Opened on one of its messages (from the Board, say): the line opens on it.
  const target = focus ? steps.find((s) => [s.request, ...s.replies, ...s.notes].some((m) => m.id === focus))?.request.id : undefined
  const [open, setOpen] = useState(!!target)
  const [shown, setShown] = useState<string | undefined>(target)
  useEffect(() => {
    if (!target) return
    setOpen(true)
    setShown(target)
  }, [target])
  const agents = useStore((s) => s.agents)
  const text = useMemo(() => lineOf(partsOfSteps(steps), (id) => agents.find((a) => a.id === id)?.name ?? L('ui.conversation.agent')), [steps, agents])
  return (
    <div className={`backstage ${open ? 'is-open' : ''}`} data-id={line.key}>
      <WorkLine line={text} open={open} onToggle={() => setOpen(!open)} />
      {open && (
        <ol className="backstage__steps">
          {steps.map((s) => (
            <StepRow key={s.request.id} step={s} shown={line.shown} open={shown === s.request.id} onToggle={() => setShown(shown === s.request.id ? undefined : s.request.id)} row={row} />
          ))}
        </ol>
      )}
    </div>
  )
})

const LEAD = /^@\S+?,\s*(um pedido|a request):\s*/i

// What a step came to: the first sentence of its answer. Until there is one, what was asked.
export function stepSaid(step: Step): string {
  const answer = step.state === 'done' ? step.replies.findLast((m) => m.text.trim())?.text : undefined
  return answer ? firstSentence(readable(answer)) : step.request.title ? firstSentence(step.request.title) : firstSentence(step.request.text.replace(LEAD, ''))
}

function StepRow({ step, shown, open, onToggle, row }: { step: Step; shown: string[]; open: boolean; onToggle: () => void; row: (message: Message) => ReactNode }): ReactNode {
  const agent = useStore((s): Agent | undefined => agentById(s, step.to))
  const last = step.replies.at(-1)
  const files = step.replies.reduce((n, m) => n + (m.run?.artifactIds?.length ?? 0), 0)
  const side = {
    live: L('ui.backstage.now'),
    waiting: L('ui.backstage.waitsOnYouShort'),
    failed: L('ui.conversation.didNotFinish'),
    stopped: L('ui.backstage.stopped'),
    done: new Date(saidAt(last ?? step.request)).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  }[step.state]
  return (
    <li className="backstage__step">
      <button type="button" className="backstage__head" aria-expanded={open} onClick={onToggle}>
        {agent && <AgentAvatar agent={agent} size={20} busy={step.state === 'live'} still={step.state !== 'live'} />}
        <span className="backstage__name">{agent?.name ?? L('ui.conversation.agent')}</span>
        <span className="backstage__said">{stepSaid(step)}</span>
        {files > 0 && (
          <span className="backstage__files" title={L('ui.backstage.files', { n: files })}>
            <Icon name="clip" size={11} />
            {files}
          </span>
        )}
        <span className={`backstage__side ${step.state === 'waiting' || step.state === 'failed' ? 'is-warn' : ''}`}>{side}</span>
        <span className="backstage__chev" aria-hidden>
          <Icon name="chevron" size={12} />
        </span>
      </button>
      {open && (
        <div className="backstage__body">
          {[step.request, ...step.replies.filter((m) => !shown.includes(m.id)), ...step.notes].map((m) => (
            <div key={m.id}>{row(m)}</div>
          ))}
        </div>
      )}
    </li>
  )
}
