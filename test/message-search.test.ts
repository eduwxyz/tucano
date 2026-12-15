// Searching the messages from ⌘K. Only in the conversations the person reaches and only what they see of
// them (the history's rule: People.pageFor): someone else's closed channel, another person's DM and what came
// before someone joined a channel don't show. Ported from the redesign Lucas Cappellanes sent.
import { describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { People } from '../src/core/people'
import { SearchGate, searchMessages, snippetOf } from '../src/core/message-search'
import type { Agent, Message, Person } from '../src/shared/types'

const agent = (id: string): Agent => ({ id, name: id === 'lia' ? 'Lia' : id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
function team(): { db: Db; people: People; ana: Person; bia: Person } {
  const db = new Db(':memory:')
  db.renamePerson(db.ownerId(), 'Ana')
  const people = new People(db)
  const ana = db.owner()
  const r = people.join(people.createInvite(ana, { role: 'member' }).code, 'Bia')
  if (!('person' in r)) throw new Error(r.error)
  db.saveAgent(agent('lia'))
  return { db, people, ana, bia: r.person }
}
let n = 0
const say = (db: Db, conversationId: string, text: string, author: Message['author'], at = Date.now() + n++): Message => {
  const m: Message = { id: `m${n++}`, conversationId, author, text, at }
  db.saveMessage(m)
  return m
}

describe('searching the messages', () => {
  it('limits a conversation search before ranking and still checks membership', () => {
    const { db, people, ana, bia } = team()
    for (const id of ['a', 'b']) {
      db.createConversation({ id, kind: 'channel', name: id, members: ['lia'], createdBy: ana.id })
      say(db, id, 'girassol', { kind: 'person', id: ana.id })
    }
    db.setChannelPeople('a', [ana.id])
    expect(searchMessages(db, people, ana, 'girassol', 1, 'a').map((h) => h.conversationId)).toEqual(['a'])
    expect(searchMessages(db, people, bia, 'girassol', 1, 'a')).toEqual([])
    expect(searchMessages(db, people, ana, 'girassol', 1, 'missing')).toEqual([])
  })

  it('finds the text, with the words around it, who wrote it and where', () => {
    const { db, people, ana } = team()
    db.createConversation({ id: 'g', kind: 'channel', name: 'geral', members: ['lia'] })
    const m = say(db, 'g', 'O fechamento do dia saiu com o relatório do ETF de bitcoin anexado.', { kind: 'agent', id: 'lia' })
    say(db, 'g', 'nada a ver', { kind: 'person', id: ana.id })
    const hits = searchMessages(db, people, ana, 'etf de bitcoin')
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ conversationId: 'g', messageId: m.id, where: '#geral', author: 'Lia' })
    expect(hits[0]!.snippet).toContain('ETF de bitcoin')
  })

  it('ignores accents and case, like the rest of ⌘K', () => {
    const { db, people, ana } = team()
    db.createConversation({ id: 'g', kind: 'channel', name: 'geral', members: ['lia'] })
    say(db, 'g', 'O último relatório das Ações saiu.', { kind: 'agent', id: 'lia' })
    for (const q of ['último', 'Último', 'ULTIMO', 'ultimo', 'relatorio', 'RELATÓRIO', 'AÇÕES', 'acoes']) expect(searchMessages(db, people, ana, q).map((h) => h.snippet), q).toEqual(['O último relatório das Ações saiu.'])
  })

  it('centres the snippet on what was found, even searched without accents', () => {
    const long = `${'a'.repeat(200)} o relatório final ${'b'.repeat(200)}`
    expect(snippetOf(long, 'RELATORIO')).toContain('o relatório final')
  })

  it('shows neither someone else\'s closed channel nor what came before the person joined', () => {
    const { db, people, ana, bia } = team()
    db.createConversation({ id: 'secreto', kind: 'channel', name: 'diretoria', members: ['lia'], createdBy: ana.id })
    db.setChannelPeople('secreto', [ana.id])
    say(db, 'secreto', 'salário do time', { kind: 'person', id: ana.id })
    expect(searchMessages(db, people, bia, 'salário')).toEqual([])
    expect(searchMessages(db, people, ana, 'salário')).toHaveLength(1)
  })

  it('finds nothing under 2 letters and caps the hits', () => {
    const { db, people, ana } = team()
    db.createConversation({ id: 'g', kind: 'channel', name: 'geral', members: ['lia'] })
    for (let i = 0; i < 40; i++) say(db, 'g', `relatório ${i}`, { kind: 'agent', id: 'lia' })
    expect(searchMessages(db, people, ana, 'r')).toEqual([])
    expect(searchMessages(db, people, ana, 'relatório').length).toBeLessThanOrEqual(20)
  })

  it('reads % and _ as letters, not wildcards', () => {
    const { db, people, ana } = team()
    db.createConversation({ id: 'g', kind: 'channel', name: 'geral', members: ['lia'] })
    say(db, 'g', 'subiu 5% hoje', { kind: 'agent', id: 'lia' })
    say(db, 'g', 'subiu 50 hoje', { kind: 'agent', id: 'lia' })
    expect(searchMessages(db, people, ana, '5%').map((h) => h.snippet)).toEqual(['subiu 5% hoje'])
  })
})

describe('searching the messages: what the security review asked for', () => {
  it('does not name an agent a restricted person does not see', () => {
    const { db, people, ana } = team()
    db.saveAgent(agent('sec'))
    db.createConversation({ id: 'g', kind: 'channel', name: 'geral', members: ['lia'] }) // sec responde ali sem ser membro (um pedido passado a ele)
    const r = people.join(people.createInvite(ana, { role: 'member', access: { mode: 'picked', sectors: [], agents: ['lia'], channels: ['g'] } }).code, 'Carl')
    if (!('person' in r)) throw new Error(r.error)
    say(db, 'g', 'plano secreto do trimestre', { kind: 'agent', id: 'sec' })
    const hits = searchMessages(db, people, r.person, 'plano secreto')
    for (const h of hits) expect(h.author).not.toBe('sec')
    expect(searchMessages(db, people, ana, 'plano secreto')[0]?.author).toBe('sec')
  })

  it('shows a channel by its chosen label', () => {
    const { db, people, ana } = team()
    db.createConversation({ id: 'g', kind: 'channel', name: 'fechamento-do-dia', members: ['lia'] })
    db.setLabel('g', 'Fechamento do dia')
    say(db, 'g', 'fechou em alta', { kind: 'agent', id: 'lia' })
    expect(searchMessages(db, people, ana, 'fechou')[0]?.where).toBe('#Fechamento do dia')
  })

  it('does not read the whole history: only the last months', () => {
    const { db, people, ana } = team()
    db.createConversation({ id: 'g', kind: 'channel', name: 'geral', members: ['lia'] })
    say(db, 'g', 'mensagem antiga de 2025', { kind: 'agent', id: 'lia' }, Date.now() - 400 * 86_400_000)
    say(db, 'g', 'mensagem nova', { kind: 'agent', id: 'lia' })
    expect(searchMessages(db, people, ana, 'mensagem').map((h) => h.snippet)).toEqual(['mensagem nova'])
  })
  it('signs a routine\'s message with the routine\'s name, not "Tucano"', () => {
    const { db, people, ana } = team()
    db.createConversation({ id: 'g', kind: 'channel', name: 'geral', members: ['lia'] })
    const m: Message = { id: `m${n++}`, conversationId: 'g', author: { kind: 'routine', id: 'r1' }, text: 'resumo da manhã pronto', at: Date.now() + n++, routine: { name: 'Resumo da manhã', scheduledAt: Date.now(), late: false } }
    db.saveMessage(m)
    expect(searchMessages(db, people, ana, 'resumo da manhã')[0]?.author).toBe('Resumo da manhã')
  })
})

describe('searching the messages: it does not hold the core up', () => {
  it('the database reads only the newest messages (a cap on rows), not the whole history', () => {
    const { db } = team()
    db.createConversation({ id: 'g', kind: 'channel', name: 'geral', members: ['lia'] })
    const base = Date.now() - 10_000
    say(db, 'g', 'agulha antiga', { kind: 'agent', id: 'lia' }, base)
    for (let i = 1; i <= 5; i++) say(db, 'g', `palha ${i}`, { kind: 'agent', id: 'lia' }, base + i)
    expect(db.searchMessages('agulha', ['g'], 10, 0, 5)).toEqual([])
    expect(db.searchMessages('agulha', ['g'], 10, 0, 6).map((m) => m.text)).toEqual(['agulha antiga'])
    expect(db.searchMessages('palha', ['g'], 2, 0, 5).map((m) => m.text)).toEqual(['palha 5', 'palha 4'])
  })

  it('held back by the same person\'s gap, it throws busy (never an empty list)', () => {
    let t = 1_000
    const gate = new SearchGate(250, () => t)
    expect(gate.run('ana', () => ['achou'])).toEqual(['achou'])
    t += 100
    expect(() => gate.run('ana', () => ['achou'])).toThrow(/^busy$/)
    t += 200
    expect(gate.run('ana', () => ['achou'])).toEqual(['achou'])
  })

  it('one search at a time in the whole core: someone else waits too', () => {
    let t = 1_000
    const gate = new SearchGate(250, () => t)
    // Called from inside another (running): held back for anyone.
    expect(gate.run('ana', () => { try { gate.run('bia', () => 1); return 'entrou' } catch (e) { return (e as Error).message } })).toBe('busy')
    // A 400 ms search leaves the core free for another 400 ms before the next one, anyone's.
    t += 1_000
    gate.run('ana', () => { t += 400 })
    t += 100
    expect(() => gate.run('bia', () => 1)).toThrow('busy')
    t += 301
    expect(gate.run('bia', () => 1)).toBe(1)
  })

  it('an error inside the search does not leave the gate shut', () => {
    let t = 1_000
    const gate = new SearchGate(250, () => t)
    expect(() => gate.run('ana', () => { throw new Error('falhou') })).toThrow('falhou')
    t += 10
    expect(gate.run('bia', () => 2)).toBe(2)
  })
})
