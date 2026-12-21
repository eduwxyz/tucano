// The Trajectory through the real core: each person gets only the replies they may read, and the
// notes and checks follow the same rule.
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { TrajectoryIndex } from '../src/core/trajectory-db'
import type { Agent, Message } from '../src/shared/types'
import type { TrajectoryNode, TrajectoryNote, TrajectoryNotesPage, TrajectoryTree } from '../src/shared/trajectory'
import { bootCore, type Client } from './helpers/core'

let owner: Client
let admin: Client
let member: Client
let privateId: string
let publicId: string
let public2Id: string

beforeAll(async () => {
  const core = await bootCore({ server: true })
  const db = new Db(join(core.dataDir, 'tucano.db'))
  db.addPerson({ id: 'tr-admin', name: 'Ana', role: 'admin', about: '' })
  db.addPerson({ id: 'tr-member', name: 'Bia', role: 'member', about: '' })
  db.saveAgent({ id: 'tr-a', name: 'Lia', handle: 'traj-a', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, grants: {} } as unknown as Agent)
  db.createConversation({ id: 'tr-channel', kind: 'channel', name: 'geral', members: ['tr-a'] })
  db.createConversation({ id: 'tr-owner-dm', kind: 'dm', name: 'tr-a', members: ['tr-a'], owner: db.ownerId() })
  const at = Date.now()
  const ownerId = db.ownerId()
  db.saveMessage({ id: 'pub', conversationId: 'tr-channel', author: { kind: 'person', id: 'tr-member' }, text: 'oi', at, run: { status: 'done', steps: [], by: 'tr-member', startedAt: at, endedAt: at } } as unknown as Message)
  db.saveMessage({ id: 'pub2', conversationId: 'tr-channel', author: { kind: 'person', id: ownerId }, text: 'oi', at, run: { status: 'done', steps: [], by: ownerId, startedAt: at, endedAt: at } } as unknown as Message)
  db.close()

  // What the recorder would have written, before anyone asks for it.
  const index = new TrajectoryIndex(join(core.dataDir, 'trajectory.db'))
  publicId = index.putNode({ key: 'reply:pub', kind: 'reply', conversationId: 'tr-channel', messageId: 'pub', agentId: 'tr-a', title: 'Lia', status: 'done', at }).id
  public2Id = index.putNode({ key: 'reply:pub2', kind: 'reply', conversationId: 'tr-channel', messageId: 'pub2', agentId: 'tr-a', title: 'Lia', status: 'done', at }).id
  privateId = index.putNode({ key: 'reply:priv', kind: 'reply', conversationId: 'tr-owner-dm', messageId: 'priv', agentId: 'tr-a', title: 'Lia', status: 'done', at }).id
  index.putNode({ key: 'step:pub', parentId: publicId, kind: 'call', conversationId: 'tr-channel', messageId: 'pub', agentId: 'tr-a', title: 'bash', tool: 'bash', status: 'done', at: at + 1 })
  index.putBlob(publicId, '{"text":"no canal"}', 16, false)
  index.putBlob(public2Id, '{"text":"do owner"}', 15, false)
  index.putBlob(privateId, '{"text":"na DM"}', 13, false)
  index.putNote({ id: 'tr-note-public', nodeId: publicId, personId: db.ownerId(), text: 'rever isso', at, editedAt: null })
  index.putNote({ id: 'tr-note-private', nodeId: privateId, personId: db.ownerId(), text: 'só minha', at, editedAt: null })
  index.close()

  owner = core.connect()
  admin = core.connect('tr-admin')
  member = core.connect('tr-member')
}, 30_000)

