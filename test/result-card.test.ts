// What an agent hands over as a person reads it: a result card at the end of the work (deliver_result),
// and on an approval, what it checked and where it got that from.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resultRows, cardText, noteText, resultNote, resultTone } from '../src/shared/result'
import type { Agent, Artifact, Message, Settings, Step } from '../src/shared/types'
import { Db } from '../src/core/db'
import { callTool, fakeEngine } from '../src/core/engines/fake'
import type { Engine } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { approvalContext, parseResult, resultHints, seenIn, withoutContext, type Seen } from '../src/core/result-card'
import { Runner } from '../src/core/runs'
import { keptAt, longAt } from './helpers/cuts'

const ready = { installed: true, loggedIn: true }
const base = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' } as unknown as Settings
const lia: Agent = { id: 'lia-0001', name: 'Lia', handle: 'lia', role: '', color: 'rose', instructions: '', modelId: 'opus', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'read', computer: false, archived: false }
const others = { codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }

const booked = { proof: { ran: 'create_event' } }
const consulta = {
  state: 'done',
  ...booked,
  title: '  Consulta   marcada ',
  badge: 'já está na sua agenda',
  rows: [
    { label: 'Quando', value: 'quinta, 3/12, às 14h' },
    { label: 'Onde', value: '' },
    { label: 'Com quem', value: 'Dr. Paulo Mendes' }
  ],
  actions: ['Avisar minha mãe no WhatsApp', 'Trocar o horário', 'Avisar minha mãe no WhatsApp', 'Cancelar', 'Mais uma']
}

const shot = (id: string, title: string, at: number, name = `${id}.png`): Artifact => ({ id, agentId: 'lia-0001', conversationId: 'd1', messageId: 'm1', kind: 'image', name, title, source: `/work/${name}`, size: 1, createdAt: at })
const step = (id: string, s: Partial<Step>): Seen['steps'][number] => ({ messageId: 'm1', step: { id, label: 'Rodou', status: 'done', ...s } })
const seen = (more: Partial<Seen> = {}): Seen => ({
  images: [],
  steps: [step('s1', { label: 'Executou', detail: 'Google Agenda · create_event', tool: 'create_event' })],
  ...more
})
const page = { title: 'Página de encomendas', state: 'done', rows: [{ label: 'Onde está', value: 'só neste computador' }] }

