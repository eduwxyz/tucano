import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saidAt, type Agent, type EngineId, type Message, type Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, EngineEvent, Turn } from '../src/core/engines/types'
import { Runner } from '../src/core/runs'
import { applyOp, Wiki } from '../src/core/wiki'
import { ASKED_QUIET_MS, curatorSystem, FULL, parseCuration, QUIET_MS, WikiCurator } from '../src/core/wiki-curator'
import { keptAt, longAt } from './helpers/cuts'

const fresh = (): Wiki => {
  const root = mkdtempSync(join(tmpdir(), 'tucano-wiki-'))
  const w = new Wiki({ dir: join(root, 'wiki'), indexPath: join(root, 'wiki.db') })
  w.init(false)
  return w
}
const by = { by: 'me', byName: 'Ana' }

describe('a change on a page', () => {
  it('adds under a section, makes the section when missing, swaps an exact passage', () => {
    const body = '# Marcos\n\nCliente.\n\n## Histórico\n- 28/10: pediu orçamento.\n\n## Contato\n- (41) 9999'
    expect(applyOp(body, { op: 'append', page: 'M', section: 'Histórico', text: '- 03/11: recebeu.' })).toContain('- 28/10: pediu orçamento.\n- 03/11: recebeu.\n\n## Contato')
    expect(applyOp(body, { op: 'append', page: 'M', section: 'Decisões', text: '- Piso vinílico.' })).toMatch(/## Decisões\n- Piso vinílico\.\n$/)
    expect(applyOp(body, { op: 'replace', page: 'M', old: '(41) 9999', new: '(41) 8888' })).toContain('(41) 8888')
    expect(() => applyOp(body, { op: 'replace', page: 'M', old: 'não existe', new: 'x' })).toThrow()
  })
})

describe('change packages', () => {
  it('applies, refuses on a conflict, and undoes', () => {
    const w = fresh()
    w.save({ title: 'Marcos Lima', body: 'Cliente.\n\n## Histórico\n- 28/10: pediu orçamento.', ...by })
    const c = w.addChange({ ops: [{ op: 'append', page: 'Marcos Lima', section: 'Histórico', text: '- 03/11: recebeu o orçamento.' }, { op: 'create', page: 'Reforma', kind: 'Projeto', text: 'Do [[Marcos Lima]].' }], by: 'auto' })
    expect(c.state).toBe('pending')
    expect(w.applyChange(c.id, 'Curador').state).toBe('applied')
    expect(w.page('Marcos Lima')!.body).toContain('03/11: recebeu')
    expect(w.page('Reforma')!.kind).toBe('Projeto')
    w.undoChange(c.id, 'Ana')
    expect(w.page('Reforma')).toBeUndefined()
    expect(w.page('Marcos Lima')!.body).not.toContain('03/11')
    expect(w.change(c.id)!.state).toBe('undone')

    // a page changed after the package was made: nothing is written
    const c2 = w.addChange({ ops: [{ op: 'append', page: 'Marcos Lima', text: 'x' }], by: 'auto' })
    const p = w.page('Marcos Lima')!
    w.save({ title: 'Marcos Lima', body: p.body + '\nEditada por mim.', expectedHash: p.hash, ...by })
    expect(w.applyChange(c2.id, 'Ana').state).toBe('conflict')
    expect(w.page('Marcos Lima')!.body).not.toMatch(/\nx\n/)
    w.refuseChange(c2.id)
    expect(w.change(c2.id)!.state).toBe('refused')
  })

  it('keeps a source as it came, in the fontes folder', () => {
    const w = fresh()
    const s = w.addSource({ title: 'E-mail do Marcos', text: 'Quero começar em janeiro.', kind: 'message', by: 'auto' })
    expect(s.file).toMatch(/^fontes\/\d{4}-\d\d-\d\d \d{4} E-mail do Marcos$/)
    expect(w.source(s.id)!.text).toContain('Quero começar em janeiro.')
    expect(w.sources()[0]!.title).toBe('E-mail do Marcos')
  })
})

describe('the curator', () => {
  const agents = [{ id: 'lia', name: 'Lia' } as Agent]
  const off = new Set<string>()
  const setup = (reply: (prompt: string) => string, settings: Partial<Settings> = {}) => {
    const w = fresh()
    const messages: Message[] = []
    const emitted: Message[] = []
    const calls: string[] = []
    const curator = new WikiCurator({
      wiki: w,
      db: {
        conversation: (id) => ({ id, kind: 'dm', name: 'lia', ...(off.has(id) ? { wikiCapture: false } : {}) }),
        messagesAfter: (_c, at) => messages.filter((m) => m.at > at),
        messagesSaidAfter: (_c, at) => messages.filter((m) => saidAt(m) > at),
        message: (id) => messages.find((m) => m.id === id),
        saveMessage: (m) => messages.splice(messages.findIndex((x) => x.id === m.id), 1, m),
        agents: () => agents
      },
      settings: () => ({ workspaceName: 'Ana', ...settings }) as Settings,
      llm: async (_s, prompt) => (calls.push(prompt), reply(prompt)),
      emitMessage: (m) => emitted.push(m)
    })
    const say = (id: string, who: 'me' | 'lia', text: string, at: number): void => {
      messages.push({ id, conversationId: 'c', author: who === 'me' ? { kind: 'person', id: 'me' } : { kind: 'agent', id: 'lia' }, text, at, ...(who === 'lia' ? { run: { status: 'done', steps: [] } } : {}) } as Message)
    }
    return { w, curator, say, calls, emitted, messages }
  }
  const decision = JSON.stringify({
    guardar: true,
    motivo: 'Uma decisão sobre a reforma.',
    titulo_fonte: 'Orçamento aceito',
    mudancas: [
      { op: 'create', pagina: 'Reforma do apto 302', tipo: 'Projeto', texto: 'Reforma do [[Marcos Lima]].\n\n## Decisões\n- Fechou em R$ 12.960.' },
      { op: 'append', pagina: 'Marcos Lima', secao: 'Histórico', texto: '- 03/11: aceitou o orçamento.' }
    ]
  })

  it('keeps a decision: the new page goes in, the edit waits for you, the reply says so', async () => {
    const { w, curator, say, emitted } = setup(() => '```json\n' + decision + '\n```')
    w.save({ title: 'Marcos Lima', kind: 'Pessoa', body: 'Cliente.\n\n## Histórico\n- 28/10: pediu orçamento.', ...by })
    say('m1', 'me', 'O Marcos aceitou o orçamento de R$ 12.960 da reforma, fechado em 3 vezes. Começa em janeiro.', 1)
    say('m2', 'lia', 'Ótimo! Anotei: reforma do apto 302 fechada em R$ 12.960, em 3 vezes, começo em janeiro.', 2)
    await curator.read('c')
    expect(w.page('Reforma do apto 302')!.body).toContain('Fechou em R$ 12.960.')
    expect(w.page('Reforma do apto 302')!.body).toMatch(/Fontes: \[\[fontes\/.+\|Orçamento aceito\]\]/)
    expect(w.page('Marcos Lima')!.body).not.toContain('aceitou') // waits
    const [pending] = w.changes('pending')
    expect(pending!.ops[0]!.text).toMatch(/aceitou o orçamento\. \(\[\[fontes\/.+\|fonte\]\]\)$/)
    expect(emitted.at(-1)!.run!.wikiChanges).toHaveLength(2)
    expect(w.mark('c')).toBe(2)
  })

  it('with edits on auto, the edit goes in too', async () => {
    const { w, curator, say } = setup(() => decision, { wikiEdits: 'auto' })
    w.save({ title: 'Marcos Lima', body: 'Cliente.\n\n## Histórico\n- 28/10.', ...by })
    say('m1', 'me', 'O Marcos aceitou o orçamento de R$ 12.960 da reforma, fechado em 3 vezes, e quer começar em janeiro.', 1)
    say('m2', 'lia', 'Ótimo, fica registrado: R$ 12.960 em 3 vezes, começo em janeiro.', 2)
    await curator.read('c')
    expect(w.page('Marcos Lima')!.body).toContain('aceitou o orçamento')
    expect(w.changes('pending')).toHaveLength(0)
  })

  it('reads nothing twice, skips small talk without asking the model, and keeps nothing when it says so', async () => {
    const { w, curator, say, calls } = setup(() => JSON.stringify({ guardar: false, mudancas: [] }))
    say('m1', 'me', 'oi', 1)
    say('m2', 'lia', 'Oi, Ana!', 2)
    await curator.read('c')
    expect(calls).toHaveLength(0)
    say('m3', 'me', 'Que horas são em Tóquio agora? Estou curiosa pra saber a diferença de fuso de lá pra cá.', 3)
    say('m4', 'lia', 'Em Tóquio são 22h agora: 12 horas a mais que Curitiba, já que lá não tem horário de verão.', 4)
    await curator.read('c')
    await curator.read('c')
    expect(calls).toHaveLength(1)
    expect(w.sources()).toHaveLength(0)
  })

  it('keeps a message on purpose, with the question it answered', async () => {
    const { w, curator, say, calls } = setup(() => JSON.stringify({ guardar: false, titulo_fonte: 'Roteiro', mudancas: [{ op: 'create', pagina: 'Viagem a Morretes', tipo: 'Projeto', texto: 'Trem às 8h15.' }] }))
    say('m1', 'me', 'Planeja o feriado', 1)
    say('m2', 'lia', 'Morretes de trem, saindo às 8h15.', 2)
    expect(await curator.keepMessage('m2')).toHaveLength(1)
    expect(calls[0]).toContain('pediu pra guardar')
    expect(calls[0]).toContain('Planeja o feriado')
    expect(w.page('Viagem a Morretes')).toBeDefined()
  })

  it("doesn't read again what was kept on purpose", async () => {
    const { curator, say, calls } = setup(() => JSON.stringify({ guardar: true, titulo_fonte: 'Fechamento', mudancas: [{ op: 'create', pagina: 'Reforma', tipo: 'Projeto', texto: 'Fechada.' }] }))
    say('m1', 'me', 'O Marcos fechou a reforma! Começa dia 12 de janeiro, em 3 vezes de R$ 4.320.', 1)
    say('m2', 'lia', 'Que ótimo! Reforma fechada: começa em 12/01, 3 parcelas de R$ 4.320.', 2)
    await curator.keepMessage('m2')
    await curator.read('c') // the conversation settles: those two are already kept
    expect(calls).toHaveLength(1)
    say('m3', 'me', 'Na verdade começa dia 15 de janeiro, o Marcos pediu pra adiar uns dias por causa da mudança.', 3)
    say('m4', 'lia', 'Anotado: o início da reforma passa pra 15/01, a pedido do Marcos. As parcelas continuam as mesmas, 3 de R$ 4.320.', 4)
    await curator.read('c')
    expect(calls).toHaveLength(2)
    expect(calls[1]).toContain('15 de janeiro')
    expect(calls[1]).not.toContain('Começa dia 12')
  })

  it("drops a change the model itself says won't matter in three months", () => {
    const out = parseCuration(JSON.stringify({ guardar: true, mudancas: [
      { op: 'append', pagina: 'Reforma do apto 302', secao: 'Situação', texto: 'Contrato assinado em 05/11.', lasting: true },
      { op: 'append', pagina: 'Marcos Lima', secao: 'Histórico', texto: '- 03/11: a Lia mandou o e-mail de confirmação.', lasting: false },
      { op: 'append', pagina: 'Marcos Lima', secao: 'Contato', texto: '- Prefere WhatsApp.' }
    ] }))!
    expect(out.ops.map((o) => o.text)).toEqual(['Contrato assinado em 05/11.', '- Prefere WhatsApp.'])
  })

  it('shows the model the pages the stretch names, even after a long reply', async () => {
    const { w, curator, say, calls } = setup(() => JSON.stringify({ guardar: false, mudancas: [] }))
    w.save({ title: 'Rogério', kind: 'Pessoa', body: 'Engenheiro da construtora. Telefone (41) 3333-2222.', ...by })
    say('m1', 'me', 'Rascunha um e-mail pedindo a visita técnica.', 1)
    say('m2', 'lia', `Rascunho: ${'Bom dia, preciso marcar a visita técnica no apartamento. '.repeat(20)}`, 2)
    say('m3', 'me', 'Anota aí: o Rogério mudou de telefone, agora é (41) 98888-7777.', 3)
    say('m4', 'lia', 'Anotado.', 4)
    await curator.read('c')
    expect(calls[0]).toContain('### [[Rogério]]')
  })

  it('a swap aimed at the wrong page goes to the one that has the passage, or becomes an addition', async () => {
    const reply = JSON.stringify({ guardar: true, titulo_fonte: 'Telefone novo', mudancas: [
      { op: 'replace', pagina: 'Rogério', old: '(41) 3333-2222', new: '(41) 98888-7777' },
      { op: 'replace', pagina: 'Rogério', secao: 'Contato', old: 'texto que não existe', new: 'Responde de manhã.' }
    ] })
    const { w, curator, say } = setup(() => reply, { wikiEdits: 'auto' })
    w.save({ title: 'Rogério', kind: 'Pessoa', body: 'Engenheiro da [[Construtora Alpha]].', ...by })
    w.save({ title: 'Construtora Alpha', kind: 'Assunto', body: 'Contato: [[Rogério]], (41) 3333-2222.', ...by })
    say('m1', 'me', 'O Rogério mudou de telefone, agora é (41) 98888-7777, e ele prefere ser chamado de manhã cedo.', 1)
    say('m2', 'lia', 'Anotado o telefone novo do Rogério, e que ele responde melhor de manhã.', 2)
    await curator.read('c')
    expect(w.page('Construtora Alpha')!.body).toContain('(41) 98888-7777')
    expect(w.page('Rogério')!.body).toContain('Responde de manhã.')
    expect(w.changes('conflict')).toHaveLength(0)
  })

  it('tells the model the wiki is knowledge, not a record of tasks', () => {
    expect(curatorSystem()).toMatch(/registro da tarefa|record of the task/)
    expect(curatorSystem()).toMatch(/"lasting"/)
  })

  it('reads the model leniently', () => {
    expect(parseCuration('nada')).toBeNull()
    expect(parseCuration('{"guardar": true, "mudancas": [{"op": "append", "pagina": "[[X]]", "texto": "y"}, {"op": "replace", "pagina": "X"}, {"op": "voar", "pagina": "X"}]}')).toMatchObject({ worth: true, ops: [{ op: 'append', page: 'X', text: 'y' }] })
  })

  it('keeps the new passage of a swap the model wrote under "text"', () => {
    const swap = (o: object): unknown => parseCuration(JSON.stringify({ worth: true, changes: [{ op: 'replace', page: 'X', old: 'a', ...o }] }))!.ops[0]
    expect(swap({ text: 'b' })).toMatchObject({ op: 'replace', old: 'a', new: 'b' })
    expect(swap({ texto: 'b' })).toMatchObject({ new: 'b' })
    expect(swap({ new: 'c', text: 'b' })).toMatchObject({ new: 'c' })
    expect(swap({ new: '', text: 'b' })).toMatchObject({ new: 'b' })
    expect(swap({})).toMatchObject({ new: '' }) // a passage that just leaves the page
  })

  it('leaves out a conversation kept out of the wiki, but keeps a message kept on purpose', async () => {
    const { w, curator, say, calls } = setup(() => decision)
    off.add('c')
    say('m1', 'me', 'O Marcos aceitou o orçamento de R$ 12.960 da reforma, fechado em 3 vezes, e quer começar em janeiro.', 1)
    say('m2', 'lia', 'Ótimo, fica registrado: R$ 12.960 em 3 vezes, começo em janeiro.', 2)
    await curator.read('c')
    expect(calls).toHaveLength(0)
    expect(await curator.keepMessage('m2')).not.toHaveLength(0)
    expect(w.page('Reforma do apto 302')).toBeDefined()
    off.clear()
  })

  it('redoes a conflict on the newer page; when the passage is gone, writes it again from the source', async () => {
    const { w, curator } = setup(() => JSON.stringify({ guardar: true, mudancas: [{ op: 'append', pagina: 'Marcos Lima', secao: 'Histórico', texto: '- 03/11: refeito.' }] }))
    w.save({ title: 'Marcos Lima', body: 'Cliente.\n\n## Histórico\n- 28/10.', ...by })
    const src = w.addSource({ title: 'Conversa', text: 'O Marcos aceitou.', kind: 'conversation', by: 'auto' })
    const append = w.addChange({ ops: [{ op: 'append', page: 'Marcos Lima', section: 'Histórico', text: '- 03/11: aceitou.' }], sourceId: src.id, by: 'auto' })
    const swap = w.addChange({ ops: [{ op: 'replace', page: 'Marcos Lima', old: 'Cliente.', new: 'Cliente desde março.' }], sourceId: src.id, by: 'auto' })
    const p = w.page('Marcos Lima')!
    w.save({ title: 'Marcos Lima', body: p.body.replace('Cliente.', 'Cliente antigo.'), expectedHash: p.hash, ...by })
    expect(w.applyChange(append.id, 'Ana').state).toBe('conflict')
    expect(w.applyChange(swap.id, 'Ana').state).toBe('conflict')
    // the add still fits: made again on the page as it is now
    const [again] = await curator.redo(append.id)
    expect(again!.state).toBe('pending')
    expect(w.change(append.id)!.state).toBe('refused')
    expect(w.applyChange(again!.id, 'Ana').state).toBe('applied')
    expect(w.page('Marcos Lima')!.body).toContain('Cliente antigo.')
    expect(w.page('Marcos Lima')!.body).toContain('03/11: aceitou.')
    // the swapped passage is gone: the curator writes it again from the source
    const redone = await curator.redo(swap.id)
    expect(redone).toHaveLength(1)
    expect(redone[0]!.ops[0]!.text).toContain('refeito.')
  })
})

describe('the curator and replies that overlap', () => {
  const ready = { installed: true, loggedIn: true }
  const LIA = `LIA-${'x'.repeat(200)}` // one word each, so the fake engine says it at once
  const THEO = `THEO-${'y'.repeat(200)}`
  const agent = (id: string): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
  const settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' } as Settings

  // Real Db, Wiki and Runner. Lia works until `end()`; Theo is done at once.
  function world(theoSays = THEO) {
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'tucano-wiki-')), 'test.db'))
    db.saveAgent(agent('lia'))
    db.saveAgent(agent('theo'))
    db.createConversation({ id: 'c', kind: 'channel', name: 'geral', members: ['lia', 'theo'] })
    const w = fresh()
    const calls: string[] = []
    const curator = new WikiCurator({ wiki: w, db, settings: () => settings, emitMessage: () => {}, llm: async (_s, prompt) => (calls.push(prompt), JSON.stringify({ guardar: false, mudancas: [] })) })
    let release = (): void => {}
    const held = new Promise<void>((r) => (release = r))
    const isLia = (t: Turn): boolean => t.system.startsWith('Você é lia')
    const quick = fakeEngine('claude', { delayMs: 1, reply: (t) => (isLia(t) ? LIA : theoSays) })
    const claude: Engine = {
      ...quick,
      async *run(t: Turn): AsyncIterable<EngineEvent> {
        if (isLia(t)) await held
        yield* quick.run(t)
      }
    }
    const engines: Record<EngineId, Engine> = { claude, codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
    const runner = new Runner({ db, engines, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'tucano-wiki-')) })
    const by = (who: string): Message | undefined => db.messages().find((m) => m.author.kind === 'agent' && m.author.id === who)
    // Lia is asked first and is at work when Theo is asked and answers: two messages, since agents called in one may take turns.
    const overlap = async (): Promise<void> => {
      await runner.send('c', '@lia bom dia')
      await vi.waitFor(() => expect(by('lia')?.run?.status).toBe('working'))
      await runner.send('c', '@theo bom dia')
      await vi.waitFor(() => expect(by('theo')?.run?.status).toBe('done'))
    }
    const end = async (): Promise<void> => {
      release()
      await runner.idle()
    }
    return { db, w, curator, calls, by, overlap, end }
  }
  const message = (id: string, at: number, run?: Message['run']): Message => ({ id, conversationId: 'c', author: run ? { kind: 'agent', id: 'lia' } : { kind: 'person', id: 'p1' }, text: `${id} ${'z'.repeat(200)}`, at, ...(run ? { run } : {}) })

  it('reads a reply that started first and ended last, once it ends, and nothing twice', async () => {
    const { db, w, curator, calls, by, overlap, end } = world()
    await overlap()

    await curator.read('c') // the conversation goes quiet while she works
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('THEO-')
    expect(calls[0]).not.toContain('LIA-')

    await end()
    expect(by('lia')!.at).toBeLessThan(by('theo')!.at) // she did start first
    await curator.read('c')
    expect(calls).toHaveLength(2)
    expect(calls[1]).toContain('LIA-')
    expect(calls[1]).not.toContain('THEO-')
    expect(w.mark('c')).toBe(saidAt(by('lia')!))

    await curator.read('c')
    expect(calls).toHaveLength(2)
    db.close()
  })

  it("isn't thrown off by a reply too short to read", async () => {
    const { db, curator, calls, overlap, end } = world('ok')
    await overlap()
    await curator.read('c')
    expect(calls).toHaveLength(0)

    await end()
    await curator.read('c')
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('LIA-')
    db.close()
  })

  it('reads in the order things were said', async () => {
    const { db, curator, calls, overlap, end } = world()
    await overlap()
    await end()
    await curator.read('c')
    expect(calls[0]!.indexOf('THEO-')).toBeGreaterThan(-1)
    expect(calls[0]!.indexOf('LIA-')).toBeGreaterThan(calls[0]!.indexOf('THEO-'))
    db.close()
  })

  it("doesn't let what came while a reply worked push it out of the stretch", async () => {
    const { db, curator, calls } = world()
    db.saveMessage(message('longa', 1, { status: 'done', steps: [], endedAt: 100 }))
    for (let k = 2; k <= 41; k++) db.saveMessage(message(`m${k}`, k))
    await curator.read('c')
    expect(calls[0]).toContain('longa')
    db.close()
  })

  it('reads again a reply tried again, which ends anew', async () => {
    const { db, w, curator, calls } = world()
    db.saveMessage(message('falhou', 1, { status: 'failed', steps: [], endedAt: 5 }))
    await curator.read('c')
    expect(w.mark('c')).toBe(5)
    db.saveMessage({ ...message('falhou', 1, { status: 'done', steps: [], endedAt: 9 }), text: `de novo ${'z'.repeat(200)}` })
    await curator.read('c')
    expect(calls).toHaveLength(2)
    expect(calls[1]).toContain('de novo')
    db.close()
  })

  it('finds what was said after a point: a reply by when it ended, one with no end by when it started', () => {
    const { db } = world()
    db.saveMessage(message('antes', 1))
    db.saveMessage(message('antiga', 2, { status: 'done', steps: [] })) // from before replies kept their end
    db.saveMessage(message('longa', 3, { status: 'done', steps: [], endedAt: 50 }))
    db.saveMessage(message('rapida', 10, { status: 'done', steps: [], endedAt: 11 }))
    db.saveMessage(message('ja-lida', 4, { status: 'done', steps: [], endedAt: 9 }))
    db.saveMessage(message('depois', 20))
    db.saveMessage(message('trabalhando', 21, { status: 'working', steps: [] }))
    expect(db.messagesSaidAfter('c', 10).map((m) => m.id)).toEqual(['longa', 'rapida', 'depois', 'trabalhando'])
    db.close()
  })
})

