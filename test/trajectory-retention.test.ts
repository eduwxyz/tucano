// Payload retention: past the TTL the text of a payload is dropped, never its node, its tree or
// its notes, and a pruned node reads as one that never had a payload.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { TrajectoryIndex } from '../src/core/trajectory-db'
import { TRAJECTORY_PAYLOAD_TTL_MS } from '../src/shared/trajectory'

const DAY = 24 * 60 * 60 * 1000
const fresh = (): string => join(mkdtempSync(join(tmpdir(), 'trajectory-retention-')), 'trajectory.db')

describe('trajectory payload retention', () => {
  it('drops payloads older than the TTL and keeps the nodes, the tree and the notes', () => {
    const path = fresh()
    const t0 = 1_700_000_000_000
    let now = t0
    let index = new TrajectoryIndex(path, () => now)
    const oldNode = index.putNode({ key: 'step:old', kind: 'step', conversationId: 'c1', messageId: 'm1', title: 'velho', at: t0 - 40 * DAY })
    const freshNode = index.putNode({ key: 'step:fresh', kind: 'step', conversationId: 'c1', messageId: 'm1', title: 'novo', at: t0 - 5 * DAY })
    index.putBlob(oldNode.id, 'velho payload', 13, false, t0 - 40 * DAY)
    index.putBlob(freshNode.id, 'novo payload', 12, true, t0 - 5 * DAY)
    index.putNote({ id: 'n-old', nodeId: oldNode.id, personId: 'p1', text: 'fica', at: t0 - 40 * DAY, editedAt: null })
    index.close()

    now = t0
    index = new TrajectoryIndex(path, () => now)
    expect(index.blob(oldNode.id)).toBeNull()
    expect(index.node(oldNode.id)).toMatchObject({ hasBlob: false, blobBytes: null, blobCut: false, noteCount: 1, title: 'velho' })
    expect(index.blob(freshNode.id)).toBe('novo payload')
    expect(index.node(freshNode.id)).toMatchObject({ hasBlob: true, blobBytes: 12, blobCut: true })
    expect(index.nodes({ conversationId: 'c1' }).nodes.map((n) => n.key)).toEqual(['step:old', 'step:fresh'])
    expect(index.notes({ conversationId: 'c1' }).notes.map((n) => n.id)).toEqual(['n-old'])
    index.close()
  })

  it('migrates a database made before payloads had a time, using the node’s own time', () => {
    const path = fresh()
    const t0 = 1_700_000_000_000
    const raw = new DatabaseSync(path)
    raw.exec(`
      CREATE TABLE trajectory_nodes (id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, parent_id TEXT, kind TEXT NOT NULL, conversation_id TEXT NOT NULL, thread_id TEXT, message_id TEXT, agent_id TEXT, attempt INTEGER, title TEXT NOT NULL DEFAULT '', detail TEXT, tool TEXT, status TEXT, at INTEGER NOT NULL, ended_at INTEGER, ms INTEGER, seq INTEGER NOT NULL, checked_by TEXT, checked_at INTEGER);
      CREATE TABLE trajectory_blobs (node_id TEXT PRIMARY KEY, text TEXT NOT NULL, bytes INTEGER NOT NULL, cut INTEGER NOT NULL DEFAULT 0);
    `)
    raw.prepare('INSERT INTO trajectory_nodes (id, key, kind, conversation_id, message_id, title, at, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('old', 'step:old', 'step', 'c1', 'm1', 'velho', t0 - 40 * DAY, 1)
    raw.prepare('INSERT INTO trajectory_nodes (id, key, kind, conversation_id, message_id, title, at, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('fresh', 'step:fresh', 'step', 'c1', 'm1', 'novo', t0 - 5 * DAY, 2)
    raw.prepare('INSERT INTO trajectory_blobs (node_id, text, bytes, cut) VALUES (?, ?, ?, ?)').run('old', 'velho payload', 13, 0)
    raw.prepare('INSERT INTO trajectory_blobs (node_id, text, bytes, cut) VALUES (?, ?, ?, ?)').run('fresh', 'novo payload', 12, 0)
    raw.close()

    const index = new TrajectoryIndex(path, () => t0)
    expect(index.blob('old')).toBeNull()
    expect(index.node('old')).toMatchObject({ hasBlob: false, title: 'velho' })
    expect(index.blob('fresh')).toBe('novo payload')
    expect(index.node('fresh')).toMatchObject({ hasBlob: true, blobBytes: 12 })
    index.close()
  })

  it('sweeps expired payloads in a bounded batch while running, at most once an hour', () => {
    const path = fresh()
    const t0 = 1_700_000_000_000
    let now = t0
    const index = new TrajectoryIndex(path, () => now)
    const oldNode = index.putNode({ key: 'step:old', kind: 'step', conversationId: 'c1', messageId: 'm1', title: 'velho', at: now - TRAJECTORY_PAYLOAD_TTL_MS - 1 })
    index.putBlob(oldNode.id, 'velho', 5, false, now - TRAJECTORY_PAYLOAD_TTL_MS - 1)
    expect(index.blob(oldNode.id)).toBe('velho') // within the hour after opening: not swept yet
    now += 60 * 60 * 1000
    const newNode = index.putNode({ key: 'step:new', kind: 'step', conversationId: 'c1', messageId: 'm1', title: 'novo', at: now })
    index.putBlob(newNode.id, 'novo', 4, false, now)
    expect(index.blob(oldNode.id)).toBeNull()
    expect(index.node(oldNode.id)).toMatchObject({ hasBlob: false })
    expect(index.blob(newNode.id)).toBe('novo')
    index.close()
  })

  it('reports how many payloads one prune dropped', () => {
    const path = fresh()
    const t0 = 1_700_000_000_000
    const index = new TrajectoryIndex(path, () => t0)
    for (let i = 0; i < 3; i++) {
      const n = index.putNode({ key: `step:${i}`, kind: 'step', conversationId: 'c1', messageId: 'm1', title: 'passo', at: t0 - 50 * DAY })
      index.putBlob(n.id, `payload ${i}`, 9, false, t0 - 50 * DAY)
    }
    expect(index.prunePayloads(t0 - TRAJECTORY_PAYLOAD_TTL_MS, 2)).toBe(2)
    expect(index.prunePayloads(t0 - TRAJECTORY_PAYLOAD_TTL_MS)).toBe(1)
    expect(index.nodes({}).nodes).toHaveLength(3)
    index.close()
  })
})
