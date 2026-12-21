// The Trajectory's own index: stable keys, payloads and notes, with no core in the way.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TrajectoryIndex } from '../src/core/trajectory-db'
import { trajectoryKey } from '../src/shared/trajectory'

describe('trajectory.db', () => {
  let index: TrajectoryIndex

  beforeEach(() => {
    index = new TrajectoryIndex(join(mkdtempSync(join(tmpdir(), 'trajectory-db-')), 'trajectory.db'))
  })

  afterEach(() => index.close())

  const node = (key: string, over: Record<string, unknown> = {}): ReturnType<TrajectoryIndex['putNode']> =>
    index.putNode({
      key,
      kind: 'step',
      conversationId: 'c1',
      messageId: 'm1',
      title: 'Rodou',
      at: 1_000,
      ...over
    } as never)

  it('writes a node by its key, keeping its id, place and checks when the same key comes again', () => {
    const first = node('step:s1')
    const again = node('step:s1', { title: 'Rodou de novo', status: 'done' })
    expect(again.id).toBe(first.id)
    expect(again.seq).toBe(first.seq)
    expect(again.title).toBe('Rodou de novo')

    index.setChecked(first.id, 'p1', 2_000)
    expect(index.node(first.id)).toMatchObject({ checkedBy: 'p1', checkedAt: 2_000 })
    expect(index.nodes({ messageId: 'm1' }).nodes).toHaveLength(1)
  })

  it('reads a tree by conversation, thread and message, paying attention to the page', () => {
    const reply = node(trajectoryKey.reply('m1'), { kind: 'reply', parentId: null, threadId: 't1' })
    node(trajectoryKey.attempt('m1', 1_000), { kind: 'attempt', parentId: reply.id, threadId: 't1' })
    node(trajectoryKey.step('s1'), { parentId: reply.id, conversationId: 'c2' })
    expect(index.nodes({ conversationId: 'c1' }).nodes).toHaveLength(2)
    expect(index.nodes({ threadId: 't1' }).nodes).toHaveLength(2)
    expect(index.nodes({ messageId: 'm1', limit: 1 }).nodes).toHaveLength(1)
    expect(index.nodes({ messageId: 'm1', limit: 1 }).nextBefore).toBe(3)
  })

  it('keeps payloads whole and says when they were cut', () => {
    const n = node('call:c1')
    index.putBlob(n.id, 'x'.repeat(10), 10, false)
    expect(index.node(n.id)).toMatchObject({ hasBlob: true, blobBytes: 10, blobCut: false })
    index.putBlob(n.id, 'y', 50_000, true)
    expect(index.node(n.id)).toMatchObject({ hasBlob: true, blobBytes: 50_000, blobCut: true })
    expect(index.blob(n.id)).toBe('y')
  })

  it('writes, changes and lists notes, and filters the checked ones', () => {
    const n = node('step:s1')
    const note = index.putNote({ id: 'n1', nodeId: n.id, personId: 'p1', text: 'olha isso', at: 1_000, editedAt: null })
    expect(index.node(n.id)!.noteCount).toBe(1)
    expect(index.editNote('n1', 'olha isso mesmo', 2_000)).toMatchObject({ text: 'olha isso mesmo', editedAt: 2_000 })
    expect(index.notes({}).notes[0]).toMatchObject({ id: 'n1', nodeKey: n.key, nodeTitle: 'Rodou', conversationId: 'c1', messageId: 'm1' })
    expect(index.notes({ checkedOnly: true }).notes).toHaveLength(0)
    index.setChecked(n.id, 'p1', 3_000)
    expect(index.notes({ checkedOnly: true }).notes.map((x) => x.id)).toEqual(['n1'])
    expect(index.notes({ personId: 'p2' }).notes).toHaveLength(0)
    index.dropNote('n1')
    expect(index.note(note.id)).toBeUndefined()
    expect(index.nodes({ messageId: 'm1' }).nodes[0]!.noteCount).toBe(0)
  })
})
