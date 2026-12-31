// The whole of what a step got back (a file read on someone's computer, a command's output, rows from
// a database) is kept apart from the message. A message goes to everyone who reads the conversation;
// the whole output goes to whoever the reply was for and to admins, and to nobody else, by any road.
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import type { Conversation, Message, Person, Step } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

const WHOLE = 'DATABASE_URL=postgres://app@db/main\nNOTE=o cofre fica atrás do quadro\nPORT=8080\nREGION=sa-east-1'
let core: TestCore
let owner: Client
const people: Record<'rui' | 'bia' | 'caio', { id: string; client: Client }> = {} as never
let channel: string

beforeAll(async () => {
  core = await bootCore({ server: true })
  owner = core.connect()
  const join_ = async (role: 'admin' | 'member', name: string): Promise<{ id: string; client: Client }> => {
    const { code } = await owner.call<{ code: string }>('createInvite', { role })
    const r = await core.ask<{ data: { person?: Person; error?: string } }>({ type: 'join', code, name }, 'join-result')
    if (!r.data.person) throw new Error(r.data.error)
    return { id: r.data.person.id, client: core.connect(r.data.person.id) }
  }
  people.rui = await join_('admin', 'Rui')
  people.bia = await join_('member', 'Bia')
  people.caio = await join_('member', 'Caio')
  const snap = await owner.call<{ agents: { id: string }[]; conversations: Conversation[] }>('snapshot')
  channel = snap.conversations.find((c) => c.kind === 'channel')!.id
  // Bia asked an agent to read a file of her computer in the channel everyone reads.
  const db = new Db(join(core.dataDir, 'tucano.db'))
  try {
    const step: Step = { id: 's1', label: 'Leu', detail: '~/app/.env', tool: 'node_read_file', status: 'done', output: '4 linhas de texto', outputMore: true }
    const m: Message = { id: 'm-out', conversationId: channel, author: { kind: 'agent', id: snap.agents[0]!.id }, text: 'A porta é a 8080.', at: Date.now(), run: { status: 'done', by: people.bia.id, steps: [step] } }
    db.saveMessage(m)
    db.saveStepOutput('m-out', 's1', WHOLE)
    db.saveMessage({ ...m, id: 'm-routine', run: { status: 'done', steps: [step] } }) // nobody's own request (a channel routine)
    db.saveStepOutput('m-routine', 's1', WHOLE)
  } finally {
    db.close()
  }
})

const output = (c: Client, messageId = 'm-out', stepId = 's1'): Promise<{ text: string }> => c.call('stepOutput', { messageId, stepId })

describe('the whole output of a step', () => {
  it('goes to whoever the reply was for and to admins', async () => {
    expect((await output(people.bia.client)).text).toBe(WHOLE)
    expect((await output(people.rui.client)).text).toBe(WHOLE)
    expect((await output(owner)).text).toBe(WHOLE)
  })

  it('goes to no other reader of the conversation, though they read the message', async () => {
    await expect(output(people.caio.client)).rejects.toThrow(/Só quem pediu|Only whoever asked/)
    // A reply that was nobody's own request: admins only.
    await expect(output(people.bia.client, 'm-routine')).rejects.toThrow(/Só quem pediu|Only whoever asked/)
    expect((await output(people.rui.client, 'm-routine')).text).toBe(WHOLE)
  })

  it('is on no road a message travels: the opening, a page of history, the steps asked for', async () => {
    for (const c of [people.caio.client, people.bia.client, owner]) {
      const snap = await c.call<{ messages: Message[] }>('snapshot')
      const seen = snap.messages.find((m) => m.id === 'm-out')!
      expect(seen.text).toBe('A porta é a 8080.')
      expect(JSON.stringify(snap)).not.toContain('atrás do quadro')
      const steps = await c.call<Record<string, Step[]>>('runSteps', { ids: ['m-out'] })
      expect(steps['m-out']![0]).toMatchObject({ output: '4 linhas de texto', outputMore: true })
      expect(JSON.stringify(steps)).not.toContain('atrás do quadro')
      expect(JSON.stringify(await c.call('olderMessages', { conversationId: channel, before: Date.now() + 1000 }).catch(() => ({})))).not.toContain('atrás do quadro')
    }
  })

  it('a step with nothing kept, or a message out of reach, says so', async () => {
    await expect(output(owner, 'm-out', 'nope')).rejects.toThrow()
    await expect(output(owner, 'no-such-message')).rejects.toThrow()
  })
})