describe('a reading that fell behind', () => {
  const MIN = 60_000
  const agent = { id: 'lia', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false } as Agent
  // The same numbers in every run.
  const dice = (seed: number) => (): number => (seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff) / 0x7fffffff
  const place = (): Db => {
    const db = new Db(':memory:')
    db.saveAgent(agent)
    db.createConversation({ id: 'c', kind: 'channel', name: 'geral', members: ['lia'] })
    return db
  }
  // A curator on this database whose model isn't signed in, and all it asked it.
  const reader = (db: Db, bounded = true) => {
    const w = fresh()
    const prompts: string[] = []
    const waits: number[] = []
    const count = { read: 0 }
    const set = w.setDueReading.bind(w)
    w.setDueReading = (c, at) => (waits.push(at - Date.now()), set(c, at))
    const reads = { conversation: (id: string) => db.conversation(id), messagesAfter: () => [], messagesSaidAfter: (c: string, at: number) => ((list) => ((count.read += list.length), list))(db.messagesSaidAfter(c, at)), message: (id: string) => db.message(id), saveMessage: () => {}, agents: () => db.agents() }
    const curator = new WikiCurator({
      wiki: w,
      db: bounded ? { ...reads, nthNewestAt: (c, n) => db.nthNewestAt(c, n) } : reads, // without it: everything since the mark
      settings: () => ({}) as Settings,
      llm: async (_s, prompt) => {
        prompts.push(prompt)
        throw new Error('not signed in')
      },
      emitMessage: () => {}
    })
    return { w, prompts, waits, count, curator }
  }
  beforeEach(() => void (vi.useFakeTimers(), vi.spyOn(console, 'error').mockImplementation(() => {})))
  afterEach(() => void (vi.useRealTimers(), vi.restoreAllMocks()))

  it('reads what reading everything since the mark would, and as soon', async () => {
    const read = { now: 0, whole: 0 }
    let short = 0
    for (let seed = 1; seed <= 9; seed++) {
      const rnd = dice(seed * 17)
      const db = place()
      const all: Message[] = []
      const notes = [0.02, 0.4, 0.8][seed % 3]! // sometimes few of the newest messages count
      let clock = 1_760_000_000_000
      db.tx(() => {
        for (let i = 0; i < 350; i++) {
          clock += Math.floor(rnd() * 6 * MIN) - (rnd() < 0.03 ? 90 * MIN : 0)
          const x = rnd()
          const took = rnd() < 0.8 ? rnd() * 5 * MIN : rnd() * 900 * MIN // some end hours after they began
          const m: Message = { id: `m${i}`, conversationId: 'c', author: { kind: 'system' }, text: rnd() < 0.05 ? ' ' : `${i} ${rnd() < 0.02 ? 'guarda isso na wiki ' : ''}${'palavra '.repeat(Math.ceil(rnd() * 9))}`, at: clock }
          if (x > notes) m.author = rnd() < 0.5 ? { kind: 'person', id: db.ownerId() } : { kind: 'agent', id: 'lia' }
          if (m.author.kind === 'agent') m.run = rnd() < 0.1 ? { status: 'working', steps: [] } : { status: 'done', steps: [], endedAt: clock + Math.floor(took) }
          db.saveMessage(m)
          all.push(m)
        }
        for (const m of all) if (m.author.kind === 'person' && rnd() < 0.3) db.editMessage(m.id, `${m.text} editada`, rnd() < 0.5 ? clock : m.at + Math.floor(rnd() * 900 * MIN))
      })
      const now = reader(db)
      const whole = reader(db, false)
      for (let k = 0; k < 12; k++) {
        const mark = k ? all[Math.floor(rnd() * all.length)]!.at + Math.floor(rnd() * 3) - 1 : 0
        // Kept on purpose: not read a second time.
        const share = rnd() < 0.7 ? 0.05 : 0.85
        const kept = all.slice(-120).filter(() => rnd() < share).map((m) => m.id)
        for (const one of [now, whole]) {
          one.w.addSource({ title: `Guardada ${k}`, text: 'x', kind: 'message', origin: { conversationId: 'c', messageIds: kept }, by: 'me' })
          one.w.setMark('c', mark)
          one.curator.afterReply('c')
          vi.clearAllTimers()
          await one.curator.read('c')
        }
        expect(now.w.mark('c')).toBe(whole.w.mark('c'))
        if (now.count.read - read.now < whole.count.read - read.whole) short++
        Object.assign(read, { now: now.count.read, whole: whole.count.read })
      }
      expect(now.waits).toEqual(whole.waits)
      expect(now.prompts).toEqual(whole.prompts)
      Object.assign(read, { now: 0, whole: 0 })
      db.close()
    }
    expect(short).toBeGreaterThan(25) // of 108: the short way was taken often enough to say something
  })

  it('does not open everything said since the mark after each reply', async () => {
    const db = place()
    db.tx(() => {
      for (let i = 0; i < 1000; i++) db.saveMessage({ id: `m${i}`, conversationId: 'c', author: i % 2 ? { kind: 'agent', id: 'lia' } : { kind: 'person', id: db.ownerId() }, text: `${i} ${'z'.repeat(40)}`, at: i, ...(i % 2 ? { run: { status: 'done', steps: [], endedAt: i } } : {}) })
    })
    const { w, prompts, curator } = reader(db)
    const opened = vi.spyOn(db as unknown as { toMessage(r: unknown): Message }, 'toMessage')
    curator.afterReply('c')
    await curator.read('c')
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('999 zzz')
    expect(w.mark('c')).toBe(0)
    expect(opened.mock.calls.length).toBeLessThan(250) // twice: whether it is time to read, and the reading
    db.close()
  })
})

