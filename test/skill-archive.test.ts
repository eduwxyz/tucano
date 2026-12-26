import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it } from 'vitest'
import { Db } from '../src/core/db'
import { Skills } from '../src/core/skills'
import { archiveSelectedSkills } from '../src/renderer/src/skill-archive'
import { RpcRejection } from '../src/renderer/src/rpc'
import type { Skill } from '../src/shared/types'

const active = (id: string): Pick<Skill, 'id' | 'state'> => ({ id, state: 'active' })

it('does not count a void reply for a skill deleted after dispatch', async () => {
  const db = new Db(':memory:')
  try {
    const skills = new Skills({ db, emit: () => {} })
    const { id } = skills.save({ name: 'gone', description: 'Test', body: 'Recipe', agents: [] })
    const selectedSkills = new Set([id])
    const result = await archiveSelectedSkills(selectedSkills, () => ({ skills: db.skills(), selectedSkills }), async (target) => {
      skills.remove(target)
      skills.archive(target, true)
    })
    assert.deepEqual(result, { archived: 0, failed: new Set(), unconfirmed: 0, skipped: 1 })
    assert.equal(db.skill(id), undefined)
  } finally {
    db.close()
  }
})

it('recognizes persisted state even if the transport loses the acknowledgement', async () => {
  const row = active('one')
  const selectedSkills = new Set([row.id])
  const result = await archiveSelectedSkills(selectedSkills, () => ({ skills: [row], selectedSkills }), async () => {
    row.state = 'archived'
    throw new Error('Lost reply')
  })
  assert.deepEqual(result, { archived: 1, failed: new Set(), unconfirmed: 0, skipped: 0 })
})

it('leaves both a lost reply and a void reply without a state change unconfirmed', async () => {
  const selectedSkills = new Set(['lost', 'void'])
  const skills = [...selectedSkills].map(active)
  const result = await archiveSelectedSkills(selectedSkills, () => ({ skills, selectedSkills }), async (id) => {
    if (id === 'lost') throw new Error('Disconnected')
  })
  assert.deepEqual(result, { archived: 0, failed: new Set(), unconfirmed: 2, skipped: 0 })
})

it('continues after a rejection and retries only the failed skill', async () => {
  const skills = ['first', 'second', 'last', 'other'].map(active)
  const selectedSkills = new Set(['first', 'second', 'last'])
  const calls: string[] = []
  const archive = async (id: string): Promise<void> => {
    calls.push(id)
    if (id === 'second' && calls.length === 2) throw new RpcRejection('Refused')
    skills.find((k) => k.id === id)!.state = 'archived'
  }
  const result = await archiveSelectedSkills(selectedSkills, () => ({ skills, selectedSkills }), archive)
  assert.deepEqual(calls, ['first', 'second', 'last'])
  assert.equal(result.archived, 2)
  assert.deepEqual([...result.failed], ['second'])
  const retry = await archiveSelectedSkills(result.failed, () => ({ skills, selectedSkills: result.failed }), archive)
  assert.deepEqual(calls, ['first', 'second', 'last', 'second'])
  assert.equal(retry.archived, 1)
  assert.equal(retry.failed.size, 0)
})

it('keeps the entire selection available when every request is refused', async () => {
  const selectedSkills = new Set(['a', 'b'])
  const skills = [...selectedSkills].map(active)
  const result = await archiveSelectedSkills(selectedSkills, () => ({ skills, selectedSkills }), async () => { throw new RpcRejection('Refused') })
  assert.equal(result.archived, 0)
  assert.deepEqual(result.failed, selectedSkills)
})

it('skips removed and reactivated rows while another archive is in flight', async () => {
  const skills = ['one', 'two', 'three'].map(active)
  const ids = new Set(skills.map((k) => k.id))
  const selectedSkills = new Set(ids)
  const calls: string[] = []
  const result = await archiveSelectedSkills(ids, () => ({ skills, selectedSkills }), async (id) => {
    calls.push(id)
    skills[0]!.state = 'archived'
    skills.pop()
    selectedSkills.delete('two') // went away and came back active before its turn
  })
  assert.deepEqual(calls, ['one'])
  assert.deepEqual(result, { archived: 1, failed: new Set(), unconfirmed: 0, skipped: 2 })
})

it('preserves unselected skills, history, assignments and linked files across a partial failure and retry', async () => {
  const db = new Db(':memory:')
  const dir = mkdtempSync(join(tmpdir(), 'skill-archive-'))
  try {
    const source = join(dir, 'SKILL.md')
    const contents = '---\nname: linked\ndescription: When linked\n---\nUse this recipe.\n'
    writeFileSync(source, contents)
    let now = 100
    const skills = new Skills({ db, emit: () => {}, now: () => now })
    const linked = skills.link(source, ['iris', 'leo'])
    const local = skills.save({ name: 'local', description: 'When local', body: 'Recipe', agents: [] })
    skills.save({ ...local, body: 'Revised recipe' })
    const keep = skills.save({ name: 'keep', description: 'Always', body: 'Keep me', agents: ['iris'] })
    skills.save({ ...keep, description: 'Every time' })
    const old = skills.archive(skills.save({ ...keep, id: undefined, name: 'old' }).id, true)!
    const pending = { ...keep, id: 'proposal', state: 'pending' as const, replaces: keep.id, proposedBy: 'iris', reason: 'Update' }
    db.saveSkill(pending)
    const before = db.skills()
    const versions = before.map((k) => db.skillVersions(k.id))
    assert.equal(versions.flat().length, 2)
    now = 200
    const calls: string[] = []
    const selectedSkills = new Set([linked.id, local.id, old.id, pending.id, 'missing'])
    const result = await archiveSelectedSkills(selectedSkills, () => ({ skills: db.skills(), selectedSkills }), async (id) => {
      calls.push(id)
      if (id === local.id) throw new RpcRejection('Refused')
      skills.archive(id, true)
    })
    assert.deepEqual(calls, [linked.id, local.id])
    assert.deepEqual(result, { archived: 1, failed: new Set([local.id]), unconfirmed: 0, skipped: 3 })
    const afterFirst = before.map((k) => k.id === linked.id ? { ...k, state: 'archived', updatedAt: now } : k)
    assert.deepEqual(db.skills(), afterFirst)
    assert.equal(readFileSync(source, 'utf8'), contents)
    assert.deepEqual(before.map((k) => db.skillVersions(k.id)), versions)

    now = 300
    const retry = await archiveSelectedSkills(result.failed, () => ({ skills: db.skills(), selectedSkills: result.failed }), async (id) => {
      calls.push(id)
      skills.archive(id, true)
    })
    assert.deepEqual(calls, [linked.id, local.id, local.id])
    assert.deepEqual(retry, { archived: 1, failed: new Set(), unconfirmed: 0, skipped: 0 })
    assert.deepEqual(db.skills(), afterFirst.map((k) => k.id === local.id ? { ...k, state: 'archived', updatedAt: now } : k))
    assert.equal(readFileSync(source, 'utf8'), contents)
    assert.deepEqual(before.map((k) => db.skillVersions(k.id)), versions)
    assert.deepEqual(skills.forAgent('iris').map((s) => s.id), [keep.id])
    assert.deepEqual(skills.archive(linked.id, false)?.agents, ['iris', 'leo'])
    assert.equal(db.skill(linked.id)?.source, source)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
