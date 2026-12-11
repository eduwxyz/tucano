// An agent still studying to be a specialist answers no one: a message in its DM or with its @ gets a note
// saying so, its routines wait, and only the study's own replies run. Once the study ends, it answers again.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Agent, EngineId, Message, Settings, Specialty } from '../src/shared/types'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { Runner } from '../src/core/runs'
import { setLang } from '../src/shared/lang'

const ready = { installed: true, loggedIn: true }
const agent = (id: string, name: string): Agent => ({ id, name, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
const STUDY: Specialty = { area: 'distribuição', topics: [{ title: 'Lançamentos', state: 'studying' }], sources: [], state: 'studying', startedAt: 1 }

let db: Db
let gateway: Gateway
let runner: Runner
const replies = (conv: string): Message[] => db.messages().filter((m) => m.conversationId === conv && m.author.kind === 'agent')
const notes = (conv: string): string[] => db.messages().filter((m) => m.conversationId === conv && m.author.kind === 'system').map((m) => m.text)

beforeEach(async () => {
  setLang('pt')
  db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-db-')), 'test.db'))
  gateway = new Gateway()
  await gateway.start()
  const engines = Object.fromEntries((['claude', 'codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint', 'copilot'] as EngineId[]).map((e) => [e, fakeEngine(e, { delayMs: 1 })])) as Record<EngineId, Engine>
  const settings = { workspaceName: 'Edu', context: '', engines: Object.fromEntries(Object.keys(engines).map((e) => [e, ready])), routerModel: 'haiku', memoryModel: 'haiku', memory: 'auto', chainDepth: 3 } as unknown as Settings
  runner = new Runner({ db, engines, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'ad-work-')), gateway })
  db.saveAgent(agent('bia', 'Bia'))
  db.saveAgent(agent('lia', 'Lia'))
  db.createConversation({ id: 'd1', kind: 'dm', name: 'bia', members: ['bia'] })
  db.createConversation({ id: 'geral', kind: 'channel', name: 'geral', members: ['bia', 'lia'] })
})
afterEach(() => gateway.stop())

describe('an agent still studying', () => {
  it('answers nothing in its DM: the person is told it answers once done', async () => {
    db.setSpecialty('bia', STUDY)
    await runner.send('d1', 'oi, já dá pra começar?')
    await runner.idle()
    expect(replies('d1')).toEqual([])
    expect(notes('d1')).toEqual(['Bia ainda está estudando, e responde quando terminar. Escreva de novo depois, ou pare o estudo pra liberar agora.'])
  })

  it('is not called by its @ in a channel, while the others still answer', async () => {
    db.setSpecialty('bia', STUDY)
    await runner.send('geral', '@bia e @lia, como estamos?')
    await runner.idle()
    expect(replies('geral').map((m) => m.author.kind === 'agent' && m.author.id)).toEqual(['lia'])
    expect(notes('geral').some((t) => t.startsWith('Bia ainda está estudando'))).toBe(true)
  })

  it('still runs the study itself, in its thread', async () => {
    db.setSpecialty('bia', STUDY)
    const reply = await runner.runInThread(db.agent('bia')!, db.conversation('d1')!, 'root', 'Estudando: Lançamentos', 'Estude lançamentos.')
    expect(reply?.author).toEqual({ kind: 'agent', id: 'bia' })
    expect(reply?.threadId).toBe('root')
  })

  it('answers again once the study is over', async () => {
    db.setSpecialty('bia', { ...STUDY, state: 'done', endedAt: 2 })
    await runner.send('d1', 'oi')
    await runner.idle()
    expect(replies('d1')).toHaveLength(1)
  })
})