describe('when the curator reads', () => {
  const NOTHING = JSON.stringify({ worth: false, changes: [] })
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  const setup = (w = fresh(), messages: Message[] = []) => {
    const calls: string[] = []
    const settings: Partial<Settings> = {}
    const state = { fail: false, captured: true, slow: 0 }
    const curator = new WikiCurator({
      wiki: w,
      db: {
        conversation: (id) => ({ id, kind: 'channel', name: 'geral', ...(state.captured ? {} : { wikiCapture: false }) }),
        messagesAfter: (_c, at) => messages.filter((m) => m.at > at),
        messagesSaidAfter: (_c, at) => messages.filter((m) => saidAt(m) > at),
        message: (id) => messages.find((m) => m.id === id),
        saveMessage: () => {},
        agents: () => []
      },
      settings: () => settings as Settings,
      llm: async (_s, prompt) => {
        calls.push(prompt)
        if (state.slow) await new Promise((done) => setTimeout(done, state.slow))
        if (state.fail) throw new Error('no model')
        return NOTHING
      },
      emitMessage: () => {}
    })
    // A question and its reply; the runner tells the curator once the reply is done.
    const exchange = (text: string): void => {
      const at = messages.length + 1
      messages.push({ id: `p${at}`, conversationId: 'c', author: { kind: 'person', id: 'me' }, text, at } as Message)
      messages.push({ id: `a${at}`, conversationId: 'c', author: { kind: 'agent', id: 'lia' }, text: `re: ${text} ${'z'.repeat(200)}`, at: at + 1, run: { status: 'done', steps: [] } } as unknown as Message)
      curator.afterReply('c')
    }
    return { w, messages, calls, settings, state, curator, exchange }
  }

  it('reads a conversation with pauses once, when it is over', async () => {
    const { w, calls, exchange } = setup()
    for (const text of ['one', 'two', 'three']) {
      exchange(text)
      await vi.advanceTimersByTimeAsync(QUIET_MS - 1_000)
    }
    expect(calls).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(calls).toHaveLength(1)
    for (const text of ['re: one', 're: two', 're: three']) expect(calls[0]).toContain(text)
    expect(w.dueReadings()).toEqual([])
  })

  it('reads without waiting once enough is waiting, all of it', async () => {
    const { calls, exchange } = setup()
    for (let k = 1; k < FULL / 2; k++) exchange(`n${k};`)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(calls).toHaveLength(0)
    exchange('last;')
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('re: n1;')
    expect(calls[0]).toContain('re: last;')
  })

  it.each(['Guarda isso, por favor', 'anota na wiki que o prazo mudou', 'Please save this', 'put it in the wiki', 'Bunu kaydet'])('reads soon when asked to keep something: %s', async (text) => {
    const { calls, exchange } = setup()
    exchange(text)
    await vi.advanceTimersByTimeAsync(ASKED_QUIET_MS)
    expect(calls).toHaveLength(1)
  })

  it('reads after the app comes back what it closed on, in the time that was left', async () => {
    const before = setup()
    before.exchange('one')
    await vi.advanceTimersByTimeAsync(60_000)
    const closedAt = Date.now()
    vi.clearAllTimers() // the app closes (this also puts the fake clock back)
    vi.setSystemTime(closedAt)
    const after = setup(before.w, before.messages)
    after.curator.resume()
    await vi.advanceTimersByTimeAsync(QUIET_MS - 61_000)
    expect(after.calls).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(after.calls).toHaveLength(1)
    expect(after.w.dueReadings()).toEqual([])
  })

  it('keeps a reading that failed for the next start', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { w, state, exchange } = setup()
    state.fail = true
    exchange('one')
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    expect(w.dueReadings()).toHaveLength(1)
    expect(w.mark('c')).toBe(0)
    logged.mockRestore()
  })

  it('reads what came while it was reading, after', async () => {
    const { w, calls, state, exchange } = setup()
    state.slow = QUIET_MS + 60_000
    exchange('one')
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    exchange('two')
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    expect(calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(state.slow * 2)
    expect(calls).toHaveLength(2)
    expect(calls[1]).toContain('re: two')
    expect(calls[1]).not.toContain('re: one')
    expect(w.dueReadings()).toEqual([])
  })

  it('does not read when capture is turned off during the wait', async () => {
    const all = setup()
    all.exchange('one')
    all.settings.wikiCapture = false
    const here = setup()
    here.exchange('one')
    here.state.captured = false
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    expect([...all.calls, ...here.calls]).toHaveLength(0)
    expect([...all.w.dueReadings(), ...here.w.dueReadings()]).toEqual([])
  })
})

