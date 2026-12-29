import assert from 'node:assert/strict'
import { afterEach, beforeEach, it, vi } from 'vitest'
import { archiveSkills, getState, navigate, selectSkills } from '../src/renderer/src/store'
import { skill, skillPort } from './helpers/skill-archive'

let port: Awaited<ReturnType<typeof skillPort>>
const confirm = async (): Promise<boolean> => true
const calls = () => port.requests.map(({ method, params }) => [method, params])
const archive = (name: string) => ['archiveSkill', { id: `id-${name}`, archived: true }]
const messages = () => getState().toasts.map((t) => t.text)
const save = (name: string): void => port.emit({ type: 'skill', skill: skill(name, 'archived') })

beforeEach(async () => {
  Object.assign(globalThis, { window: Object.assign(new EventTarget(), { Event }) })
  port = await skillPort([skill('first'), skill('next'), skill('other')])
  selectSkills(new Set(['id-first', 'id-next']))
})
afterEach(() => vi.useRealTimers())

it('expires a silent request, continues sequentially and ignores its late reply', async () => {
  vi.useFakeTimers()
  const done = archiveSkills(confirm)
  await vi.advanceTimersByTimeAsync(14_999)
  assert.deepEqual(calls(), [archive('first')])
  await vi.advanceTimersByTimeAsync(1)
  assert.deepEqual(calls(), [archive('first'), archive('next')])
  port.reply(0, { error: 'Late refusal' })
  assert.ok(getState().skillArchive)
  save('next')
  port.reply(1)
  await done
  assert.equal(vi.getTimerCount(), 0)
  assert.equal(getState().skillArchive, null)
  assert.deepEqual([...getState().selectedSkills], [])
  assert.deepEqual(messages(), ['1 skill is archived. Couldn’t confirm the archive for 1 skill. Check Skills before retrying.'])
})

it('drops a queued skill permanently on an archive event, even with no render between events', async () => {
  const done = archiveSkills(confirm)
  await Promise.resolve()
  save('next')
  port.emit({ type: 'skill', skill: skill('next') })
  save('first')
  port.reply(0)
  await done
  assert.deepEqual(calls(), [archive('first')])
  assert.deepEqual(messages(), ['1 skill is archived. 1 skill changed in the meantime.'])
  assert.equal(getState().skills.find((k) => k.name === 'next')?.state, 'active')
  assert.equal(getState().selectedSkills.size, 0)
})

it('keeps a live edit eligible but never adds new arrivals or reselects a reactivated row on cancel', async () => {
  await archiveSkills(async (count) => {
    assert.equal(count, 2)
    save('next')
    port.emit({ type: 'skill', skill: skill('next') })
    port.emit({ type: 'skill', skill: { ...skill('first'), description: 'Edited' } })
    port.emit({ type: 'skill', skill: skill('new') })
    return false
  })
  assert.deepEqual(calls(), [])
  assert.deepEqual(messages(), [])
  assert.deepEqual([...getState().selectedSkills], ['id-first'])
  assert.equal(getState().skillArchive, null)
})

it('reconciles deletion after dispatch and a lost acknowledgement against core events', async () => {
  const done = archiveSkills(confirm)
  await Promise.resolve()
  port.emit({ type: 'skill_removed', id: 'id-first' })
  port.reply(0)
  await Promise.resolve()
  save('next')
  port.reply(1, { transport: 0 })
  await done
  assert.deepEqual(calls(), [archive('first'), archive('next')])
  assert.deepEqual(messages(), ['1 skill is archived. 1 skill changed in the meantime.'])
  assert.equal(getState().selectedSkills.size, 0)
})

it('keeps a transport error unconfirmed and only selects an explicit refusal for retry', async () => {
  const done = archiveSkills(confirm)
  await Promise.resolve()
  port.reply(0, { transport: 503 })
  await Promise.resolve()
  port.reply(1, { error: 'Refused' })
  await done
  assert.deepEqual(messages(), ['1 skill couldn’t be archived and remains selected. Couldn’t confirm the archive for 1 skill. Check Skills before retrying.'])
  assert.deepEqual([...getState().selectedSkills], ['id-next'])
  const retry = archiveSkills(confirm)
  await Promise.resolve()
  assert.deepEqual(calls(), [archive('first'), archive('next'), archive('next')])
  save('next')
  port.reply(2)
  await retry
  assert.equal(getState().selectedSkills.size, 0)
  assert.equal(messages().at(-1), '1 skill is archived.')
})

it('uses a saved-state event arriving after transport failure but before the last reply', async () => {
  const done = archiveSkills(confirm)
  await Promise.resolve()
  port.reply(0, { transport: 0 })
  await Promise.resolve()
  save('first')
  save('next')
  port.reply(1)
  await done
  assert.deepEqual(messages(), ['2 skills are archived.'])
  assert.equal(getState().selectedSkills.size, 0)
})

it('stops dispatching and clears the selection if the administrator loses access', async () => {
  const done = archiveSkills(confirm)
  await Promise.resolve()
  port.emit({ type: 'people', people: [{ ...getState().people[0]!, role: 'member' }] })
  port.reply(0, { error: 'Refused' })
  await done
  assert.deepEqual(calls(), [archive('first')])
  assert.deepEqual(messages(), [])
  assert.equal(getState().selectedSkills.size, 0)
  assert.equal(getState().skillArchive, null)
})

it('guards confirmation and execution across navigation and reconciles earlier failures at completion', async () => {
  let prompts = 0
  const ask = async (): Promise<boolean> => { prompts++; return true }
  const done = archiveSkills(ask)
  void archiveSkills(ask)
  await Promise.resolve()
  navigate({ kind: 'settings' })
  port.reply(0, { error: 'Refused' })
  await Promise.resolve()
  navigate({ kind: 'skills' })
  selectSkills(new Set(['id-other']))
  await archiveSkills(ask)
  assert.equal(prompts, 1)
  assert.deepEqual(calls(), [archive('first'), archive('next')])
  port.emit({ type: 'skill_removed', id: 'id-first' })
  port.reply(1, { error: 'Refused' })
  await done
  assert.deepEqual([...getState().selectedSkills], ['id-next'])
  assert.deepEqual(messages(), ['1 skill couldn’t be archived and remains selected. 1 skill changed in the meantime.'])
})
