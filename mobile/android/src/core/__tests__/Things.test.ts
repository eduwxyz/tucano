import { describe, expect, test } from 'vitest'
import { Ask, Message, decodeWith } from '../Models'
import { MessageIndex } from '../MessageIndex'
import { thingsOf } from '../Things'

/** Several things asked at once, as Tucano 0.9.2 sends them (ThingsTests.swift). */
describe('ThingsTests', () => {
  const ref = (id: string, subject: string | null, piece: string | null, to = 'rui') => ({ id, to, conversationId: 'c', rootId: `r${id}`, threadId: 't', ...(subject != null ? { subject } : {}), ...(piece != null ? { piece } : {}) })
  const reply = (id: string, from: number, to: number | null, o: { by?: string; handed?: string; asks?: ReturnType<typeof ref>[]; status?: string } = {}): Message =>
    decodeWith({ id, conversationId: 'c', threadId: 't', author: { kind: 'agent', id: o.by ?? 'duda' }, text: id, at: from, run: { status: o.status ?? (to == null ? 'working' : 'done'), steps: [], job: 'm', startedAt: from, ...(to != null ? { endedAt: to } : {}), ...(o.handed != null ? { handed: o.handed } : {}), delegations: o.asks ?? [] } }, Message)
  const open = (id: string): Ask => new Ask({ id, from: 'duda', to: 'rui', state: 'open', createdAt: 1 })
  const read = (m: Message[], asks: Ask[] = []): string[] =>
    thingsOf(m, asks, (x) => x.run?.status === 'waiting_approval').map((x) => `${x.name} ${x.state}: ${x.parts.map((p) => `${p.name} ${p.state}`).join(', ')}`)

  test('a line per thing, whole only once whoever leads read it and asked for nothing more', () => {
    const lead = reply('l1', 0, 1, { asks: [ref('a', 'Café', 'Pesquisa'), ref('b', 'Gelo', 'Pesquisa')] })
    const a = reply('ra', 1, 5, { by: 'rui', handed: 'a' })
    expect(read([lead, a], [open('b')])).toEqual(['Café ready: Pesquisa done', 'Gelo now: Pesquisa queued'])
    const more = reply('l2', 5, 6, { asks: [ref('c', 'Café', 'Roteiro', 'bia')] })
    expect(read([lead, a, more, reply('rc', 6, 8, { by: 'bia', handed: 'c' }), reply('l3', 8, 9)], [open('b')])).toEqual(['Café done: Pesquisa done, Roteiro done', 'Gelo now: Pesquisa queued'])
  })

  test('what waits on the person says so, and a part done over is one part', () => {
    const lead = reply('l1', 0, 1, { asks: [ref('a', 'Café', 'Pesquisa'), ref('b', 'Gelo', 'Pesquisa')] })
    const again = reply('l2', 5, 6, { asks: [ref('a2', 'Café', 'Pesquisa')] })
    expect(read([lead, reply('ra', 1, 5, { by: 'rui', handed: 'a' }), reply('rb', 1, 5, { by: 'rui', handed: 'b', status: 'waiting_approval' }), again, reply('ra2', 6, null, { by: 'rui', handed: 'a2' })])).toEqual(['Café now: Pesquisa now', 'Gelo you: Pesquisa you'])
  })

  test("one thing shows its named parts; an older server's requests, which name none, show as before", () => {
    expect(read([reply('l1', 0, 1, { asks: [ref('a', null, 'Pesquisa')] })])).toEqual([' now: Pesquisa queued'])
    expect(read([reply('l1', 0, 1, { asks: [ref('a', null, null), ref('b', null, null)] })])).toEqual([])
    expect(read([reply('l1', 0, 1, { asks: [ref('a', 'Café', 'Pesquisa'), ref('b', null, 'Roteiro')] })])).toEqual(['Café now: Pesquisa queued, Roteiro queued'])
  })

  test("the index finds a piece of work's replies, in whatever conversation", () => {
    const index = new MessageIndex()
    index.put(reply('ra', 1, null, { by: 'rui', handed: 'a' }))
    index.put(reply('l1', 0, null))
    expect(index.job('m').map((m) => m.id)).toEqual(['l1', 'ra'])
    index.remove(['ra'])
    expect(index.job('m').map((m) => m.id)).toEqual(['l1'])
  })
})
