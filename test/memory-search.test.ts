import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MEMORY_PROMPT_BUDGET, splitForPrompt, type Agent, type Memory, type Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { callTool, fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { Memories, RECALL_MAX, rankMemories, recallMemories } from '../src/core/memory'
import { Runner } from '../src/core/runs'

const mem = (id: string, text: string, confirmedAt: number, scope = 'me'): Memory => ({ id, scope, text, state: 'active', origin: 'me', messageIds: [], createdAt: confirmedAt, confirmedAt })
const filler = (i: number): Memory => mem(`f${i}`, `Nota número ${i} sobre um assunto qualquer do trabalho, ${'longa '.repeat(30)}`, 1_000 + i)

describe('memories past the prompt budget', () => {
  it('keeps the newest in the prompt and the rest for search', () => {
    const small = [mem('a', 'Prefere PR pequeno', 2), mem('b', 'Usa o Linear', 1)]
    expect(splitForPrompt(small)).toEqual({ prompt: [small[0], small[1]], searchable: [] })
    const many = Array.from({ length: 60 }, (_, i) => filler(i))
    const { prompt, searchable } = splitForPrompt(many)
    expect(prompt.reduce((n, m) => n + m.text.length + 1, 0)).toBeLessThanOrEqual(MEMORY_PROMPT_BUDGET)
    expect(prompt[0]!.id).toBe('f59') // newest first
    expect(searchable.length).toBe(60 - prompt.length)
    expect(Math.max(...searchable.map((m) => m.confirmedAt))).toBeLessThan(Math.min(...prompt.map((m) => m.confirmedAt)))
  })

  it('ranks by the words asked, Portuguese forms included', () => {
    const ms = [
      mem('1', 'Eduardo prefere deploy na sexta pela Vercel', 1),
      mem('2', 'A preferência de café é sem açúcar', 2),
      mem('3', 'O cupom da campanha é ZEBRA', 3),
      mem('4', 'PR sempre pequeno, com descrição em bullets', 4)
    ]
    expect(rankMemories(ms, 'deploys vercel').map((m) => m.id)).toEqual(['1'])
    expect(rankMemories(ms, 'preferencias').map((m) => m.id).sort()).toEqual(['1', '2'])
    expect(rankMemories(ms, 'cafe acucar')[0]!.id).toBe('2') // accents don't matter
    expect(rankMemories(ms, 'pr')[0]!.id).toBe('4') // short words match whole: not "prefere"
    expect(rankMemories(ms, 'pr').map((m) => m.id)).toEqual(['4'])
    expect(rankMemories(ms, 'kubernetes')).toEqual([])
  })
})

describe('recallMemories', () => {
  const others = Array.from({ length: 30 }, (_, i) => filler(i))
  const older = [mem('z', 'O cupom da campanha é ZEBRA', 3), mem('v', 'Deploy só na sexta, pela Vercel', 2), mem('n', 'Nota do trabalho com o contador', 1)]
  const ids = (message: string): string[] => recallMemories(older, others, message).map((m) => m.id)

  it('brings what the message is about', () => {
    expect(ids('qual o cupom?')).toEqual(['z'])
    expect(ids('Quando faço os deploys?')).toEqual(['v'])
  })

  it('brings nothing on filler, on a word most memories have, or when nothing matches', () => {
    expect(ids('oi, o que você acha disso?')).toEqual([])
    expect(ids('uma nota do trabalho')).toEqual([])
    expect(ids('kubernetes')).toEqual([])
    expect(ids('')).toEqual([])
  })

  it('takes no memory for being about the message over a word of time or order', () => {
    const dated = [mem('d', 'As notas vão pro contador até o dia 5', 3), mem('h', 'A reunião do time é terça às 10 horas', 2), mem('p', 'A cor principal é laranja', 1)]
    const about = (message: string): string[] => recallMemories(dated, others, message).map((m) => m.id)
    for (const m of ['faz um resumo do dia', 'me avisa em duas horas', 'qual a principal novidade?', 'send me the first one this week']) expect(about(m), m).toEqual([])
    expect(about('que horas é a reunião?')).toEqual(['h'])
  })

  it('asks a long message for more than one word in common', () => {
    const long = 'escreva um texto bonito contando nossa viagem pela Itália, com museus, trens, comida, vinho e praias'
    expect(ids(`${long} e um cupom`)).toEqual([])
    expect(ids(`${long} e o cupom daquela campanha`)).toEqual(['z'])
  })

  it('brings a few at most', () => {
    const many = Array.from({ length: 5 }, (_, i) => mem(`c${i}`, `Cupom número ${i}`, i))
    expect(recallMemories(many, Array.from({ length: 60 }, (_, i) => filler(i)), 'cupom').length).toBe(RECALL_MAX)
  })
})

describe('search_memories', () => {
  const ready = { installed: true, loggedIn: true }
  const settings: Settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' }
  const lia: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false }
  let db: Db
  let gateway: Gateway
  let runner: Runner
  let sessions = false
  const turns: Turn[] = []
  const results: unknown[] = []

  beforeEach(async () => {
    db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-db-')), 'test.db'))
    db.saveAgent(lia)
    db.createConversation({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] })
    gateway = new Gateway()
    await gateway.start()
    turns.length = 0
    results.length = 0
    sessions = false
    const claude: Engine = {
      id: 'claude',
      get sessions() {
        return sessions
      },
      async *run(turn) {
        turns.push(turn)
        if (turn.mcpUrl) results.push(await callTool(turn.mcpUrl, 'search_memories', { query: 'cupom campanha' }))
        yield { type: 'done', text: 'ok', usage: { inputTokens: 10, cacheReadTokens: 0, outputTokens: 1 } }
      }
    }
    const engines = { claude, codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
    const workDir = mkdtempSync(join(tmpdir(), 'ad-work-'))
    const memory = new Memories({ db, engines, settings: async () => settings, emit: () => {}, workDir })
    runner = new Runner({ db, engines, settings: async () => settings, emit: () => {}, workDir, gateway, memory })
  })

  afterEach(async () => {
    await gateway.stop()
  })

  it('is not offered while every memory fits the prompt', async () => {
    db.saveMemory(mem('z', 'O cupom da campanha é ZEBRA', 5))
    await runner.send('d1', 'qual o cupom?')
    await runner.idle()
    expect(turns[0]!.prompt).toContain('ZEBRA')
    expect(turns[0]!.prompt).not.toContain('search_memories')
    expect(JSON.stringify(results[0])).not.toContain('ZEBRA') // no such tool
  })

  it('turns on by itself once memories pass the budget, and finds the old ones', async () => {
    db.saveMemory(mem('z', 'O cupom da campanha é ZEBRA', 1)) // the oldest
    for (let i = 0; i < 60; i++) db.saveMemory(filler(i))
    await runner.send('d1', 'me ajuda com uma coisa?')
    await runner.idle()
    const system = turns[0]!.prompt
    expect(system).not.toContain('ZEBRA')
    expect(system).toContain('procure com search_memories')
    expect(JSON.stringify(results[0])).toContain('ZEBRA')
    const reply = db.messages().find((m) => m.author.kind === 'agent')!
    expect(reply.run?.steps.map((s) => s.label)).toContain('Buscou na memória')
  })

  it('an old memory the message is about comes with it, without a search', async () => {
    db.saveMemory(mem('z', 'O cupom da campanha é ZEBRA', 1))
    for (let i = 0; i < 60; i++) db.saveMemory(filler(i))
    await runner.send('d1', 'qual o cupom?')
    await runner.idle()
    const prompt = turns[0]!.prompt
    expect(prompt.indexOf('ZEBRA')).toBeGreaterThan(prompt.indexOf('qual o cupom?')) // next to the message, not in the live context
    expect(prompt).toContain('Acrescentado pelo Tucano')
  })

  it('a kept session gets it with the new message, without the live context again', async () => {
    sessions = true
    db.saveMemory(mem('z', 'O cupom da campanha é ZEBRA', 1))
    for (let i = 0; i < 60; i++) db.saveMemory(filler(i))
    await runner.send('d1', 'oi')
    await runner.idle()
    await runner.send('d1', 'qual o cupom?')
    await runner.idle()
    expect(turns[0]!.prompt).not.toContain('ZEBRA')
    expect(turns[1]!.session?.resume).toBe(true)
    expect(turns[1]!.blocks).toHaveLength(1)
    expect(turns[1]!.blocks![0]).toMatch(/qual o cupom\?[\s\S]*ZEBRA/)
    await runner.send('d1', 'obrigado')
    await runner.idle()
    expect(turns[2]!.session?.resume).toBe(true) // what was added isn't part of the message it compares
    expect(turns[2]!.prompt).not.toContain('ZEBRA')
  })

  it('what is private to someone else, or forgotten, is not brought', async () => {
    db.saveMemory({ ...mem('p', 'O cupom da campanha é ZEBRA', 1), privateTo: 'someone-else' })
    db.saveMemory({ ...mem('q', 'O cupom antigo é GIRAFA', 1), state: 'forgotten' })
    for (let i = 0; i < 60; i++) db.saveMemory(filler(i))
    await runner.send('d1', 'qual o cupom?')
    await runner.idle()
    expect(turns[0]!.prompt).not.toMatch(/ZEBRA|GIRAFA/)
  })
})
