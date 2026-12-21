// The Trajectory's opt-in setting: off by default (nothing recorded, no database created), the
// retention days from Settings, and the admin's size, delete and export over the real core.
import { existsSync, mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { TrajectoryIndex } from '../src/core/trajectory-db'
import { TrajectoryRecorder } from '../src/core/trajectory'
import { TrajectoryStore, trajectoryRetentionDays } from '../src/core/trajectory-store'
import type { Message, Settings } from '../src/shared/types'
import type { Snapshot } from '../src/shared/rpc'
import type { TrajectoryTree } from '../src/shared/trajectory'
import { bootCore, type Client } from './helpers/core'

const DAY = 24 * 60 * 60 * 1000
const T0 = 1_700_000_000_000
const fresh = (): string => join(mkdtempSync(join(tmpdir(), 'trajectory-settings-')), 'trajectory.db')

type Prefs = Pick<Settings, 'trajectoryEnabled' | 'trajectoryRetentionDays'>

const message = (id: string, at: number): Message =>
  ({
    id,
    conversationId: 'st-channel',
    author: { kind: 'agent', id: 'a1' },
    text: `resposta ${id}`,
    at,
    run: { startedAt: at, status: 'done', endedAt: at, steps: [{ id: `${id}-s1`, label: 'passo', status: 'done' }] }
  }) as unknown as Message

const startOf = (id: string) => ({ jobId: `job-${id}`, agentId: 'a1', agentName: 'Lia', engine: 'claude', model: 'sonnet' })

describe('the Trajectory switch and retention days', () => {
  it('starts off: records nothing, creates no database, and reads empty without creating one', () => {
    const path = fresh()
    const prefs: Prefs = {}
    const store = new TrajectoryStore(path, () => prefs)
    const recorder = new TrajectoryRecorder({ index: store, enabled: () => store.enabled() })
    const m = message('m1', T0)
    recorder.startReply(m, startOf('m1'))
    recorder.request(m, { engine: 'claude', model: 'sonnet', system: 'sistema', prompt: 'oi' })
    recorder.syncSteps(m)
    recorder.finish(m)
    expect(store.enabled()).toBe(false)
    expect(existsSync(path)).toBe(false)
    expect(store.sizeBytes()).toBe(0)
    expect(store.nodes({}).nodes).toEqual([])
    expect(store.notes({}).notes).toEqual([])
    expect(store.node('nope')).toBeUndefined()
    expect(existsSync(path)).toBe(false)
    store.close()
  })

  it('records while on, keeps everything and stops writing when turned off, and resumes with the old data', () => {
    const path = fresh()
    const prefs: Prefs = { trajectoryEnabled: true }
    const store = new TrajectoryStore(path, () => prefs)
    const recorder = new TrajectoryRecorder({ index: store, enabled: () => store.enabled() })
    const m1 = message('m1', T0)
    recorder.startReply(m1, startOf('m1'))
    recorder.request(m1, { engine: 'claude', model: 'sonnet', system: 'sistema', prompt: 'oi' })
    recorder.syncSteps(m1)
    recorder.finish(m1)
    expect(existsSync(path)).toBe(true)
    const written = store.nodes({}).nodes
    expect(written.length).toBeGreaterThan(0)
    expect(written.some((n) => n.key === 'reply:m1')).toBe(true)

    prefs.trajectoryEnabled = false
    store.refresh()
    expect(store.enabled()).toBe(false)
    const m2 = message('m2', T0 + 1000)
    recorder.startReply(m2, startOf('m2'))
    recorder.request(m2, { engine: 'claude', model: 'sonnet', system: 'sistema', prompt: 'oi' })
    recorder.syncSteps(m2)
    recorder.finish(m2)
    expect(store.nodes({}).nodes.map((n) => n.id)).toEqual(written.map((n) => n.id))

    prefs.trajectoryEnabled = true
    store.refresh()
    const m3 = message('m3', T0 + 2000)
    recorder.startReply(m3, startOf('m3'))
    recorder.finish(m3)
    const after = store.nodes({}).nodes
    expect(after.length).toBeGreaterThan(written.length)
    expect(after.some((n) => n.key === 'reply:m1')).toBe(true)
    expect(after.some((n) => n.key === 'reply:m3')).toBe(true)
    store.close()
  })

  it('normalizes the retention days: 1 to 365 kept, anything else falls back to 30', () => {
    const cases: [unknown, number][] = [
      [1, 1],
      [365, 365],
      [30, 30],
      ['14', 14],
      [0, 30],
      [-5, 30],
      ['', 30],
      ['   ', 30],
      ['abc', 30],
      [1.5, 30],
      [365.5, 30],
      [366, 30],
      [NaN, 30],
      [Infinity, 30],
      [undefined, 30],
      [null, 30],
      [{}, 30]
    ]
    for (const [input, want] of cases) expect(trajectoryRetentionDays(input), String(input)).toBe(want)
  })

  it('prunes with the configured days on open, on the hourly batch and when the days change', () => {
    const path = fresh()
    let now = T0
    let index = new TrajectoryIndex(path, () => now, () => 7)
    const oldNode = index.putNode({ key: 'step:old', kind: 'step', conversationId: 'st-channel', title: 'velho', at: T0 - 10 * DAY })
    const freshNode = index.putNode({ key: 'step:fresh', kind: 'step', conversationId: 'st-channel', title: 'novo', at: T0 - 2 * DAY })
    index.putBlob(oldNode.id, 'velho', 5, false, T0 - 10 * DAY)
    index.putBlob(freshNode.id, 'novo', 4, false, T0 - 2 * DAY)
    index.putNote({ id: 'n-old', nodeId: oldNode.id, personId: 'p1', text: 'fica', at: T0 - 10 * DAY, editedAt: null })
    index.close()

    // On open: past 7 days goes, within 7 days stays; the node and the note stay.
    now = T0
    index = new TrajectoryIndex(path, () => now, () => 7)
    expect(index.blob(oldNode.id)).toBeNull()
    expect(index.node(oldNode.id)).toMatchObject({ hasBlob: false, title: 'velho', noteCount: 1 })
    expect(index.blob(freshNode.id)).toBe('novo')

    // On the hourly batch: a payload valid when written is swept once it passes the configured days.
    const mid = index.putNode({ key: 'step:mid', kind: 'step', conversationId: 'st-channel', title: 'meio', at: T0 - 6 * DAY })
    index.putBlob(mid.id, 'meio', 4, false, T0 - 6 * DAY)
    expect(index.blob(mid.id)).toBe('meio')
    now = T0 + 2 * DAY
    const recent = index.putNode({ key: 'step:recent', kind: 'step', conversationId: 'st-channel', title: 'agora', at: now })
    index.putBlob(recent.id, 'agora', 5, false, now)
    expect(index.blob(mid.id)).toBeNull()
    expect(index.blob(recent.id)).toBe('agora')
    index.close()

    // On change: the configured days change and an open database sweeps at once, one bounded batch.
    const path2 = fresh()
    const prefs: Prefs = { trajectoryEnabled: true, trajectoryRetentionDays: 30 }
    let now2 = T0
    const seed = new TrajectoryIndex(path2, () => now2, () => 30)
    const kept = seed.putNode({ key: 'step:kept', kind: 'step', conversationId: 'st-channel', title: 'dez dias', at: T0 - 10 * DAY })
    seed.putBlob(kept.id, 'dez dias', 8, false, T0 - 10 * DAY)
    seed.close()
    const store = new TrajectoryStore(path2, () => prefs, () => now2)
    expect(store.blob(kept.id)).toBe('dez dias')
    prefs.trajectoryRetentionDays = 7
    store.refresh()
    expect(store.blob(kept.id)).toBeNull()
    expect(store.node(kept.id)).toMatchObject({ hasBlob: false, title: 'dez dias' })
    store.close()
  })

  it('reports the file size, deletes the file, and exports nodes, notes, checks and payloads', () => {
    const path = fresh()
    const prefs: Prefs = { trajectoryEnabled: true }
    const store = new TrajectoryStore(path, () => prefs)
    expect(store.sizeBytes()).toBe(0)
    const node = store.putNode({ key: 'reply:m1', kind: 'reply', conversationId: 'st-channel', messageId: 'm1', agentId: 'a1', title: 'Lia', status: 'done', at: T0 })
    store.putBlob(node.id, '{"text":"oi"}', 13, false, T0)
    store.putNote({ id: 'n1', nodeId: node.id, personId: 'p1', text: 'nota', at: T0, editedAt: null })
    store.setChecked(node.id, 'p1', T0)
    expect(store.sizeBytes()).toBe(statSync(path).size)

    const exp = store.exportJson()
    expect(exp.filename).toMatch(/^trajectory-export-\d{4}-\d{2}-\d{2}\.json$/)
    expect(exp.sizeBytes).toBe(Buffer.byteLength(exp.content, 'utf8'))
    const json = JSON.parse(exp.content) as { nodes: unknown[]; notes: unknown[]; checks: unknown[]; payloads: unknown[] }
    expect(json.nodes).toMatchObject([{ id: node.id, title: 'Lia', checkedBy: 'p1' }])
    expect(json.notes).toMatchObject([{ id: 'n1', text: 'nota' }])
    expect(json.checks).toEqual([{ nodeId: node.id, by: 'p1', at: T0 }])
    expect(json.payloads).toMatchObject([{ nodeId: node.id, text: '{"text":"oi"}', bytes: 13, cut: false, at: T0 }])

    expect(store.remove()).toBe(0)
    expect(existsSync(path)).toBe(false)
    expect(store.sizeBytes()).toBe(0)
    expect(store.nodes({}).nodes).toEqual([])
    expect(store.remove()).toBe(0) // nothing to delete is still fine

    const again = store.putNode({ key: 'reply:m2', kind: 'reply', conversationId: 'st-channel', messageId: 'm2', title: 'Lia', status: 'done', at: T0 + 1 })
    expect(existsSync(path)).toBe(true)
    expect(store.node(again.id)).toBeDefined()
    store.close()

    const emptyPath = fresh()
    const empty = new TrajectoryStore(emptyPath, () => ({}))
    const emptyExport = empty.exportJson()
    expect(existsSync(emptyPath)).toBe(false)
    expect(JSON.parse(emptyExport.content)).toMatchObject({ nodes: [], notes: [], checks: [], payloads: [] })
    empty.close()
  })
})

let owner: Client
let member: Client
let coreData: string

beforeAll(async () => {
  const core = await bootCore({ server: true })
  coreData = core.dataDir
  const db = new Db(join(coreData, 'tucano.db'))
  db.addPerson({ id: 'st-member', name: 'Bia', role: 'member', about: '' })
  db.createConversation({ id: 'st-channel', kind: 'channel', name: 'geral', members: [] })
  db.close()
  owner = core.connect()
  member = core.connect('st-member')
}, 30_000)

const dbPath = (): string => join(coreData, 'trajectory.db')
const settingsOf = async (): Promise<Settings> => (await owner.call<Snapshot>('snapshot')).settings

describe('the Trajectory settings through the core', () => {
  it('starts off with no database, and reading keeps it that way', async () => {
    expect(existsSync(dbPath())).toBe(false)
    expect(await owner.call('trajectoryStats')).toEqual({ sizeBytes: 0 })
    expect(await owner.call<TrajectoryTree>('trajectory', {})).toEqual({ nodes: [], nextBefore: null })
    expect(await owner.call('trajectoryNotes', {})).toEqual({ notes: [], nextBefore: null })
    const exp = await owner.call<{ filename: string; content: string; sizeBytes: number }>('trajectoryExport')
    expect(JSON.parse(exp.content)).toMatchObject({ nodes: [], notes: [], checks: [], payloads: [] })
    expect(existsSync(dbPath())).toBe(false)
  })

  it('refuses the switch, the retention days and the three admin RPCs to a member', async () => {
    await expect(member.call('updateSettings', { patch: { trajectoryEnabled: true } })).rejects.toThrow()
    await expect(member.call('updateSettings', { patch: { trajectoryRetentionDays: 7 } })).rejects.toThrow()
    for (const method of ['trajectoryStats', 'trajectoryDelete', 'trajectoryExport']) await expect(member.call(method, {})).rejects.toThrow()
  })

  it('saves the switch and normalizes the retention days it accepts', async () => {
    await owner.call('updateSettings', { patch: { trajectoryEnabled: true } })
    expect((await settingsOf()).trajectoryEnabled).toBe(true)
    for (const [input, want] of [
      [999, 30],
      [0, 30],
      [-5, 30],
      [1.5, 30],
      ['', 30],
      ['abc', 30],
      [1, 1],
      [365, 365],
      [30, 30]
    ] as [unknown, number][]) {
      await owner.call('updateSettings', { patch: { trajectoryRetentionDays: input } })
      expect((await settingsOf()).trajectoryRetentionDays, String(input)).toBe(want)
    }
  })

  it('prunes when the days change, answers stats, exports and deletes', async () => {
    await owner.call('updateSettings', { patch: { trajectoryRetentionDays: 30 } })
    const now = Date.now()
    const raw = new TrajectoryIndex(dbPath())
    const oldNode = raw.putNode({ key: 'reply:old', kind: 'reply', conversationId: 'st-channel', messageId: 'old', agentId: 'a1', title: 'Lia', status: 'done', at: now - 20 * DAY })
    const freshNode = raw.putNode({ key: 'reply:fresh', kind: 'reply', conversationId: 'st-channel', messageId: 'fresh', agentId: 'a1', title: 'Lia', status: 'done', at: now - DAY })
    raw.putBlob(oldNode.id, '{"text":"antigo"}', 17, false, now - 20 * DAY)
    raw.putBlob(freshNode.id, '{"text":"novo"}', 15, false, now - DAY)
    const me = (await owner.call<Snapshot>('snapshot')).you
    raw.putNote({ id: 'st-note', nodeId: oldNode.id, personId: me, text: 'fica', at: now, editedAt: null })
    raw.close()

    expect(await owner.call('trajectoryStats')).toEqual({ sizeBytes: statSync(dbPath()).size })
    const opened = await owner.call<{ node: { hasBlob: boolean }; blob: string | null }>('trajectoryNode', { nodeId: oldNode.id })
    expect(opened.node.hasBlob).toBe(true)
    expect(opened.blob).toContain('antigo')

    // Changing the days sweeps the open database at once: 20 days old goes at 7, the fresh stays.
    await owner.call('updateSettings', { patch: { trajectoryRetentionDays: 7 } })
    const pruned = await owner.call<{ node: { hasBlob: boolean; blobBytes: number | null; blobCut: boolean }; blob: string | null }>('trajectoryNode', { nodeId: oldNode.id })
    expect(pruned.node).toMatchObject({ hasBlob: false, blobBytes: null, blobCut: false })
    expect(pruned.blob).toBeNull()
    expect((await owner.call<{ blob: string | null }>('trajectoryNode', { nodeId: freshNode.id })).blob).toContain('novo')
    const tree = await owner.call<TrajectoryTree>('trajectory', { conversationId: 'st-channel' })
    expect(tree.nodes.map((n) => n.id)).toEqual(expect.arrayContaining([oldNode.id, freshNode.id]))
    expect((await owner.call<{ notes: unknown[] }>('trajectoryNotes', {})).notes).toHaveLength(1)

    const exp = await owner.call<{ filename: string; content: string; sizeBytes: number }>('trajectoryExport')
    expect(exp.filename).toMatch(/^trajectory-export-\d{4}-\d{2}-\d{2}\.json$/)
    expect(exp.sizeBytes).toBe(Buffer.byteLength(exp.content, 'utf8'))
    const json = JSON.parse(exp.content) as { nodes: { id: string }[]; notes: { id: string }[]; payloads: { nodeId: string; text: string }[] }
    expect(json.nodes.map((n) => n.id)).toEqual(expect.arrayContaining([oldNode.id, freshNode.id]))
    expect(json.notes.map((n) => n.id)).toEqual(['st-note'])
    expect(json.payloads).toMatchObject([{ nodeId: freshNode.id }])

    expect(await owner.call('trajectoryDelete')).toEqual({ sizeBytes: 0 })
    expect(existsSync(dbPath())).toBe(false)
    expect(await owner.call('trajectoryStats')).toEqual({ sizeBytes: 0 })
    expect(await owner.call<TrajectoryTree>('trajectory', {})).toEqual({ nodes: [], nextBefore: null })
    await owner.call('updateSettings', { patch: { trajectoryRetentionDays: 30 } })
    expect(existsSync(dbPath())).toBe(false)
  })
})
