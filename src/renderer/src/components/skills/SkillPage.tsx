import { L } from '../../../../shared/lang'
import { skillOrigin } from '../../../../shared/skill-groups'
import { useContext, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import { safeUrl } from '../../links'
import remarkGfm from 'remark-gfm'
import { archiveSkill, saveSkill, useStore, type Skill, type SkillReport, amAdmin } from '../../store'
import { RECOMMENDED_SKILL_BODY_LENGTH, skillLengthNote } from '../../../../shared/skills'
import { InHub } from '../hub-context'
import { Sheet } from '../Pages'
import { ago } from '../ui'
import { Who, AgentPicker } from './SkillPeople'
import { History } from './SkillHistory'

// "lida 3 vezes · todas terminaram bem"
export function result(r?: SkillReport): string {
  const n = r?.reads.replies ?? 0
  if (!r || n === 0) return L('ui.skills.skillPage.notReadYet')
  const ok = r.reads.ok
  return L('ui.skills.skillPage.readNTimesRoundEndedWell', { n, ok: ok === n, round: !(ok === n) ? Math.round((ok / n) * 100) : undefined })
}

export const from = (k: Skill): string => {
  const origin = skillOrigin(k.source)
  if (!origin) return L('ui.skills.skillPage.changedAgo', { ago: ago(k.updatedAt) })
  const who = origin === 'codex' ? 'Codex' : origin === 'claude' ? 'Claude Code' : 'Hermes'
  return L('ui.skills.skillPage.fromYourWho', { who })
}

// The recipe without a first heading that only says the skill's name again: the page has just said it.
export const bodyOf = (k: Pick<Skill, 'name' | 'body'>): string => {
  const first = /^\s*#\s+(.+?)\s*(?:\n|$)/.exec(k.body)
  return first && first[1]!.trim().toLowerCase() === k.name.trim().toLowerCase() ? k.body.slice(first[0].length) : k.body
}

// One skill as a page: when to use it, who does, how it's going, the recipe and its history.
export function SkillPage({ skill: k, stat, onBack, onEdit }: { skill: Skill; stat?: SkillReport; onBack: () => void; onEdit: () => void }): ReactNode {
  const [picking, setPicking] = useState(false)
  const hub = useContext(InHub)
  const admin = useStore(amAdmin)
  const inBatch = useStore((s) => !!s.skillArchive && s.selectedSkills.has(k.id))
  const setAgents = (agents: string[]): void => void saveSkill({ id: k.id, name: k.name, description: k.description, body: k.body, agents, source: k.source })
  const changed = stat?.changedAt && stat.before && stat.since && stat.before.replies + stat.since.replies > 0
  const pct = (r: { replies: number; ok: number }): string => (r.replies ? `${Math.round((r.ok / r.replies) * 100)}%` : '—')
  return (
    <Sheet
      back={{ label: 'Skills', onClick: onBack }}
      title={k.name}
      lede={k.description}
      actions={
        admin && (
          <>
            <button className="text-btn" onClick={onEdit}>
              {L('ui.skills.skillPage.edit')}
            </button>
            <button className="text-btn" disabled={inBatch} onClick={() => (archiveSkill(k.id, true), onBack())}>
              {L('ui.skills.skillPage.archive')}
            </button>
          </>
        )
      }
    >
      {/* Inside Conhecimento the page's head is the hub's: the skill says its own name and use here. */}
      {hub && (
        <header className="skill-head">
          <h1>{k.name}</h1>
          <p>{k.description}</p>
        </header>
      )}
      <div className="skill-strip">
        <span className="skill-strip__who" title={L('ui.skills.skillPage.assignedAgents')}>
          <Who ids={k.agents} />
          {admin && (
            <button className="text-btn" onClick={() => setPicking(!picking)}>
              {picking ? L('ui.skills.skillPage.done') : L('ui.skills.skillPage.change')}
            </button>
          )}
        </span>
        <span title={L('ui.skills.skillPage.performance')}>
          {result(stat)}
          {changed && ` · ${L('ui.skills.skillPage.sinceTheLastChange')}, ${pct(stat.before!)} → ${pct(stat.since!)}`}
        </span>
        <span title={k.source || L('ui.skills.skillPage.source')}>{k.source ? L('ui.skills.skillPage.readFromTheFileFromWhatYou', { from: from(k) }) : L('ui.skills.skillPage.writtenHereFrom', { from: from(k) })}</span>
      </div>
      {picking && (
        <div className="skill-pick">
          <AgentPicker value={k.agents} onChange={setAgents} />
        </div>
      )}
      <section className="read-group">
        <h2>{L('ui.skills.skillPage.instructions')}</h2>
        {k.source && k.body.length > RECOMMENDED_SKILL_BODY_LENGTH && <p className="hint hint--warn" role="status">{skillLengthNote(k.body.length)}</p>}
        {k.body.trim() ? (
          <article className="recipe">
            <Markdown urlTransform={safeUrl} remarkPlugins={[remarkGfm]}>{hub ? bodyOf(k) : k.body}</Markdown>
          </article>
        ) : (
          <p className="read-empty">{L('ui.skills.skillPage.recipeIsReadFromSourceOn', { source: k.source })}</p>
        )}
      </section>
      {admin && !k.source && (
        <section className="read-group">
          <h2>{L('ui.skills.skillPage.history')}</h2>
          <History skill={k} />
        </section>
      )}
    </Sheet>
  )
}
