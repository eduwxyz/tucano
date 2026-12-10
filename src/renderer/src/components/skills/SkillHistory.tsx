import { L } from '../../../../shared/lang'
import { useEffect, useState, type ReactNode } from 'react'
import { agentById, restoreSkill, skillVersions, useStore, type Skill, type SkillVersion } from '../../store'
import { time } from '../ui'
import { Diff } from './SkillDiff'

export function History({ skill }: { skill: Skill }): ReactNode {
  const [versions, setVersions] = useState<SkillVersion[] | null>(null)
  const [showing, setShowing] = useState<number | null>(null)
  const who = useStore((s) => (by: string) => (by === 'me' ? s.me.name : (agentById(s, by)?.name ?? L('ui.skills.skillHistory.agent'))))
  useEffect(() => {
    void skillVersions(skill.id).then(setVersions)
  }, [skill.id, skill.updatedAt])
  if (!versions) return <p className="muted small">{L('ui.skills.skillHistory.fetchingTheHistory')}</p>
  if (versions.length === 0) return <p className="muted small">{L('ui.skills.skillHistory.noChangesYetThisIsTheFirst')}</p>
  return (
    <div className="skill__history">
      {versions.map((v) => (
        <div key={v.id}>
          <div className="row row--center small">
            <span className="grow">
              {L('ui.skills.skillHistory.before')} {time(v.at)} <span className="muted">· {v.by === 'me' ? L('ui.skills.skillHistory.changedByWho', { who: who(v.by) }) : L('ui.skills.skillHistory.changedByAProposalFromWho', { who: who(v.by) })}</span>
            </span>
            <button className="link small" onClick={() => setShowing(showing === v.id ? null : v.id)}>
              {showing === v.id ? L('ui.skills.skillHistory.hide') : L('ui.skills.skillHistory.whatChanged')}
            </button>
            <button className="btn btn--xs" onClick={() => restoreSkill(skill.id, v.id)}>
              {L('ui.skills.skillHistory.restoreVersion')}
            </button>
          </div>
          {showing === v.id && <Diff before={`${v.description}\n\n${v.body}`} after={`${skill.description}\n\n${skill.body}`} />}
        </div>
      ))}
    </div>
  )
}
