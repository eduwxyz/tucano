// A goal's or an epic's card under a Tuca reply (src/core/goal-proposals.ts): what it would make, or only
// what it would change (as it was → as it will be), in the board's own words. The card around it, with
// Aplicar and Descartar, is Tuca.tsx's.
import type { ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { Guard, Measure } from '../../../../shared/goals'
import type { Agent, EpicChange, EpicCard as EpicProposal, GoalChange, GoalCard as GoalProposal } from '../../../../shared/types'
import { navigate } from '../../store'
import { Icon } from '../ui'
import { scheduleWords } from '../routines-view'
import { fmt, withUnit } from './epics'

type Parts = { head: ReactNode; body: ReactNode; done: ReactNode; apply: string }
type AgentOf = (id: string) => Agent | undefined

const none = (): string => L('nenhum', 'none')

// How we will know it got there, as the new-goal dialog says it.
function howWords(m: Measure): string {
  if (m.how === 'work') return L('Quando os épicos deste objetivo estiverem aceitos', 'When this goal’s epics are accepted')
  if (m.how === 'check') return L(`Quando isto valer: ${m.label ?? ''}`, `When this holds: ${m.label ?? ''}`)
  const from = m.start !== undefined ? L(` (hoje ${withUnit(m.start, m.unit)})`, ` (today ${withUnit(m.start, m.unit)})`) : ''
  return L(`Quando ${m.label ?? 'o número'} chegar a ${withUnit(m.target ?? 0, m.unit)}${from}`, `When ${m.label ?? 'the number'} reaches ${withUnit(m.target ?? 0, m.unit)}${from}`)
}
function whoWords(m: Measure, agentOf: AgentOf): string {
  if (m.how === 'work') return L('O Quadro conta sozinho', 'The board counts by itself')
  if (!m.agentId) return L('Você anota', 'You write it down')
  const when = m.schedule ? ` (${scheduleWords(m.schedule)})` : ''
  return `${agentOf(m.agentId)?.name ?? L('Um agente', 'An agent')}${when}`
}
const guardWords = (g: Guard | null | undefined): string => (g ? `${g.label} ${g.direction === 'below' ? L('abaixo de', 'below') : L('acima de', 'above')} ${fmt(g.limit)}` : none())
const goalState = (s: GoalChange['state']): string => (s === 'archived' ? L('arquivado', 'archived') : L('ativo', 'active'))
const epicState = (s: EpicChange['state']): string => (s === 'done' ? L('concluído', 'done') : L('aberto', 'open'))

function Rows({ rows }: { rows: [string, string, string][] }): ReactNode {
  if (!rows.length) return null
  return (
    <div className="proposal-rows small">
      {rows.map(([label, before, after]) => (
        <div key={label}>
          <span className="muted">{label}</span>
          <span>
            <s className="muted">{before || '—'}</s> → <b>{after || '—'}</b>
          </span>
        </div>
      ))}
    </div>
  )
}
function Facts({ facts }: { facts: [string, string | undefined][] }): ReactNode {
  return (
    <div className="gp-facts small">
      {facts.filter(([, v]) => !!v).map(([label, value]) => (
        <div key={label}>
          <span className="muted">{label}</span>
          <span>{value}</span>
        </div>
      ))}
    </div>
  )
}
const Head = ({ icon, title, sub }: { icon: 'gauge' | 'layers'; title: string; sub: string }): ReactNode => (
  <>
    <span className="proposal-icon">
      <Icon name={icon} size={18} />
    </span>
    <div className="grow">
      <strong>{title}</strong>
      <span className="muted small">{sub}</span>
    </div>
  </>
)
const onBoard = (epic?: string): ReactNode => (
  <button className="link" onClick={() => navigate({ kind: 'board', tab: 'epics', ...(epic ? { epic } : {}) })}>
    {L('Ver no Quadro', 'See on the board')}
  </button>
)

function goalParts(p: GoalProposal, agentOf: AgentOf, title: string): Parts {
  const g = p.goal
  if (!p.goalId) {
    return {
      head: <Head icon="gauge" title={g.title ?? ''} sub={L('Objetivo novo', 'New goal')} />,
      body: (
        <Facts
          facts={[
            [L('Como vamos saber', 'How we will know'), g.measure && howWords(g.measure)],
            [L('Quem mede', 'Who measures'), g.measure && whoWords(g.measure, agentOf)],
            [L('Sem deixar piorar', 'Without letting it get worse'), g.guard ? guardWords(g.guard) : undefined],
            [L('Em foco', 'In focus'), p.focus ? L('Passa a ser o objetivo em foco', 'Becomes the goal in focus') : undefined]
          ]}
        />
      ),
      done: onBoard(),
      apply: L('Criar objetivo', 'Create goal')
    }
  }
  const b = p.before ?? {}
  const rows: [string, string, string][] = []
  if (g.title !== undefined) rows.push([L('Objetivo', 'Goal'), b.title ?? '', g.title])
  if (g.measure !== undefined) {
    const was = b.measure
    if (!was || howWords(was) !== howWords(g.measure)) rows.push([L('Como vamos saber', 'How we will know'), was ? howWords(was) : '', howWords(g.measure)])
    if (!was || whoWords(was, agentOf) !== whoWords(g.measure, agentOf)) rows.push([L('Quem mede', 'Who measures'), was ? whoWords(was, agentOf) : '', whoWords(g.measure, agentOf)])
  }
  if (g.guard !== undefined) rows.push([L('Sem deixar piorar', 'Without letting it get worse'), guardWords(b.guard), guardWords(g.guard)])
  if (g.state !== undefined) rows.push([L('Situação', 'Status'), goalState(b.state), goalState(g.state)])
  return {
    head: <Head icon="gauge" title={g.title ?? title} sub={L('Mudança no objetivo', 'Change to the goal')} />,
    body: (
      <>
        <Rows rows={rows} />
        {p.focus && <p className="hint">{L('Passa a ser o objetivo em foco.', 'It becomes the goal in focus.')}</p>}
      </>
    ),
    done: onBoard(),
    apply: L('Aplicar mudança', 'Apply change')
  }
}

function Tasks({ p, agentOf }: { p: EpicProposal; agentOf: AgentOf }): ReactNode {
  if (!p.tasks?.length) return null
  return (
    <div className="gp-tasks small">
      <span className="muted">{p.epicId ? L('Tarefas novas', 'New tasks') : L('Primeiras tarefas', 'First tasks')}</span>
      <ol>
        {p.tasks.map((t) => (
          <li key={t.title}>
            <span>{t.title}</span>
            {t.agentId && agentOf(t.agentId) && <span className="muted">{agentOf(t.agentId)!.name}</span>}
          </li>
        ))}
      </ol>
    </div>
  )
}

function epicParts(p: EpicProposal, agentOf: AgentOf, title: string): Parts {
  const e = p.epic
  const who = (id: string | null | undefined): string => (id ? (agentOf(id)?.name ?? L('um agente', 'an agent')) : none())
  const bet = (n: number | null | undefined): string => (n === null || n === undefined ? none() : fmt(n))
  const sub = p.goalTitle ? L(`no objetivo “${p.goalTitle}”`, `in the goal “${p.goalTitle}”`) : ''
  if (!p.epicId) {
    return {
      head: <Head icon="layers" title={e.title ?? ''} sub={L(`Épico novo ${sub}`, `New epic ${sub}`).trim()} />,
      body: (
        <>
          <Facts
            facts={[
              [L('Por quê', 'Why'), e.why],
              [L('Pronto quando', 'Done when'), e.doneWhen],
              [L('Fica de fora', 'Left out'), e.outOfScope],
              [L('Responsável', 'In charge'), e.agentId ? who(e.agentId) : undefined],
              [L('Aposta', 'Bet'), typeof e.bet === 'number' ? L(`mover o número em ${fmt(e.bet)}`, `move the number by ${fmt(e.bet)}`) : undefined]
            ]}
          />
          <Tasks p={p} agentOf={agentOf} />
        </>
      ),
      done: p.appliedId ? onBoard(p.appliedId) : undefined,
      apply: p.tasks?.length ? L('Criar épico e tarefas', 'Create epic and tasks') : L('Criar épico', 'Create epic')
    }
  }
  const b = p.before ?? {}
  const rows: [string, string, string][] = []
  if (p.from) rows.push([L('Objetivo', 'Goal'), p.from.title, p.goalTitle])
  if (e.title !== undefined) rows.push([L('Épico', 'Epic'), b.title ?? '', e.title])
  if (e.why !== undefined) rows.push([L('Por quê', 'Why'), b.why ?? '', e.why])
  if (e.doneWhen !== undefined) rows.push([L('Pronto quando', 'Done when'), b.doneWhen ?? '', e.doneWhen])
  if (e.outOfScope !== undefined) rows.push([L('Fica de fora', 'Left out'), b.outOfScope ?? '', e.outOfScope])
  if (e.agentId !== undefined) rows.push([L('Responsável', 'In charge'), who(b.agentId), who(e.agentId)])
  if (e.bet !== undefined) rows.push([L('Aposta', 'Bet'), bet(b.bet), bet(e.bet)])
  if (e.state !== undefined) rows.push([L('Situação', 'Status'), epicState(b.state), epicState(e.state)])
  return {
    head: <Head icon="layers" title={e.title ?? title} sub={L(`Mudança no épico ${sub}`, `Change to the epic ${sub}`).trim()} />,
    body: (
      <>
        <Rows rows={rows} />
        <Tasks p={p} agentOf={agentOf} />
      </>
    ),
    done: onBoard(p.epicId),
    apply: L('Aplicar mudança', 'Apply change')
  }
}

// `title`: the goal's or epic's own title as it is now, for a change that doesn't rename it.
export const goalProposalParts = (p: GoalProposal | EpicProposal, agentOf: AgentOf, title: string): Parts => (p.kind === 'goal' ? goalParts(p, agentOf, title) : epicParts(p, agentOf, title))

// What was done, in a few words (the receipt line and the group's summary).
export function goalProposalLabel(p: GoalProposal | EpicProposal, title: string, done: boolean): string {
  const name = (p.kind === 'goal' ? p.goal.title : p.epic.title) ?? title
  if (p.kind === 'goal') {
    if (p.goalId) return done ? L(`Mudei o objetivo “${name}”.`, `I changed the goal “${name}”.`) : L(`Mudar o objetivo “${name}”`, `Change the goal “${name}”`)
    return done ? L(`Criei o objetivo “${name}”.`, `I made the goal “${name}”.`) : L(`Criar o objetivo “${name}”`, `Create the goal “${name}”`)
  }
  if (p.epicId) return done ? L(`Mudei o épico “${name}”.`, `I changed the epic “${name}”.`) : L(`Mudar o épico “${name}”`, `Change the epic “${name}”`)
  return done ? L(`Criei o épico “${name}”.`, `I made the epic “${name}”.`) : L(`Criar o épico “${name}”`, `Create the epic “${name}”`)
}
