// A skill an agent proposes, as the Apple Watch shows it (src/server/watch-api.ts): the steps that
// are new, gone or the same against the skill it replaces, and the decision with its way back.
import { UserError } from '../shared/errors'
import type { Person } from '../shared/types'
import type { WatchBlock, WatchPending, WatchSkillBody, WatchSkillDecideResult, WatchSkillUndoResult } from '../shared/watch'
import type { Db } from './db'
import { isAdmin } from './policy-people'
import type { Skills } from './skills'
import { plainText, replyBlocks } from './watch-reply'

const TITLE_MAX = 60
const TITLE_WORDS = 6

type Steps = Extract<WatchPending, { type: 'skill' }>['steps']

// "testar-vitrine" -> "Testar vitrine".
export function humanize(name: string): string {
  const s = name.replace(/[-_]+/g, ' ').trim()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const stepTitle = (text: string): string => {
  const bold = /^\*\*(.+?)\*\*|^__(.+?)__/.exec(text.trim())
  let t: string
  if (bold) t = bold[1] ?? bold[2] ?? ''
  else {
    const plain = plainText(text)
    const colon = plain.indexOf(':')
    t = colon > 0 ? plain.slice(0, colon) : plain.split(' ').slice(0, TITLE_WORDS).join(' ')
  }
  t = plainText(t).replace(/[:.\s]+$/, '')
  return t.length > TITLE_MAX ? `${t.slice(0, TITLE_MAX - 1).replace(/\s+\S*$/, '')}…` : t
}

// The top-level numbered or bullet items and headings of a skill's body, by title (code is skipped).
export function skillSteps(body: string): string[] {
  const out: string[] = []
  let fence: string | undefined
  for (const line of body.replace(/\r\n?/g, '\n').split('\n')) {
    const f = /^\s*(```|~~~)/.exec(line)
    if (f) {
      fence = fence ? undefined : f[1]
      continue
    }
    if (fence) continue
    const m = /^#{1,6}\s+(.*)$/.exec(line) ?? /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line) // no indent: a top-level one
    const title = m ? stepTitle(m[1]!) : ''
    if (title && !out.includes(title)) out.push(title)
  }
  return out
}

const norm = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

// The new body's steps against the old body's, by normalized title. Without an old body, all are added.
export function compareSteps(next: string[], old: string[] | undefined): Steps {
  if (!old) return { added: next, removed: [], same: [] }
  const was = new Set(old.map(norm))
  const is = new Set(next.map(norm))
  return { added: next.filter((s) => !was.has(norm(s))), removed: old.filter((s) => !is.has(norm(s))), same: next.filter((s) => was.has(norm(s))) }
}

// Proposals waiting for a decision: only admins decide skills, so nobody else sees them.
export function pendingSkills(db: Db, person: Person): WatchPending[] {
  if (!isAdmin(person)) return []
  return db
    .skills()
    .filter((s) => s.state === 'pending')
    .map((s): WatchPending => {
      const target = s.replaces ? db.skill(s.replaces) : undefined
      const change = target?.state === 'active'
      const steps = compareSteps(skillSteps(s.body), change ? skillSteps(target.body) : undefined)
      return { type: 'skill', id: s.id, agentId: s.proposedBy ?? null, name: s.name, title: humanize(s.name), reason: s.reason?.trim() || null, change: change ? 'change' : 'new', steps, at: s.updatedAt }
    })
}

// The whole new body of a proposal, as blocks.
export function watchSkillBody(db: Db, person: Person, id: string): WatchSkillBody {
  if (!isAdmin(person)) return { error: 'forbidden' }
  const s = db.skill(id)
  if (s?.state !== 'pending') return { error: 'gone' }
  const blocks: WatchBlock[] = replyBlocks(s.body)
  return { blocks }
}

// Approve or refuse a proposal. An approved change keeps the version before it: that is the way back.
export function watchSkillDecide(skills: Skills, db: Db, person: Person, id: string, approve: boolean): WatchSkillDecideResult {
  if (!isAdmin(person)) return { error: 'forbidden' }
  const p = db.skill(id)
  if (p?.state !== 'pending') return { error: 'gone' }
  const target = p.replaces ? db.skill(p.replaces) : undefined
  const change = target?.state === 'active'
  try {
    skills.decide(id, approve)
  } catch (e) {
    throw new UserError(e instanceof Error ? e.message : String(e)) // a name taken since: its words are the person's
  }
  if (!approve) return { ok: true }
  if (!change) return { ok: true, undo: { skillId: id } }
  const versionId = db.skillVersions(target.id)[0]?.id
  return versionId === undefined ? { ok: true } : { ok: true, undo: { skillId: target.id, versionId } }
}

// Back to the version before (or, for a skill that was new, put away).
export function watchSkillUndo(skills: Skills, db: Db, person: Person, id: string, versionId: number | undefined): WatchSkillUndoResult {
  if (!isAdmin(person)) return { error: 'forbidden' }
  const k = db.skill(id)
  if (!k || k.state === 'pending') return { error: 'gone' }
  try {
    const done = versionId === undefined ? skills.archive(id, true) : skills.restore(id, versionId)
    return done ? { ok: true } : { error: 'gone' }
  } catch (e) {
    throw new UserError(e instanceof Error ? e.message : String(e))
  }
}