describe('the Trajectory through the core', () => {
  it('gives each person only the conversations they may read', async () => {
    const ownerTree = await owner.call<TrajectoryTree>('trajectory', { conversationId: 'tr-owner-dm' })
    expect(ownerTree.nodes.map((n) => n.id)).toContain(privateId)
    await expect(admin.call('trajectory', { conversationId: 'tr-owner-dm' })).rejects.toThrow()

    const adminAll = await admin.call<TrajectoryTree>('trajectory', {})
    expect(adminAll.nodes.map((n) => n.id)).toContain(publicId)
    expect(adminAll.nodes.map((n) => n.id)).not.toContain(privateId)
    expect((await member.call<TrajectoryTree>('trajectory', { conversationId: 'tr-channel' })).nodes.map((n) => n.id)).toContain(publicId)
  })

  it('serves a payload only to whoever may read its node', async () => {
    await expect(admin.call('trajectoryNode', { nodeId: privateId })).rejects.toThrow()
    const opened = await owner.call<{ node: TrajectoryNode; blob: string | null }>('trajectoryNode', { nodeId: privateId })
    expect(opened.node.id).toBe(privateId)
    expect(opened.blob).toContain('na DM')
  })

  it('checks a node for whoever reads it, and lists the checked notes', async () => {
    const checked = await owner.call<{ node: TrajectoryNode }>('trajectoryCheck', { nodeId: publicId, checked: true })
    const you = (await owner.call<{ you: string }>('snapshot')).you
    expect(checked.node.checkedBy).toBe(you)
    const notes = await owner.call<TrajectoryNotesPage>('trajectoryNotes', { checkedOnly: true, conversationId: 'tr-channel' })
    expect(notes.notes.map((n) => n.id)).toEqual(['tr-note-public'])
    await owner.call('trajectoryCheck', { nodeId: publicId, checked: false })
    expect((await owner.call<TrajectoryNotesPage>('trajectoryNotes', { checkedOnly: true })).notes).toEqual([])
  })

  it('adds, changes and deletes a note, and only its author can change it', async () => {
    const added = await owner.call<{ note: TrajectoryNote }>('trajectoryNoteAdd', { nodeId: publicId, text: 'vale conferir' })
    expect(added.note).toMatchObject({ nodeId: publicId, text: 'vale conferir' })
    await expect(admin.call('trajectoryNoteEdit', { noteId: added.note.id, text: 'outra' })).rejects.toThrow()
    const edited = await owner.call<{ note: TrajectoryNote }>('trajectoryNoteEdit', { noteId: added.note.id, text: 'vale conferir mesmo' })
    expect(edited.note.text).toBe('vale conferir mesmo')
    expect(edited.note.editedAt).toBeGreaterThan(0)
    await expect(owner.call('trajectoryNoteAdd', { nodeId: publicId, text: '   ' })).rejects.toThrow()
    await expect(admin.call('trajectoryNoteDelete', { noteId: added.note.id })).rejects.toThrow()
    expect(await owner.call('trajectoryNoteDelete', { noteId: added.note.id })).toEqual({ ok: true })
    const list = await owner.call<TrajectoryNotesPage>('trajectoryNotes', { conversationId: 'tr-channel' })
    expect(list.notes.map((n) => n.id)).not.toContain(added.note.id)
  })

  it('leaves the other person’s notes out of the list', async () => {
    const adminNotes = await admin.call<TrajectoryNotesPage>('trajectoryNotes', {})
    expect(adminNotes.notes.map((n) => n.id)).toEqual(['tr-note-public'])
    expect(adminNotes.notes[0]).toMatchObject({ conversationId: 'tr-channel', agentId: 'tr-a', messageId: 'pub' })
  })

  it('gives a payload only to whoever asked for the reply or an admin, and the tree to everyone', async () => {
    const asked = await member.call<{ node: TrajectoryNode; blob: string | null }>('trajectoryNode', { nodeId: publicId })
    expect(asked.blob).toContain('no canal')
    expect(asked.node.hasBlob).toBe(true)
    const other = await member.call<{ node: TrajectoryNode; blob: string | null }>('trajectoryNode', { nodeId: public2Id })
    expect(other.node.id).toBe(public2Id)
    expect(other.blob).toBeNull()
    // What the person may not open arrives with no payload to open, like one that kept none.
    expect(other).toMatchObject({ node: { hasBlob: false, blobBytes: null, blobCut: false } })
    const asAdmin = await admin.call<{ node: TrajectoryNode; blob: string | null }>('trajectoryNode', { nodeId: public2Id })
    expect(asAdmin.blob).toContain('do owner')
    expect(asAdmin.node.hasBlob).toBe(true)

    const tree = await member.call<TrajectoryTree>('trajectory', { conversationId: 'tr-channel' })
    expect(tree.nodes.map((n) => n.id)).toEqual(expect.arrayContaining([publicId, public2Id]))
    expect(tree.nodes.find((n) => n.id === publicId)).toMatchObject({ hasBlob: true })
    expect(tree.nodes.find((n) => n.id === public2Id)).toMatchObject({ hasBlob: false, blobBytes: null, blobCut: false })
    const checked = await member.call<{ node: TrajectoryNode }>('trajectoryCheck', { nodeId: public2Id, checked: true })
    expect(checked.node).toMatchObject({ id: public2Id, checkedBy: 'tr-member', hasBlob: false, blobBytes: null, blobCut: false })
    await member.call('trajectoryCheck', { nodeId: public2Id, checked: false })
    const added = await member.call<{ note: TrajectoryNote }>('trajectoryNoteAdd', { nodeId: public2Id, text: 'olhei o passo' })
    expect(added.note.nodeId).toBe(public2Id)
    await member.call('trajectoryNoteDelete', { noteId: added.note.id })
  })
})
