// What the team goes by and what one agent has of its own, the same in both places it shows: in Settings the
// team's choice with whoever is out of it right under ("All but Nina: Careful"), and on the agent's page the same
// choice with "Follow the team" first.
import { useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { AUTONOMY_LEVELS, autonomyLabel, type Autonomy } from '../../../shared/actions'
import { hasMonthlyLimit, safeLimit, SUGGESTED_LIMIT } from '../../../shared/limits'
import type { Settings } from '../../../shared/types'
import { ENGINES, modelInfo, navigate, useStore, type Agent } from '../store'
import { useEngineModels, usableEngines } from './Harness'
import { Line, Pick } from './Lines'
import { AgentAvatar, NumberInput, tokens } from './ui'

export type Rule = 'level' | 'model' | 'limit'

export const limitText = (limit: number): string => (hasMonthlyLimit(limit) ? L('ui.teamRules.nTokens', { n: tokens(limit) }) : L('ui.teamRules.noLimit'))
// What each level means, in the few words a choice has room for (autonomyHint says it all).
export const levelAbout = (level: Autonomy): string => ({ careful: L('ui.teamRules.level.careful'), normal: L('ui.teamRules.level.normal'), free: L('ui.teamRules.level.free') })[level]
// The name of the page with everyone out of a rule.
export const ownTitle = (rule: Rule): string => ({ level: L('ui.teamRules.own.level'), model: L('ui.teamRules.own.model'), limit: L('ui.teamRules.own.limit') })[rule]
export const modelText = (modelId: string): string => modelInfo(modelId)?.label || modelId

// Whoever has a choice of their own. The Tuca has no monthly limit at all (src/core/tuca.ts), so he is never out of that one.
export const outOf = (agents: Agent[], s: Pick<Settings, 'defaultModel'>, rule: Rule): Agent[] =>
  agents.filter((a) => !a.archived && !a.deleted && (rule === 'level' ? a.autonomy !== undefined : rule === 'model' ? !!s.defaultModel && !a.followsModel : a.kind !== 'tuca' && !a.followsLimit))
const ownText = (a: Agent, rule: Rule): string => (rule === 'level' ? autonomyLabel(a.autonomy ?? 'normal') : rule === 'model' ? modelText(a.modelId) : limitText(a.limit))
const openAgent = (id: string): void => navigate({ kind: 'agent', id, back: 'settings' })

// Under the team's choice: one agent by name, more of them as a line that opens the list.
export function Exceptions({ rule, onMany }: { rule: Rule; onMany: () => void }): ReactNode {
  const agents = useStore((s) => s.agents)
  const settings = useStore((s) => s.settings)
  const out = outOf(agents, settings, rule)
  const one = out[0]
  if (!one) return null
  if (out.length === 1)
    return (
      <Line className="set-line--but" mark={<AgentAvatar agent={one} size={26} still />} name={L('ui.teamRules.butName', { name: one.name })} open={() => openAgent(one.id)}>
        {ownText(one, rule)}
      </Line>
    )
  return (
    <Line className="set-line--but" mark={<Faces agents={out} />} name={L('ui.teamRules.butN', { n: out.length })} open={onMany}>
      {null}
    </Line>
  )
}

export function Faces({ agents }: { agents: Agent[] }): ReactNode {
  return (
    <span className="set-faces" aria-hidden>
      {agents.slice(0, 3).map((a) => <AgentAvatar key={a.id} agent={a} size={26} still />)}
    </span>
  )
}

export function ExceptionList({ rule }: { rule: Rule }): ReactNode {
  const agents = useStore((s) => s.agents)
  const settings = useStore((s) => s.settings)
  const out = outOf(agents, settings, rule)
  const team = rule === 'level' ? autonomyLabel(settings.autonomy ?? 'normal') : rule === 'model' ? modelText(settings.defaultModel ?? '') : limitText(settings.defaultLimit)
  return (
    <section className="set-block">
      {out.length > 0 && (
        <div className="set-box">
          {out.map((a) => (
            <Line key={a.id} mark={<AgentAvatar agent={a} size={30} still />} name={a.name} about={a.role} open={() => openAgent(a.id)}>
              {ownText(a, rule)}
            </Line>
          ))}
        </div>
      )}
      <p className="set-foot">{out.length ? L('ui.teamRules.othersFollow', { team }) : L('ui.teamRules.everyoneFollows', { team })}</p>
    </section>
  )
}

const TEAM = 'team'
const followOption = (team: string): { value: typeof TEAM; label: string; hint: string } => ({ value: TEAM, label: L('ui.teamRules.followTheTeam'), hint: L('ui.teamRules.todayTeam', { team }) })

// An agent's level: the team's, or one of its own. `ask` says whether going with no guardrails was confirmed.
export function LevelPick({ own, team, disabled, ask, onChange }: { own?: Autonomy; team: Autonomy; disabled?: boolean; ask: () => Promise<boolean>; onChange: (own: Autonomy | undefined) => void }): ReactNode {
  // Turned down, the pill goes back to what it was.
  const pick = async (v: Autonomy | typeof TEAM): Promise<void> => {
    const next = v === TEAM ? undefined : v
    if ((next ?? team) === 'free' && (own ?? team) !== 'free' && !(await ask())) return
    onChange(next)
  }
  return (
    <span className="set-pick">
      <PickShowing
        name={L('ui.pages.autonomyLevel')}
        showing={autonomyLabel(own ?? team)}
        value={own ?? TEAM}
        disabled={disabled}
        options={[followOption(autonomyLabel(team)), ...AUTONOMY_LEVELS.map((l) => ({ value: l, label: autonomyLabel(l), hint: levelAbout(l) }))]}
        onChange={(v) => void pick(v)}
      />
    </span>
  )
}

// The pill of something that may follow the team says what it comes to ("Opus"), not "Follow the team".
function PickShowing<T extends string>({ showing, options, value, ...rest }: { name: string; showing: string; value: T; disabled?: boolean; options: { value: T; label: string; hint?: string }[]; onChange: (v: T) => void }): ReactNode {
  return <Pick {...rest} value={value} options={options.map((o) => (o.value === value ? { ...o, showing } : o))} />
}

// A model from the ones ready here. `team`: on an agent's page, the model it would follow. `onOther`: the full
// picker, with every harness and a model by name.
const OTHER = 'other'
export function ModelPick({ value, follows, team, disabled, onChange, onOther }: { value: string; follows?: boolean; team?: string; disabled?: boolean; onChange: (modelId: string, follows: boolean) => void; onOther: () => void }): ReactNode {
  const usable = useStore((s) => usableEngines(s.settings))
  const claude = useEngineModels(usable.includes('claude') ? 'claude' : undefined)
  const codex = useEngineModels(usable.includes('codex') ? 'codex' : undefined)
  const listed = [
    ...claude.options.map((o) => ({ value: o.value, label: o.label, hint: ENGINES.claude.label })),
    ...codex.options.map((o) => ({ value: o.value, label: o.label, hint: ENGINES.codex.label }))
  ]
  const engine = modelInfo(value)?.engine
  const all = [
    ...(team ? [followOption(modelText(team))] : []),
    ...(value && !listed.some((o) => o.value === value) ? [{ value, label: modelText(value), hint: engine && ENGINES[engine].label }] : []),
    ...listed,
    { value: OTHER, label: L('ui.harness.otherModel') }
  ]
  return (
    <PickShowing
      name={team ? L('ui.pages.model') : L('ui.teamRules.teamModel')}
      showing={modelText(value)}
      value={follows ? TEAM : value}
      disabled={disabled}
      options={all}
      onChange={(v) => (v === OTHER ? onOther() : v === TEAM ? onChange(team!, true) : onChange(v, false))}
    />
  )
}

// A monthly limit: a few round figures, and any other typed under the line.
const ROUND = [0, 2, 5, 10, 20, 50].map((n) => n * 1_000_000)
export function LimitPick({ value, follows, team, disabled, onChange }: { value: number; follows?: boolean; team?: number; disabled?: boolean; onChange: (limit: number, follows: boolean) => void }): ReactNode {
  const [typing, setTyping] = useState(false)
  const figures = ROUND.includes(value) ? ROUND : [...ROUND, value].sort((a, b) => a - b)
  if (typing)
    return (
      <span className="unit-input">
        <NumberInput autoFocus aria-label={L('ui.pages.monthlyLimitMillionsOfTokens')} min={0.1} step={0.5} value={(hasMonthlyLimit(value) ? value : SUGGESTED_LIMIT) / 1_000_000} onChange={(n) => n > 0 && onChange(safeLimit(n * 1_000_000), false)} onBlur={() => setTyping(false)} />
        <span className="unit-input__unit" aria-hidden>{L('ui.pages.mTokens')}</span>
      </span>
    )
  return (
    <PickShowing
      name={L('ui.pages.monthlyLimit')}
      showing={limitText(value)}
      value={follows && team !== undefined ? TEAM : String(value)}
      disabled={disabled}
      options={[...(team !== undefined ? [followOption(limitText(team))] : []), ...figures.map((n) => ({ value: String(n), label: limitText(n) })), { value: OTHER, label: L('ui.teamRules.otherLimit') }]}
      onChange={(v) => {
        if (v !== OTHER) return v === TEAM ? onChange(team!, true) : onChange(Number(v), false)
        if (!hasMonthlyLimit(value)) onChange(SUGGESTED_LIMIT, false)
        setTyping(true)
      }}
    />
  )
}

// What an agent's line says under its name: whether the choice is the team's or only its own.
export function Whose({ name, own }: { name: string; own: boolean }): ReactNode {
  return own ? <em className="set-own">{L('ui.teamRules.onlyNames', { name })}</em> : <>{L('ui.teamRules.followsTheTeam')}</>
}

