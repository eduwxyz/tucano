// Skills (spec §18): recipes an agent follows for a kind of task. Each agent
// sees the names and when to use them in its prompt, and reads a body with
// read_skill when a task matches. Agents propose new skills and changes with
// propose_skill; those wait for me, with a diff, unless I let that agent's apply
// on their own (Agent.skillsAuto). Every change keeps the version before it, so
// any can be undone.
import { randomUUID } from 'node:crypto'
import { L } from '../shared/lang'
import { MAX_SKILL_BODY_LENGTH, skillLengthNote, tooLongSkill } from '../shared/skills'
import type { CoreEvent } from '../shared/rpc'
import { skillApplies, type Agent, type Skill, type SkillChange, type SkillInput } from '../shared/types'
import type { Db } from './db'
import type { ToolDef } from './gateway'
import { frontmatter, readLinked } from './local-skills'
import { readdirSync, readFileSync } from 'node:fs'
import { basename, dirname } from 'node:path'

const MAX_PENDING = 5 // per agent, so an agent can't flood the review

export const READ_SKILL: ToolDef = {
  name: 'read_skill',
  get description() {
    return L('core.skills.readsTheFullRecipeOfOneOf')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        name: { type: 'string', description: L('core.skills.skillsNameAsInTheList') },
        file: {
          type: 'string',
          description: L('core.skills.oneOfTheSupportingFilesThe')
        }
      },
      required: ['name']
    }
  }
}

export const PROPOSE_SKILL: ToolDef = {
  name: 'propose_skill',
  get description() {
    return L('core.skills.proposesANewSkillOrAChange')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        name: {
          type: 'string',
          description: L('core.skills.shortWithHyphensEGCoreTests')
        },
        when_to_use: { type: 'string', description: L('core.skills.inOneSentenceWhatKindOfTask') },
        recipe: {
          type: 'string',
          description: L('core.skills.stepsInMarkdownExactCommands')
        },
        reason: { type: 'string', description: L('core.skills.whyInOneSentenceTheUserSees') }
      },
      required: ['name', 'when_to_use', 'recipe']
    }
  }
}

// The files next to a linked skill's SKILL.md, for the agent to open with read_skill.
function filesNote(source: string): string {
  try {
    const dir = dirname(source)
    const files = readdirSync(dir).filter((f) => /\.(md|txt|json|ya?ml|csv)$/.test(f) && f !== 'SKILL.md')
    return files.length
      ? `\n\n---\n${L('core.skills.thisSkillsSupportingFiles')}: ${files.join(', ')}`
      : ''
  } catch {
    return ''
  }
}

export const SKILL_TOOL_NAMES = new Set([READ_SKILL.name, PROPOSE_SKILL.name])

const exists = (name: string): string => L('core.skills.theresAlreadyASkillCalled', { name })

export const skillName = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)

// The skills a reply changed, with one more. The same one again keeps where the first change started from, so
// Desfazer takes back all the reply did to it.
export const withSkillChange = (list: SkillChange[] = [], c: SkillChange): SkillChange[] => {
  const first = list.find((x) => x.id === c.id)
  return first ? list.map((x) => (x === first ? { ...x, at: c.at } : x)) : [...list, c]
}

type Outcome = { reply: string; error?: boolean; skill?: Skill; change?: SkillChange } // change: it applied on its own

export class Skills {
  constructor(private deps: { db: Db; emit: (e: CoreEvent) => void; notify?: (title: string, body: string) => void; now?: () => number }) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  private store(k: Skill): Skill {
    this.deps.db.saveSkill(k)
    this.deps.emit({ type: 'skill', skill: k })
    return k
  }

  private drop(id: string): void {
    this.deps.db.removeSkill(id)
    this.deps.emit({ type: 'skill_removed', id })
  }

  // Active skills this agent follows, for its prompt.
  forAgent(agentId: string): Skill[] {
    return this.deps.db.skills().filter((s) => skillApplies(s, agentId))
  }

  private active(name: string, except?: string): Skill | undefined {
    return this.deps.db.skills().find((s) => s.state === 'active' && s.name === name && s.id !== except)
  }

