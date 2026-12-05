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
            {!r.enabled && <span className="lv-tag lvt-rows__tag">{L('pausada', 'paused')}</span>}
          </strong>
          <span>
            {[agent?.name, r.trigger ? L('quando algo chega', 'when something arrives') : scheduleWords(r.schedule)].filter(Boolean).join(' · ')}
            {group && (
              <>
                {' · '}
                <b className="lvt-rows__group">{L(`grupo ${group}`, `group ${group}`)}</b>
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
          <h2 className="lv-h2">{L('Minhas', 'Mine')}</h2>
          <p>{L('Só pra mim: avisam só você.', 'Only for me: they tell only you.')}</p>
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
          <p className="lv-calm lvt-sec-none">{L('Nenhuma rotina só sua ainda. Peça ao Tuca: “toda segunda, me manda o que vence na semana”.', 'No routine of your own yet. Ask Tuca: “every Monday, send me what is due this week”.')}</p>
        )}
      </section>
      <section className="lv-sec">
        <div className="lvt-sec-text">
          <h2 className="lv-h2">{L('Dos grupos', 'The groups’')}</h2>
          <p>{L('São da empresa: só quem cuida do Tucano cria. Quem quiser saber quando rodam liga o Me avise.', 'They are the company’s: only who looks after Tucano makes them. Whoever wants to know when they run turns Tell me on.')}</p>
        </div>
        {groups.length ? (
          <div className="lv-card lvt-rows">
            {groups.map((r) => {
              const c = conversations.find((x) => x.id === r.conversationId)
              return (
                <div key={r.id} className="lvt-rows__row lvt-rows__row--watch">
                  {what(r, false, c ? channelTitle(c) : undefined)}
                  <label className="lvt-switch">
                    <span>{L('Me avise', 'Tell me')}</span>
                    <Toggle on={watching(r, you)} onChange={(on) => watchRoutine(r.id, on)} label={L(`Me avise quando rodar: ${r.name}`, `Tell me when it runs: ${r.name}`)} />
                  </label>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="lv-calm lvt-sec-none">{L('Nenhuma rotina de grupo ainda.', 'No group routine yet.')}</p>
        )}
      </section>
    </>
  )
}
