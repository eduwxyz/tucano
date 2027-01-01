// An agent's first screen: what is its own, one line per thing. What the team also has a choice for (the model, how
// far it goes alone, the monthly limit) says whose the choice is; the rest opens behind its line (Pages.tsx).
import type { ReactNode } from 'react'
import { L, locale } from '../../../shared/lang'
import type { Autonomy } from '../../../shared/actions'
import { nodeOf } from '../../../shared/node-link'
import { amAdmin, ENGINES, modelInfo, navigate, saveRoutine, skillApplies, toast, useStore, windowless, type Agent } from '../store'
import { Block, Line } from './Lines'
import { confirmNoGuardrails, Toggle, type AgentPlace } from './Pages'
import { describeRoutine } from './Routines'
import { LevelPick, LimitPick, ModelPick, Whose } from './TeamRules'
import { tokens } from './ui'

// The first few by name, then how many more.
const FEW = 3
const few = (names: string[]): string => {
  const all = [...new Set(names)]
  return all.length > FEW ? L('ui.agentHome.andMore', { names: all.slice(0, FEW).join(', '), n: all.length - FEW }) : all.join(', ')
}

export function AgentHome({ agent, used, notes, always, team, patch, open, onSpecialize, onArchive }: {
  agent: Agent
  used: number // tokens this month
  notes: number
  always: number // tools allowed for good
  team: { level: Autonomy; model?: string; limit: number }
  patch: (p: Partial<Agent>, now?: boolean) => void
  open: (place: AgentPlace) => void
  onSpecialize?: () => void
  onArchive?: () => void
}): ReactNode {
  const admin = useStore(amAdmin)
  const connectors = useStore((s) => s.connectors)
  const isolated = useStore((s) => s.isolatedComputers)
  const skills = useStore((s) => s.skills.filter((k) => k.state === 'active' && skillApplies(k, agent.id)).length)
  const channels = useStore((s) => s.conversations.filter((c) => c.kind === 'channel' && !c.pair && !c.archived && c.members.includes(agent.id)).map((c) => `#${c.name}`).join('\n')).split('\n').filter(Boolean)
  const routines = useStore((s) => s.routines.filter((r) => r.agentId === agent.id && r.enabled).length)
  const given = connectors.filter((c) => (agent.grants[c.id] ?? 'none') !== 'none')
  const services = given.filter((c) => !nodeOf(c.url)).map((c) => c.name)
  const kind = agent.computerKind ?? 'linux'
  const own = !agent.computer || (kind === 'linux' && !isolated) ? [] : [kind === 'linux' ? L('ui.pages.isolatedLinux') : windowless() ? L('ui.pages.server') : L('ui.pages.thisComputer')]
  const computers = [...own, ...given.filter((c) => nodeOf(c.url)).map((c) => c.name)]
  const web = [agent.web !== false && L('ui.agentHome.searchesTheWeb'), agent.browser && L('ui.agentHome.hasABrowser')].filter((t): t is string => !!t)
  const rules = Object.keys(agent.actionRules ?? {}).length
  const asks = [rules && L('ui.agentHome.nOwnRules', { n: rules }), always && L('ui.agentHome.nAllowedForGood', { n: always })].filter((t): t is string => !!t)
  // What it runs on was signed out or turned off: it doesn't reply until that is seen to.
  const engine = modelInfo(agent.modelId)?.engine
  const down = useStore((s) => !!engine && !agent.accountId && !s.settings.engines[engine].loggedIn && !s.settings.engines[engine].checking)
  const month = new Date().toLocaleDateString(locale(), { month: 'long' })
  return (
    <div className="agent-home">
      <Block title={L('ui.agentHome.howItWorks')}>
        <Line name={L('ui.pages.model')} about={down ? <span className="set-warn">{L('ui.agentHome.engineDown', { label: ENGINES[engine!].label })}</span> : team.model && <Whose name={agent.name} own={!agent.followsModel} />}>
          <ModelPick value={agent.modelId} follows={!!agent.followsModel} team={team.model} disabled={!admin} onChange={(modelId, follows) => patch({ modelId, followsModel: follows }, true)} onOther={() => open('modelo')} />
        </Line>
        <Line name={L('ui.set.howFarAlone')} about={<Whose name={agent.name} own={agent.autonomy !== undefined} />}>
          <LevelPick own={agent.autonomy} team={team.level} disabled={!admin} ask={confirmNoGuardrails} onChange={(autonomy) => patch({ autonomy }, true)} />
        </Line>
        {agent.kind !== 'tuca' && (
          <Line name={L('ui.pages.monthlyLimit')} about={<><Whose name={agent.name} own={!agent.followsLimit} />{used > 0 && ` · ${L('ui.agentHome.usedInMonth', { used: tokens(used), month })}`}</>}>
            <LimitPick value={agent.limit} follows={!!agent.followsLimit} team={team.limit} disabled={!admin} onChange={(limit, follows) => patch({ limit, followsLimit: follows })} />
          </Line>
        )}
        <Line name={L('ui.agentHome.whatItAsksFirst')} about={asks.join(' · ') || L('ui.agentHome.byTheLevel')} open={() => open('autonomia')} />
        <Line name={L('ui.agentHome.moreOfTheModel')} about={L('ui.agentHome.moreOfTheModelAbout')} open={() => open('modelo')} />
      </Block>
      <Block title={L('ui.agentHome.whatItUses')}>
        <Line name={L('ui.set.computer')} about={few(computers) || L('ui.agentHome.noComputer')} open={() => open('computador')} />
        <Line name={L('ui.pages.connectors')} about={few(services) || L('ui.agentHome.noConnector')} open={() => open('conectores')} />
        <Line name={L('ui.pages.webAndBrowser')} about={web.join(', ') || L('ui.agentHome.noWeb')} open={() => open('internet')} />
      </Block>
      <Block title={L('ui.agentHome.whatItKnows')}>
        <Line name={L('ui.pages.instructions')} about={agent.instructions.trim().slice(0, 140) || L('ui.agentHome.noInstructions')} open={() => open('instrucoes')} />
        <Line name="Skills" open={() => open('skills')}>{skills || ''}</Line>
        <Line name={L('ui.agentHome.memories')} open={() => open('memoria')}>{notes || ''}</Line>
        {onSpecialize && <Line name={L('ui.specialty.title')} about={agent.specialty?.area ?? L('ui.agentHome.specialtyAbout')} open={onSpecialize} />}
      </Block>
      <Block title={L('ui.agentHome.whereItIs')}>
        <Line name={L('ui.agentHome.channels')} about={few(channels) || L('ui.agentHome.noChannel')} open={() => open('canais')} />
        <Line name={L('ui.pages.routines')} about={routines ? L('ui.agentHome.nRoutinesOn', { n: routines }) : L('ui.agentHome.noRoutineOn')} open={() => open('rotinas')} />
      </Block>
      {onArchive && (
        <Block>
          <Line name={L('ui.pages.archive')} about={L('ui.agentHome.archiveAbout')} danger open={onArchive} />
        </Block>
      )}
    </div>
  )
}

// Its routines, each on or off; what one does and when is edited in Rotinas.
export function AgentRoutines({ agentId }: { agentId: string }): ReactNode {
  const routines = useStore((s) => s.routines.filter((r) => r.agentId === agentId))
  const connectors = useStore((s) => s.connectors)
  return (
    <Block foot={routines.length ? undefined : L('ui.agentHome.noRoutines')}>
      {routines.map((r) => (
        <Line key={r.id} name={r.name} about={describeRoutine(r, connectors.find((c) => r.trigger && 'connectorId' in r.trigger && c.id === r.trigger.connectorId)?.name)}>
          <Toggle label={r.name} on={r.enabled} onChange={(enabled) => void saveRoutine({ ...r, enabled }).catch((e: unknown) => toast(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e)))} />
        </Line>
      ))}
      <Line name={L('ui.agentHome.openRoutines')} open={() => navigate({ kind: 'routines' })} />
    </Block>
  )
}
