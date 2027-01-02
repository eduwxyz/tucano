import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Agent, RosterSnapshot, Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { People } from '../src/core/people'
import { bootCore } from './helpers/core'

const ALLOWED_AGENT_KEYS = new Set([
  'id',
  'name',
  'handle',
  'role',
  'color',
  'customColor',
  'avatarFinish',
  'kind',
  'sectorName',
  'entry',
  'archived',
  'dmConversationId',
  'lastActivityAt'
])

const FORBIDDEN_AGENT_KEYS = [
  'instructions',
  'grants',
  'connectors',
  'picture',
  'memories',
  'messages',
  'settings',
  'avatar',
  'autoApprove',
  'askFirst',
  'owner',
  'specialty',
  'awaits',
  'fallbackModelId',
  'accountId'
]

function makeAgent(overrides: Partial<Agent> & Pick<Agent, 'id' | 'name' | 'handle'>): Agent {
  return {
    role: 'Assistente',
    color: 'sky',
    instructions: 'TOP_SECRET_INSTRUCTIONS_DO_NOT_LEAK',
    picture: 'data:image/png;base64,' + 'A'.repeat(1024),
    modelId: 'claude-sonnet-4-5',
    effort: 'medium',
    limit: 1_000_000,
    used: 123,
    grants: { secret_connector: 'read_write' },
    autoApprove: ['secret_connector:dangerous_tool'],
    memory: 'auto',
    computer: false,
    archived: false,
    ...overrides
  }
}

const DEFAULT_SETTINGS: Settings = {
  theme: 'light',
  language: 'pt',
  defaultModel: 'claude-sonnet-4-5',
  defaultLimit: 1_000_000,
  workspaceName: 'Tucano Test',
  onboarding: { done: true }
} as Settings

