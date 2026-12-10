// Under the routines' week, with a team: whose each routine is. "Minhas" tell only me; "Dos grupos" are
// the company's, and whoever wants to know when one runs turns "Me avise" on. A row opens the routine.
import { useMemo, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import type { Routine } from '../../../../../shared/types'
import { channelTitle, navigate, useStore, watchRoutine } from '../../../store'
import { Toggle } from '../../Pages'
import { scheduleWords } from '../../routines-view'
import { AgentAvatar, Icon } from '../../ui'
import { routineLists, watching } from './shared-data'

export function ActivityRoutines(): ReactNode {
  const routines = useStore((s) => s.routines)
  const agents = useStore((s) => s.agents)
  const conversations = useStore((s) => s.conversations)
  const you = useStore((s) => s.you)
  const { mine, groups } = useMemo(() => routineLists(routines, you), [routines, you])
  const open = (r: Routine): void => navigate({ kind: 'rotina', id: r.id })
  const what = (r: Routine, mine: boolean, group?: string): ReactNode => {
    const agent = agents.find((a) => a.id === r.agentId)
    return (
      <button className="lvt-rows__go" onClick={() => open(r)}>
        {agent ? <AgentAvatar agent={agent} size={32} still /> : <span className="lvt-rows__noface" aria-hidden />}
        <span className="lvt-rows__text">
          <strong>
            {r.name}
            {!r.enabled && <span className="lv-tag lvt-rows__tag">{L('ui.leve.team.activityRoutines.paused')}</span>}
          </strong>
          <span>
            {[agent?.name, r.trigger ? L('ui.leve.team.activityRoutines.whenSomethingArrives') : scheduleWords(r.schedule)].filter(Boolean).join(' · ')}
            {group && (
              <>
                {' · '}
                <b className="lvt-rows__group">{L('ui.leve.team.activityRoutines.groupGroup', { group })}</b>
              </>
            )}
          </span>
        </span>
        {mine && <Icon name="chevron" size={14} />}
      </button>
    )
  }
  return (
    <>
      <section className="lv-sec">
        <div className="lvt-sec-text">
          <h2 className="lv-h2">{L('ui.leve.team.activityRoutines.mine')}</h2>
          <p>{L('ui.leve.team.activityRoutines.onlyForMeTheyTellOnlyYou')}</p>
        </div>
        {mine.length ? (
          <div className="lv-card lvt-rows">
            {mine.map((r) => (
              <div key={r.id} className="lvt-rows__row">
                {what(r, true)}
              </div>
            ))}
          </div>
        ) : (
          <p className="lv-calm lvt-sec-none">{L('ui.leve.team.activityRoutines.noRoutineOfYourOwnYetAsk')}</p>
        )}
      </section>
      <section className="lv-sec">
        <div className="lvt-sec-text">
          <h2 className="lv-h2">{L('ui.leve.team.activityRoutines.groups')}</h2>
          <p>{L('ui.leve.team.activityRoutines.theyAreTheCompanysOnlyWho')}</p>
        </div>
        {groups.length ? (
          <div className="lv-card lvt-rows">
            {groups.map((r) => {
              const c = conversations.find((x) => x.id === r.conversationId)
              return (
                <div key={r.id} className="lvt-rows__row lvt-rows__row--watch">
                  {what(r, false, c ? channelTitle(c) : undefined)}
                  <label className="lvt-switch">
                    <span>{L('ui.leve.team.activityRoutines.tellMe')}</span>
                    <Toggle on={watching(r, you)} onChange={(on) => watchRoutine(r.id, on)} label={L('ui.leve.team.activityRoutines.tellMeWhenItRunsName', { name: r.name })} />
                  </label>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="lv-calm lvt-sec-none">{L('ui.leve.team.activityRoutines.noGroupRoutineYet')}</p>
        )}
      </section>
    </>
  )
}