  // Me, from the Skills page: takes effect right away, keeping the version before.
  save(input: SkillInput): Skill {
    const name = skillName(input.name)
    const prev = input.id ? this.deps.db.skill(input.id) : undefined
    // A linked skill is edited in Claude Code or Codex; here only who uses it changes.
    if (prev?.source) return this.store({ ...prev, agents: [...new Set(input.agents)], updatedAt: this.now() })
    const description = input.description.trim()
    const body = input.body.trim()
    if (!name) throw new Error(L('core.skills.giveTheSkillAName'))
    if (!description) throw new Error(L('core.skills.sayWhenToUseIt'))
    if (!body) throw new Error(L('core.skills.writeTheRecipe'))
    if (body.length > MAX_SKILL_BODY_LENGTH) throw new Error(tooLongSkill())
    if (this.active(name, input.id)) throw new Error(exists(name))
    if (prev && prev.state === 'active' && (prev.name !== name || prev.description !== description || prev.body !== body)) this.keep(prev, 'me')
    const at = this.now()
    return this.store({ ...prev, id: prev?.id ?? randomUUID(), name, description, body, agents: [...new Set(input.agents)], state: 'active', replaces: undefined, proposedBy: undefined, reason: undefined, createdAt: prev?.createdAt ?? at, updatedAt: at })
  }

  private keep(k: Skill, by: string): number {
    return this.deps.db.addSkillVersion({ skillId: k.id, name: k.name, description: k.description, body: k.body, by, at: this.now() })
  }

  // Several at once, for the same agents: one that can't come (its name is taken, its file is gone) says why, and
  // the others come.
  linkMany(sources: string[], agents: string[]): { linked: Skill[]; failed: { source: string; error: string }[] } {
    const linked: Skill[] = []
    const failed: { source: string; error: string }[] = []
    for (const source of new Set(sources))
      try {
        linked.push(this.link(source, agents))
      } catch (e) {
        failed.push({ source, error: e instanceof Error ? e.message : String(e) })
      }
    return { linked, failed }
  }

  // Me: a skill of my Claude Code or Codex, linked to its file (for all agents unless I pick some).
  link(source: string, agents: string[]): Skill {
    const linked = this.deps.db.skills().find((s) => s.source === source && s.state !== 'pending')
    if (linked) return this.store({ ...linked, state: 'active', agents: [...new Set(agents)], updatedAt: this.now() })
    let text: string
    try {
      text = readFileSync(source, 'utf8')
    } catch {
      throw new Error(L('core.skills.iCouldntReadThatSkill'))
    }
    const fm = frontmatter(text)
    const name = skillName(fm.name || basename(dirname(source)) || '')
    if (!name) throw new Error(L('core.skills.thatSkillHasNoName'))
    if (this.active(name)) throw new Error(exists(name))
    if (fm.body.trim().length > MAX_SKILL_BODY_LENGTH) throw new Error(tooLongSkill())
    const at = this.now()
    return this.store({ id: randomUUID(), name, description: fm.description || name, body: fm.body.trim(), agents: [...new Set(agents)], state: 'active', source, createdAt: at, updatedAt: at })
  }

  // `read_skill`: a linked one is read from its file now, and can open its other files.
  read(agent: Agent, args: Record<string, unknown>): Outcome {
    const name = skillName(String(args['name'] ?? ''))
    // By the stored name read the same way too: a team imported before names were normalized there kept
    // them as written ("Release checklist"), and no name the agent passes would find it otherwise.
    const k = this.forAgent(agent.id).find((s) => s.name === name) ?? this.forAgent(agent.id).find((s) => skillName(s.name) === name)
    if (!k) return { reply: L('core.skills.youDontHaveASkillCalledName', { name }), error: true }
    if (!k.source) return { reply: `# ${k.name}\n${L('core.skills.whenToUse')}: ${k.description}\n\n${k.body}`, skill: k }
    const file = typeof args['file'] === 'string' && args['file'].trim() ? args['file'].trim() : undefined
    try {
      if (file) return { reply: `# ${k.name} · ${file}\n\n${readLinked(k.source, file)}`, skill: k }
      const body = readLinked(k.source)
      if (body.length > MAX_SKILL_BODY_LENGTH) return { reply: tooLongSkill(), error: true }
      if (body !== k.body) this.store({ ...k, body }) // the page shows the version the agents read
      return { reply: `# ${k.name}\n${L('core.skills.whenToUse')}: ${k.description}\n\n${body}${filesNote(k.source)}`, skill: k }
    } catch (e) {
      return {
        reply: file
          ? L('core.skills.iCouldntReadFileMessage', { file, message: e instanceof Error ? e.message : String(e) })
          : L('core.skills.thisSkillsFileIsNoLonger', { source: k.source }),
        error: true
      }
    }
  }