describe('the proof', () => {
  const shots = [shot('a', 'Loja', 1, 'loja-antes.png'), shot('b', 'teste celular', 2), shot('c', 'Loja', 3, 'loja-depois.png')]

  it('is a picture this work showed, by its name or its title, and the older of two alike is the before', () => {
    expect(parseResult({ ...page, proof: { image: 'teste celular' } }, seen({ images: shots }))).toMatchObject({ proof: { image: 'b' } })
    expect(parseResult({ ...page, proof: { image: '/work/loja-depois.png' } }, seen({ images: shots }))).toMatchObject({ proof: { image: 'c' } })
    expect(parseResult({ ...page, proof: { image: 'Loja', image_before: 'loja' } }, seen({ images: shots }))).toMatchObject({ proof: { image: 'c', imageBefore: 'a' } })
  })

  it('refuses a picture nobody saw, and says which ones there are', () => {
    expect(parseResult({ ...page, proof: { image: 'página pronta' } }, seen({ images: shots }))).toMatchObject({ error: expect.stringContaining('"teste celular"') })
    expect(parseResult({ ...page, proof: { image_before: 'Loja' } }, seen({ images: shots }))).toMatchObject({ error: expect.any(String) })
    expect(parseResult({ ...page, proof: { image: 'teste celular', image_before: 'teste celular' } }, seen({ images: shots }))).toMatchObject({ error: expect.any(String) })
  })

  it('is a step that ran, the last one of its name, with how it ended', () => {
    const steps = [step('t1', { tool: 'bash', input: 'npm test -- parar', status: 'error' }), step('t2', { tool: 'bash', input: 'npm test -- parar', what: 'Testar o Parar' })]
    const card = parseResult({ ...page, rows: [], proof: { ran: 'npm test', before: 'lembrou em 0 de 3 testes', now: 'lembrou em 3 de 3' } }, { images: [], steps })
    expect(card).toMatchObject({ proof: { step: { id: 't2', what: 'Testar o Parar' }, before: 'lembrou em 0 de 3 testes', now: 'lembrou em 3 de 3' } })
    expect(resultTone(card as never)).toBe('ok')
    // The last time it ran, it failed: the card says so, and is never green.
    const failed = parseResult({ ...page, proof: { ran: 'npm test' } }, { images: [], steps: steps.slice(0, 1) })
    expect(failed).toMatchObject({ proof: { step: { id: 't1', failed: true } } })
    expect(resultTone(failed as never)).toBe('unsure')
  })

  it('refuses what did not run, a result with nothing behind it, and a done with no proof', () => {
    expect(parseResult({ ...page, proof: { ran: 'npm run e2e' } }, seen())).toMatchObject({ error: expect.stringContaining('create_event') })
    expect(parseResult({ ...page, proof: { now: '3 de 3' } }, seen())).toMatchObject({ error: expect.any(String) })
    expect(parseResult({ ...page }, seen())).toMatchObject({ error: expect.any(String) })
  })

  it('or the agent says it did not check, and the card is never green', () => {
    const card = parseResult({ ...page, badge: 'pronta', proof: { not_checked: 'o site não abriu aqui' } })
    expect(card).toMatchObject({ unchecked: 'o site não abriu aqui' })
    expect(resultTone(card as never)).toBe('unsure')
    expect(cardText(card as never)).toContain('Não conferi: o site não abriu aqui')
    expect(cardText(card as never)).not.toContain('pronta')
    // Even next to a picture.
    expect(resultTone(parseResult({ ...page, proof: { image: 'teste', not_checked: 'x' } }, seen({ images: shots })) as never)).toBe('unsure')
  })

  it('tells the agent what changed after the check, and which pictures went out of sight', () => {
    const now = seen({ images: shots, steps: [step('t', { tool: 'bash', input: 'npm test' }), step('w', { label: 'Editou', tool: 'edit_file', detail: 'a.ts' })] })
    const card = parseResult({ ...page, proof: { ran: 'npm test', image: 'loja-depois' } }, now)
    const hints = resultHints(card as never, now, { id: 'm1' } as Message).join('\n')
    expect(hints).toContain('Editou · a.ts')
    expect(hints).toContain('"teste celular"')
    expect(resultHints(card as never, { ...now, images: [shots[2]!], steps: now.steps.slice(0, 1) }, { id: 'm1' } as Message)).toEqual([])
    // A file changed on a lent computer counts the same.
    const lent = { ...now, steps: [now.steps[0]!, step('n', { label: 'Rodou', tool: 'node_edit_file', detail: 'MacBook · b.ts' })] } as typeof now
    expect(resultHints(card as never, lent, { id: 'm1' } as Message).join('\n')).toContain('b.ts')
    // A second card in the same reply takes the first's place: it is told, so nothing it proved is lost.
    expect(resultHints(card as never, lent, { id: 'm1' } as Message, { title: 'A página', rows: [] }).join('\n')).toContain('tomou o lugar de "A página"')
  })

  it('says before and now once, when the agent tells them in its rows too', () => {
    const card = parseResult({ title: 'Total', state: 'done', rows: [{ label: 'Antes', value: 'R$ 80' }, { label: 'agora', value: 'R$ 144' }], proof: { ran: 'npm test', before: 'falhava', now: 'passa' } }, seen({ steps: [step('t', { tool: 'bash', input: 'npm test' })] }))
    expect(resultRows(card as never)).toEqual([{ label: 'Antes', value: 'R$ 80' }, { label: 'agora', value: 'R$ 144' }])
  })

  it('stopped halfway asks for no proof, but says what is left for the person', () => {
    const rows = [{ label: 'Pronto', value: 'a página' }, { label: 'Travou em', value: 'mandar pro WhatsApp' }]
    expect(parseResult({ title: 'Página', state: 'stopped', rows })).toMatchObject({ error: expect.any(String) })
    const card = parseResult({ title: 'Página', state: 'stopped', rows, needs: 'ligar o WhatsApp' })
    expect(card).toMatchObject({ state: 'stopped', needs: 'ligar o WhatsApp' })
    expect(resultTone(card as never)).toBe('stopped')
    expect(resultNote(card as never)).toBe('Falta você: ligar o WhatsApp')
  })

  it('a link is a web address, with no login in it', () => {
    const link = (url: string): unknown => parseResult({ ...page, ...booked, link: { url, label: 'Abrir a página' } }, seen())
    expect(link('http://localhost:3000')).toMatchObject({ link: { url: 'http://localhost:3000/', label: 'Abrir a página' } })
    for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'abc123def', 'https://eu:senha@x.com', 'tucano://connect']) expect(link(bad)).toMatchObject({ error: expect.any(String) })
  })
})