describe('People.rosterFor', () => {
  let root: string
  let db: Db
  let people: People

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tucano-roster-'))
    db = new Db(join(root, 'tucano.db'))
    people = new People(db)
  })

  afterEach(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })

  it('returns only allowlisted lightweight fields with no secrets or heavy payloads', () => {
    db.saveAgent(
      makeAgent({
        id: 'a-1',
        name: 'Bia',
        handle: 'bia',
        role: 'Analista',
        color: 'violet',
        customColor: '#7c3aed',
        avatar: {
          version: 1,
          id: 'tucano-face',
          name: 'Face',
          body: { path: 'M35 12H65Q88 12 88 35V65Q88 88 65 88H35Q12 88 12 65V35Q12 12 35 12Z' },
          eyes: { x: 50, y: 47, spacing: 25, scale: 1.2 }
        },
        avatarFinish: 'felt',
        sectorName: 'Operações',
        entry: true
      })
    )
    const owner = db.owner()
    db.createConversation({
      id: 'dm-owner-a1',
      kind: 'dm',
      name: 'a-1',
      members: ['a-1'],
      owner: owner.id,
      createdAt: 1000
    })
    db.saveMessage({
      id: 'm-1',
      conversationId: 'dm-owner-a1',
      author: { kind: 'person', id: owner.id },
      text: 'SECRET_MESSAGE_BODY_NEVER_IN_ROSTER',
      at: 2000
    })

    const roster = db.reading(() => people.rosterFor(owner))
    expect(roster.version).toBe(1)
    expect(typeof roster.generatedAt).toBe('number')
    expect(roster.defaultAgentId).toBe('a-1')
    expect(roster.agents).toHaveLength(1)

    const raw = JSON.stringify(roster)
    expect(raw).not.toContain('TOP_SECRET_INSTRUCTIONS_DO_NOT_LEAK')
    expect(raw).not.toContain('SECRET_MESSAGE_BODY_NEVER_IN_ROSTER')
    expect(raw).not.toContain('secret_connector')
    expect(raw).not.toContain('data:image/png;base64')

    const entry = roster.agents[0]!
    for (const k of Object.keys(entry)) {
      expect(ALLOWED_AGENT_KEYS.has(k), `unexpected key ${k}`).toBe(true)
    }
    for (const k of FORBIDDEN_AGENT_KEYS) {
      expect(k in entry, `forbidden key ${k} leaked`).toBe(false)
    }
    expect(entry).toEqual({
      id: 'a-1',
      name: 'Bia',
      handle: 'bia',
      role: 'Analista',
      color: 'violet',
      customColor: '#7c3aed',
      avatarFinish: 'felt',
      sectorName: 'Operações',
      entry: true,
      archived: false,
      dmConversationId: 'dm-owner-a1',
      lastActivityAt: 2000
    })
  })

  it('matches snapshotFor agent visibility and never leaks cross-user agents or DMs', () => {
    const owner = db.owner()
    db.saveAgent(makeAgent({ id: 'pub-1', name: 'Carlos', handle: 'carlos' }))
    db.saveAgent(makeAgent({ id: 'priv-1', name: 'Segredo', handle: 'segredo' }))
    db.saveAgent(makeAgent({ id: 'arch-1', name: 'Antigo', handle: 'antigo', archived: true }))
    db.saveAgent(makeAgent({ id: 'del-1', name: 'Apagado', handle: 'apagado', archived: true, deleted: true }))

    db.addPerson({
      id: 'member-1',
      name: 'Ana',
      role: 'member',
      about: '',
      access: { mode: 'picked', sectors: [], agents: ['pub-1'], channels: [] }
    })
    const member = db.person('member-1')!

    // Owner DM with pub-1 (must NOT leak to member-1!)
    db.createConversation({
      id: 'dm-owner-pub1',
      kind: 'dm',
      name: 'pub-1',
      members: ['pub-1'],
      owner: owner.id,
      createdAt: 1000
    })
    db.saveMessage({
      id: 'm-owner-1',
      conversationId: 'dm-owner-pub1',
      author: { kind: 'person', id: owner.id },
      text: 'Owner private note',
      at: 9000
    })

    // Member DM with pub-1
    db.createConversation({
      id: 'dm-member-pub1',
      kind: 'dm',
      name: 'pub-1',
      members: ['pub-1'],
      owner: member.id,
      createdAt: 1000
    })
    db.saveMessage({
      id: 'm-member-1',
      conversationId: 'dm-member-pub1',
      author: { kind: 'person', id: member.id },
      text: 'Member note',
      at: 3000
    })

    const ownerSnap = db.reading(() =>
      people.snapshotFor(owner, {
        settings: DEFAULT_SETTINGS,
        agents: db.agents(),
        messages: [],
        connectors: [],
        approvals: [],
        memories: [],
        artifacts: [],
        computers: [],
        browsers: [],
        routines: [],
        skills: [],
        platform: 'linux',
        packaged: false,
        isolatedComputers: false
      })
    )
    const memberSnap = db.reading(() =>
      people.snapshotFor(member, {
        settings: DEFAULT_SETTINGS,
        agents: db.agents(),
        messages: [],
        connectors: [],
        approvals: [],
        memories: [],
        artifacts: [],
        computers: [],
        browsers: [],
        routines: [],
        skills: [],
        platform: 'linux',
        packaged: false,
        isolatedComputers: false
      })
    )

    const ownerRoster = db.reading(() => people.rosterFor(owner))
    const memberRoster = db.reading(() => people.rosterFor(member))

    expect(ownerRoster.agents.map((a) => a.id).sort()).toEqual(
      ownerSnap.agents.filter((a) => !a.deleted && !a.archived).map((a) => a.id).sort()
    )
    expect(memberRoster.agents.map((a) => a.id).sort()).toEqual(
      memberSnap.agents.filter((a) => !a.deleted && !a.archived).map((a) => a.id).sort()
    )

    expect(memberRoster.agents.map((a) => a.id)).toEqual(['pub-1'])
    expect(memberRoster.agents[0]?.dmConversationId).toBe('dm-member-pub1')
    expect(memberRoster.agents[0]?.lastActivityAt).toBe(3000)

    expect(ownerRoster.agents.find((a) => a.id === 'pub-1')?.dmConversationId).toBe('dm-owner-pub1')
    expect(ownerRoster.agents.find((a) => a.id === 'pub-1')?.lastActivityAt).toBe(9000)
  })

  it('filters archived agents by default, includes them when requested, and always omits deleted tombstones', () => {
    const owner = db.owner()
    db.saveAgent(makeAgent({ id: 'live-1', name: 'Live', handle: 'live' }))
    db.saveAgent(makeAgent({ id: 'arch-1', name: 'Archived', handle: 'archived', archived: true }))
    db.saveAgent(makeAgent({ id: 'del-1', name: 'Deleted', handle: 'deleted', archived: true }))
    db.retireAgent('del-1')

    const def = db.reading(() => people.rosterFor(owner))
    expect(def.agents.map((a) => a.id)).toEqual(['live-1'])
    expect(def.defaultAgentId).toBe('live-1')

    const withArch = db.reading(() => people.rosterFor(owner, { includeArchived: true }))
    expect(withArch.agents.map((a) => a.id)).toEqual(['live-1', 'arch-1'])
    expect(withArch.defaultAgentId).toBe('live-1')
  })

  it('orders deterministically: active -> lastActivityAt desc -> entry -> tuca -> folded name -> id', () => {
    const owner = db.owner()
    db.saveAgent(makeAgent({ id: 'z-arch', name: 'Aaa Archived', handle: 'aaa', archived: true }))
    db.saveAgent(makeAgent({ id: 'name-b', name: 'Beta', handle: 'beta' }))
    db.saveAgent(makeAgent({ id: 'name-a-2', name: 'Ágata', handle: 'agata2' }))
    db.saveAgent(makeAgent({ id: 'name-a-1', name: 'Agata', handle: 'agata1' }))
    db.saveAgent(makeAgent({ id: 'tuca-1', name: 'Tuca', handle: 'tuca', kind: 'tuca' }))
    db.saveAgent(makeAgent({ id: 'entry-1', name: 'Zed Entry', handle: 'zed', entry: true }))
    db.saveAgent(makeAgent({ id: 'recent-1', name: 'Recent', handle: 'recent' }))
    db.saveAgent(makeAgent({ id: 'recent-2', name: 'Older Recent', handle: 'older' }))

    for (const [id, at] of [
      ['recent-1', 5000],
      ['recent-2', 4000]
    ] as const) {
      db.createConversation({
        id: `dm-${id}`,
        kind: 'dm',
        name: id,
        members: [id],
        owner: owner.id,
        createdAt: 1000
      })
      db.saveMessage({
        id: `msg-${id}`,
        conversationId: `dm-${id}`,
        author: { kind: 'person', id: owner.id },
        text: 'ping',
        at
      })
    }

    // Multiple DMs for tuca-1: newest lastAt must win.
    db.createConversation({ id: 'dm-tuca-old', kind: 'dm', name: 'tuca-1', members: ['tuca-1'], owner: owner.id, createdAt: 100 })
    db.createConversation({ id: 'dm-tuca-new', kind: 'dm', name: 'tuca-1', members: ['tuca-1'], owner: owner.id, createdAt: 200 })
    db.saveMessage({ id: 'm-to', conversationId: 'dm-tuca-old', author: { kind: 'person', id: owner.id }, text: 'old', at: 1000 })
    db.saveMessage({ id: 'm-tn', conversationId: 'dm-tuca-new', author: { kind: 'person', id: owner.id }, text: 'new', at: 6000 })

    const roster = db.reading(() => people.rosterFor(owner, { includeArchived: true }))
    expect(roster.agents.map((a) => a.id)).toEqual([
      'tuca-1',
      'recent-1',
      'recent-2',
      'entry-1',
      'name-a-1',
      'name-a-2',
      'name-b',
      'z-arch'
    ])
    expect(roster.agents[0]?.dmConversationId).toBe('dm-tuca-new')
    expect(roster.agents[0]?.lastActivityAt).toBe(6000)
    expect(roster.defaultAgentId).toBe('tuca-1')
  })

  it('returns undefined defaultAgentId when only archived agents exist', () => {
    const owner = db.owner()
    db.saveAgent(makeAgent({ id: 'arch-only', name: 'Old', handle: 'old', archived: true }))
    const roster = db.reading(() => people.rosterFor(owner, { includeArchived: true }))
    expect(roster.agents).toHaveLength(1)
    expect(roster.defaultAgentId).toBeUndefined()
  })
})

describe('roster RPC end-to-end', () => {
  it('serves roster over the core port, validates params and blocks unknown people', async () => {
    const core = await bootCore({ server: true })
    const owner = core.connect()
    const roster = await owner.call<RosterSnapshot>('roster')
    expect(roster.version).toBe(1)
    expect(Array.isArray(roster.agents)).toBe(true)

    const withArch = await owner.call<RosterSnapshot>('roster', { includeArchived: true })
    expect(withArch.version).toBe(1)

    await expect(owner.call('roster', { includeArchived: 'yes' })).rejects.toThrow(/Pedido inválido/)

    const ghost = core.connect('removed-person-id')
    const ghostOutcome = await Promise.race([
      ghost.call('roster').then(() => 'answered' as const, () => 'rejected' as const),
      new Promise<'closed_no_reply'>((resolve) => setTimeout(() => resolve('closed_no_reply'), 200))
    ])
    expect(ghostOutcome).not.toBe('answered')
  }, 30_000)
})