  // `propose_skill`: a new skill, or a change to one of its own, waiting for me.
  // `auto`: this agent's apply on their own; I'm told, and can undo.
  propose(agent: Agent, args: Record<string, unknown>, opts: { auto?: boolean } = {}): Outcome {
    const text = (k: string): string => (typeof args[k] === 'string' ? (args[k] as string).trim() : '')
    const name = skillName(text('name'))
    const description = text('when_to_use')
    const body = text('recipe')
    if (!name || !description || !body) return { reply: L('core.skills.missingNomeQuandoUsarOrReceita'), error: true }
    if (body.length > MAX_SKILL_BODY_LENGTH) return { reply: tooLongSkill(), error: true }
    const all = this.deps.db.skills()
    if (!opts.auto && all.filter((s) => s.state === 'pending' && s.proposedBy === agent.id).length >= MAX_PENDING)
      return { reply: L('core.skills.youAlreadyHaveMaxpending', { maxPending: MAX_PENDING }), error: true }
    const current = this.active(name)
    if (current?.source)
      return {
        reply: L('core.skills.skillNameComesFromAFileOf', { name, source: current.source }),
        error: true
      }
    if (current && !skillApplies(current, agent.id)) return { reply: L('core.skills.theresAlreadyASkillNameThat', { name }), error: true }
    if (current && current.description === description && current.body === body) return { reply: L('core.skills.thatSkillIsAlreadyLikeThat') }
    // A second proposal for the same thing replaces the first one still waiting.
    const waiting = all.find((s) => s.state === 'pending' && s.proposedBy === agent.id && s.name === name)
    const at = this.now()
    if (opts.auto) {
      if (waiting) this.drop(waiting.id) // one still waiting from before is out of date now
      const version = current ? this.keep(current, agent.id) : undefined
      const saved = this.store(
        current ? { ...current, description, body, updatedAt: at } : { id: randomUUID(), name, description, body, agents: [agent.id], state: 'active', proposedBy: agent.id, reason: text('reason') || undefined, createdAt: at, updatedAt: at }
      )
      this.deps.notify?.(L('core.skills.nameSavedASkill', { name: agent.name, hasCurrent: !!current }), `${name}: ${description.replace(/[.\s]+$/, '')}. ${L('core.skills.undoItInSkills')}`)
      const note = skillLengthNote(body.length)
      return {
        reply: `${L('core.skills.skillNameIsInUse', { hasCurrent: !!current, name })}${note ? `\n\n${note}` : ''}`,
        skill: saved,
        change: { id: saved.id, at, ...(version !== undefined ? { version } : {}) }
      }
    }
    const k = this.store({
      id: waiting?.id ?? randomUUID(),
      name,
      description,
      body,
      agents: current ? current.agents : [agent.id],
      state: 'pending',
      replaces: current?.id,
      proposedBy: agent.id,
      reason: text('reason') || undefined,
      createdAt: waiting?.createdAt ?? at,
      updatedAt: at
    })
    this.deps.notify?.(
      L('core.skills.nameProposesASkill', { name: agent.name, hasCurrent: !!current }),
      `${name}: ${description.replace(/[.\s]+$/, '')}. ${L('core.skills.reviewItInSkills')}`
    )
    const note = skillLengthNote(body.length)
    return {
      reply: `${L('core.skills.proposalSentNewSkillName', { hasCurrent: !!current, name })}${note ? `\n\n${note}` : ''}`,
      skill: k
    }
  }

  // A pending proposal becomes the skill (the old version is kept), or goes away.
  decide(id: string, approve: boolean): Skill | undefined {
    const p = this.deps.db.skill(id)
    if (p?.state !== 'pending') return undefined
    if (!approve) return void this.drop(id)
    const target = p.replaces ? this.deps.db.skill(p.replaces) : undefined
    if (target?.state === 'active') {
      this.keep(target, p.proposedBy ?? 'me') // replaced by that agent's proposal
      this.drop(id)
      return this.store({ ...target, description: p.description, body: p.body, updatedAt: this.now() })
    }
    if (this.active(p.name)) throw new Error(exists(p.name))
    return this.store({ ...p, state: 'active', replaces: undefined, updatedAt: this.now() })
  }

  // Back to how it was in that version; the current one is kept, so this can be undone too.
  restore(skillId: string, versionId: number): Skill | undefined {
    const k = this.deps.db.skill(skillId)
    const v = this.deps.db.skillVersions(skillId).find((x) => x.id === versionId)
    if (!k || !v) return undefined
    this.keep(k, 'me')
    return this.store({ ...k, name: this.active(v.name, k.id) ? k.name : v.name, description: v.description, body: v.body, updatedAt: this.now() })
  }

  archive(id: string, archived: boolean): Skill | undefined {
    const k = this.deps.db.skill(id)
    if (!k || k.state === 'pending') return undefined
    if (!archived && this.active(k.name, k.id)) throw new Error(exists(k.name))
    return this.store({ ...k, state: archived ? 'archived' : 'active', updatedAt: this.now() })
  }

  remove(id: string): void {
    this.drop(id)
  }
}