describe('a reply on one line, for a notification', () => {
  it('has no picture, no address and no Markdown', () => {
    expect(noteText('Pronto! ![tela (1)](/work/.prints/print-1.png)\n\nVeja **[a página](http://localhost:3000/a_(b))** em <https://www.doce.com/x?y=1>.')).toBe('Pronto! Veja a página em doce.com.')
    expect(noteText('![x](https://a.com/x.png)')).toBe('')
    expect(noteText('| a | b |\n|---|---|\n| 1 | 2 |')).toBe('| a | b | | 1 | 2 |')
  })
})

// A card with each text at its limit: as sent (longAt), or as kept (keptAt).
const cardWith = (texts: (max: number) => string[]) =>
  texts(80).map((title, i) => ({ title, badge: texts(40)[i], rows: [{ label: texts(30)[i], value: texts(200)[i] }], actions: [texts(60)[i]] }))

describe('what deliver_result takes', () => {
  it('keeps the title, the badge, the lines with a value, and three actions at most, none twice', () => {
    expect(parseResult(consulta, seen())).toEqual({
      title: 'Consulta marcada',
      state: 'done',
      proof: { step: { messageId: 'm1', id: 's1', what: 'Google Agenda · create_event' } },
      badge: 'já está na sua agenda',
      rows: [
        { label: 'Quando', value: 'quinta, 3/12, às 14h' },
        { label: 'Com quem', value: 'Dr. Paulo Mendes' }
      ],
      actions: ['Avisar minha mãe no WhatsApp', 'Trocar o horário', 'Cancelar']
    })
  })

  it('keeps long texts with no half of an emoji where they are cut', () => {
    expect(cardWith(longAt).map((card) => parseResult(card, seen()))).toStrictEqual(cardWith(keptAt).map((card) => parseResult(card, seen())))
  })

  it('refuses a card with no title or no line', () => {
    expect(parseResult({ rows: [{ label: 'a', value: 'b' }] })).toMatchObject({ error: expect.any(String) })
    expect(parseResult({ title: 'Pronto', rows: [] })).toMatchObject({ error: expect.any(String) })
    expect(parseResult({ title: 'Pronto', rows: [{ label: 'a' }] })).toMatchObject({ error: expect.any(String) })
  })
})

describe('what an approval keeps beyond the call', () => {
  it('a note and named sources; a link only when it is a page or could be a document', () => {
    expect(approvalContext({ _checked: '  Veio 12% acima. ', _sources: ['E-mail da Enel', { name: 'A conta', link: 'abc123def' }, { name: 'Site', link: 'javascript:alert(1)' }, { link: 'https://x.com' }] })).toEqual({
      checked: 'Veio 12% acima.',
      sources: [{ name: 'E-mail da Enel' }, { name: 'A conta', link: 'abc123def' }, { name: 'Site' }]
    })
    expect(approvalContext({})).toEqual({})
  })

  it('a long note and long names have no half of an emoji where they are cut', () => {
    const [names, kept] = [longAt(60), keptAt(60)]
    const contexts = longAt(500).map((checked, i) => approvalContext({ _checked: checked, _sources: [names[i], { name: names[i] }] }))
    expect(contexts).toStrictEqual(keptAt(500).map((checked, i) => ({ checked, sources: [{ name: kept[i] }, { name: kept[i] }] })))
  })

  it('the call itself goes without them', () => {
    expect(withoutContext({ id: 2, _reason: 'x', _checked: 'y', _sources: [] }, '_reason')).toEqual({ id: 2 })
  })

  it('the database keeps them', () => {
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-result-')), 'test.db'))
    db.createApproval({ id: 'ap1', hash: 'h', agentId: 'a', conversationId: 'c', messageId: 'm', connectorId: 'x', connectorName: 'X', tool: 't', args: {}, why: '', highRisk: false, state: 'pending', createdAt: 1, expiresAt: 2, checked: 'conferi', sources: [{ name: 'A', link: 'https://a.com/' }] })
    db.createApproval({ id: 'ap2', hash: 'h2', agentId: 'a', conversationId: 'c', messageId: 'm', connectorId: 'x', connectorName: 'X', tool: 't', args: {}, why: '', highRisk: false, state: 'pending', createdAt: 1, expiresAt: 2 })
    expect(db.approval('ap1')).toMatchObject({ checked: 'conferi', sources: [{ name: 'A', link: 'https://a.com/' }] })
    expect(db.approval('ap2')).not.toHaveProperty('checked')
    expect(db.approval('ap2')).not.toHaveProperty('sources')
  })
})

