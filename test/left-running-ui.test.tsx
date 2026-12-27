// What an agent left running, on screen (src/core/background.ts): the line under its reply, and nothing that calls
// that work finished while it waits.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, BackgroundRef, Message, Run } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
const { getState } = await import('../src/renderer/src/store')
const { LeftRunning } = await import('../src/renderer/src/components/LeftRunning')
const { endedUnseen } = await import('../src/renderer/src/components/Sidebar')
const { boardCards } = await import('../src/renderer/src/board')
const { doneOf } = await import('../src/renderer/src/components/leve/leve-data')

const NOW = Date.now()
const left = (state: BackgroundRef['state'], id = 'b'): BackgroundRef => ({ id, what: 'os testes do GitHub', state, startedAt: NOW - 180_000 })
const reply = (background: BackgroundRef[], run: Partial<Run> = {}): Message => ({ id: 'm', conversationId: 'dm', author: { kind: 'agent', id: 'lia' }, text: 'Deixei os testes rodando.', at: NOW - 200_000, run: { status: 'done', steps: [], endedAt: NOW - 170_000, background, ...run } })
const line = (m: Message): string => renderToStaticMarkup(createElement(LeftRunning, { message: m }))

beforeEach(() => setLang('pt'))

describe('the line under the reply', () => {
  it('says what it waits for, for how long, and stops it', () => {
    const out = line(reply([left('running')]))
    expect(out).toContain('Esperando: os testes do GitHub')
    expect(out).toMatch(/steps__elapsed">3 ?min/)
    expect(out).toContain('Parar')
  })
  it('goes when it ends, and stays, without a button, when the person stopped it', () => {
    for (const state of ['done', 'failed', 'lost'] as const) expect(line(reply([left(state)]))).toBe('')
    const out = line(reply([left('stopped')]))
    expect(out).toContain('Você parou: os testes do GitHub')
    expect(out).not.toContain('<button')
  })
  it('waits for the reply that left it to end: until then the reply’s own line is there', () => {
    expect(line(reply([left('running')], { status: 'working' }))).toBe('')
  })
})

describe('work that waits is not finished', () => {
  const ask: Message = { id: 'p', conversationId: 'dm', author: { kind: 'person', id: 'ana' }, text: 'Corrige o site', at: NOW - 210_000 }
  const agents = [{ id: 'lia', name: 'Lia', handle: 'lia', kind: 'agent' } as unknown as Agent]
  const reads = (m: Message): unknown[] => [
    endedUnseen({ ...getState(), messages: { dm: [ask, m] } } as State, 'dm'),
    boardCards({ you: 'ana', agents, messages: { dm: [ask, m] }, delegations: [], inbox: { approvals: [], questions: [] }, name: (id) => id }, NOW)[0]?.column,
    doneOf({ dm: [ask, m] }, agents, NOW - 3_600_000).length
  ]
  it('in the sidebar, on the board and in Leve’s list, until it ends', () => {
    expect(reads(reply([left('running')], { replyTo: 'p' }))).toEqual([undefined, 'doing', 0])
    expect(reads(reply([left('done')], { replyTo: 'p' }))).toEqual(['done', 'done', 1])
  })
})
