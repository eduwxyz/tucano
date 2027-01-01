import { L } from '../../../../shared/lang'
import { type ReactNode } from 'react'
import Markdown from 'react-markdown'
import { safeUrl } from '../../links'
import { ownClick } from '../../repeat-click'
import remarkGfm from 'remark-gfm'
import { agentById, decideSkill, useStore, type Skill } from '../../store'
import { RECOMMENDED_SKILL_BODY_LENGTH, skillLengthNote } from '../../../../shared/skills'
import { ago, AgentAvatar } from '../ui'
import { Who } from './SkillPeople'
import { Diff } from './SkillDiff'

export function Proposal({ proposal: p }: { proposal: Skill }): ReactNode {
  const agent = useStore((s) => (p.proposedBy ? agentById(s, p.proposedBy) : undefined))
  const current = useStore((s) => (p.replaces ? s.skills.find((k) => k.id === p.replaces) : undefined))
  return (
    <section className="proposal">
      <header>
        {agent && <AgentAvatar agent={agent} size={20} />}
        <strong>{current ? L('ui.skills.skillProposal.changeName', { name: p.name }) : L('ui.skills.skillProposal.newName', { name: p.name })}</strong>
        <span>
          {L('ui.skills.skillProposal.agentProposedAgo', { name: agent?.name, hasName: agent?.name != null, ago: ago(p.createdAt) })}
        </span>
      </header>
      {p.reason && <p className="proposal__why">“{p.reason}”</p>}
      {p.body.length > RECOMMENDED_SKILL_BODY_LENGTH && <p className="hint hint--warn" role="status">{skillLengthNote(p.body.length)}</p>}
      {current ? (
        <Diff before={`${current.description}\n\n${current.body}`} after={`${p.description}\n\n${p.body}`} />
      ) : (
        <>
          <p className="proposal__when">
            <span>{L('ui.skills.skillProposal.whenToUse')}</span> {p.description}
          </p>
          <article className="recipe recipe--box">
            <Markdown urlTransform={safeUrl} remarkPlugins={[remarkGfm]}>{p.body}</Markdown>
          </article>
          <p className="proposal__who">
            {L('ui.skills.skillProposal.for')} <Who ids={p.agents} />. {L('ui.skills.skillProposal.afterApprovalYouCanAssign')}
          </p>
        </>
      )}
      <div className="proposal__acts">
        <button className="btn btn--sm btn--primary" onClick={ownClick(() => decideSkill(p.id, true))}>
          {L('ui.skills.skillProposal.approve')}
        </button>
        <button className="btn btn--sm btn--ghost" onClick={ownClick(() => decideSkill(p.id, false))}>
          {L('ui.skills.skillProposal.refuse')}
        </button>
      </div>
    </section>
  )
}