describe('the card on a reply', () => {
  let db: Db
  let gateway: Gateway
  let results: unknown[]
  const scripted = (args: Record<string, unknown>): Engine => ({
    id: 'claude',
    async *run(turn) {
      yield { type: 'web', action: 'search', detail: 'create_event' }
      results.push(await callTool(turn.mcpUrl!, 'deliver_result', args))
      yield { type: 'done', text: 'Marquei a consulta.', usage: { inputTokens: 10, cacheReadTokens: 0, outputTokens: 2 } }
    }
  })
  beforeEach(async () => {
    db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-result-')), 'test.db'))
    db.saveAgent(lia)
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia-0001', members: ['lia-0001'] })
    results = []
    gateway = new Gateway()
    await gateway.start()
  })
  afterEach(async () => {
    await gateway.stop()
  })
  const notes: { title: string; body: string; messageId?: string }[] = []
  const run = async (args: Record<string, unknown>, viewMode?: 'leve' | 'completo'): Promise<void> => {
    notes.length = 0
    const r = new Runner({ db, notify: (title, body, _c, _k, _t, _to, messageId) => void notes.push({ title, body, messageId }), engines: { claude: scripted(args), ...others }, settings: async () => ({ ...base, ...(viewMode ? { viewMode } : {}) }), emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'w-')), gateway })
    await r.send('d1', 'marca a consulta da minha mãe')
    await r.idle()
  }
  const reply = () => db.messages().find((m) => m.author.kind === 'agent')

  it('goes on the reply that ended, with a step saying so', async () => {
    await run(consulta)
    expect(reply()?.run).toMatchObject({ status: 'done', result: { title: 'Consulta marcada', actions: ['Avisar minha mãe no WhatsApp', 'Trocar o horário', 'Cancelar'] } })
    expect(reply()?.run?.steps.map((s) => s.label)).toContain('Entregou o resultado')
  })

  it('ends the reply in one sentence in Leve, and as usual in Completo', async () => {
    await run(consulta, 'leve')
    expect(JSON.stringify(results[0])).toContain('Encerre agora com no máximo uma frase')
    results = []
    await run(consulta)
    expect(JSON.stringify(results[0])).toContain('Termine a resposta como faria normalmente')
  })

  it('says in the notification what is ready and what is left, and a click goes to the reply', async () => {
    await run({ ...consulta, needs: 'levar os exames' })
    expect(notes).toEqual([{ title: 'Lia terminou: consulta marcada', body: 'Falta você: levar os exames', messageId: reply()!.id }])
    await run({ title: 'Consulta', state: 'stopped', rows: [{ label: 'Travou em', value: 'a agenda' }], needs: 'ligar a agenda' })
    expect(results.at(-1)).not.toMatchObject({ isError: true })
    expect(notes[0]).toMatchObject({ title: 'Lia parou no meio: consulta', body: 'Falta você: ligar a agenda' })
  })

  it('without a card, says it as before', async () => {
    await run({ title: 'x' })
    expect(notes[0]).toMatchObject({ title: 'Lia terminou', body: 'Marquei a consulta.' })
  })

  it('finds the proof in the reply it goes on from, and in what a colleague handed back', () => {
    const put = (id: string, run: object, at: number): void => db.saveMessage({ id, conversationId: 'd1', author: { kind: 'agent', id: lia.id }, text: '', at, run: { status: 'done', steps: [], ...run } } as Message)
    put('peer', { steps: [{ id: 'p', label: 'Rodou', tool: 'bash', input: 'npm run lint', status: 'done' }] }, 1)
    put('first', { steps: [{ id: 'f', label: 'Rodou', tool: 'bash', input: 'npm test', status: 'done' }, { id: 'c', label: 'Perguntou a você', card: true, status: 'done' }], delegations: [{ id: 'dl', to: 'x', conversationId: 'd1', rootId: 'r' }] }, 2)
    db.saveDelegation({ id: 'dl', from: lia.id, to: 'x', conversationId: 'd1', rootId: 'r', originConversationId: 'd1', originMessageId: 'first', requestedBy: '', text: '', state: 'done', result: 'peer', createdAt: 1 })
    db.saveArtifact({ ...shot('img', 'Tela', 1), messageId: 'peer' })
    const now = { id: 'now', conversationId: 'd1', author: { kind: 'agent', id: lia.id }, text: '', at: 3, run: { status: 'working', steps: [], continues: 'first' } } as unknown as Message
    const found = seenIn(db, now)
    expect(found.steps.map((x) => x.step.id).sort()).toEqual(['f', 'p'])
    expect(found.images.map((a) => a.id)).toEqual(['img'])
  })

  it('a card it can not read is an error the agent sees, and nothing goes on the reply', async () => {
    await run({ title: 'Pronto' })
    expect(results[0]).toMatchObject({ isError: true })
    expect(reply()?.run?.result).toBeUndefined()
  })
})