describe('the wiki in another folder', () => {
  it('moves to another folder with an index of its own, and comes back', () => {
    const root = mkdtempSync(join(tmpdir(), 'tucano-wiki-'))
    const w = new Wiki({ dir: join(root, 'a'), indexPath: join(root, 'a.db') })
    w.init(false)
    w.save({ title: 'Na pasta A', body: 'a', ...by })
    w.relocate(join(root, 'b'), join(root, 'b.db'))
    expect(w.list()).toEqual([])
    w.save({ title: 'Na pasta B', body: 'b', ...by })
    w.relocate(join(root, 'a'), join(root, 'a.db'))
    expect(w.list().map((p) => p.title)).toEqual(['Na pasta A'])
    w.close()
  })
})

// A curator with no conversations to read: only what is brought to the wiki.
const alone: Pick<ConstructorParameters<typeof WikiCurator>[0], 'db' | 'settings'> = {
  db: { conversation: () => undefined, messagesAfter: () => [], messagesSaidAfter: () => [], message: () => undefined, saveMessage: () => {}, agents: () => [] },
  settings: () => ({ workspaceName: 'Ana' }) as Settings
}

describe('a document brought to the wiki', () => {
  it.each([0, 1, 2])('reads a long one in parts without parting, losing or repeating an emoji (%i)', async (n) => {
    const w = fresh()
    const prompts: string[] = []
    const curator = new WikiCurator({
      wiki: w,
      ...alone,
      llm: async (_s, prompt) => {
        prompts.push(prompt)
        return JSON.stringify({ guardar: false, mudancas: [] })
      },
      emitMessage: () => {}
    })
    const text = longAt(30_000)[n]!
    const kept = keptAt(30_000)[n]!
    const src = w.addSource({ title: 'Longo', text, kind: 'file', file: { name: 'longo.txt', data: Buffer.from(text) }, by: 'me', status: 'reading' })
    await curator.ingest(src.id)
    expect(prompts).toHaveLength(2)
    expect(/x{29000,}(?:😀|\p{Surrogate})?/u.exec(prompts[0]!)?.[0]).toBe(kept)
    expect(prompts[1]).toContain(`\n${text.slice(kept.length)}`)
  })

  it('keeps the original, reads it in parts and turns it into pages', async () => {
    const root = mkdtempSync(join(tmpdir(), 'tucano-wiki-'))
    const w = new Wiki({ dir: join(root, 'wiki'), indexPath: join(root, 'wiki.db') })
    w.init(false)
    const prompts: string[] = []
    const curator = new WikiCurator({
      wiki: w,
      ...alone,
      llm: async (_s, prompt) => {
        prompts.push(prompt)
        const part = /parte (\d) de/.exec(prompt)?.[1] ?? '1'
        return JSON.stringify({ guardar: true, titulo_fonte: 'Contrato', mudancas: [{ op: 'create', pagina: `Cláusulas ${part}`, tipo: 'Assunto', texto: `Parte ${part} do contrato.` }] })
      },
      emitMessage: () => {}
    })
    const long = Array.from({ length: 30 }, (_, k) => `Cláusula ${k + 1}. ${'Texto do contrato. '.repeat(120)}`).join('\n\n')
    const src = w.addSource({ title: 'Contrato Silva', text: long, kind: 'file', file: { name: 'contrato.pdf', data: Buffer.from('%PDF') }, by: 'me', status: 'reading' })
    expect(existsSync(w.originalPath(src.id)!)).toBe(true)
    expect(readFileSync(w.originalPath(src.id)!, 'utf8')).toBe('%PDF')
    await curator.ingest(src.id)
    expect(prompts.length).toBeGreaterThan(1)
    expect(prompts[0]).toContain('documento que a pessoa trouxe')
    expect(w.source(src.id)).toMatchObject({ status: 'done', changes: prompts.length })
    expect(w.page('Cláusulas 1')!.body).toMatch(/Fontes: \[\[fontes\/.+\|Contrato Silva\]\]/)

    // a note: kept on purpose; a curator that fails marks the source as failed
    const broken = new WikiCurator({ wiki: w, db: { conversation: () => undefined, messagesAfter: () => [], messagesSaidAfter: () => [], message: () => undefined, saveMessage: () => {}, agents: () => [] }, settings: () => ({}) as Settings, llm: async () => { throw new Error('sem modelo') }, emitMessage: () => {} })
    const note = w.addSource({ title: 'Lembrete', text: 'O Marcos prefere WhatsApp depois das 18h.', kind: 'note', by: 'me', status: 'reading' })
    await broken.ingest(note.id)
    expect(w.source(note.id)).toMatchObject({ status: 'failed', error: 'sem modelo' })
  })
})
