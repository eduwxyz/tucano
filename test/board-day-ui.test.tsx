// The board's day (components/Board.tsx): the arrows by the date go back to what was done on a day gone by, and
// forward again. A day that ended while the board sat open is one arrow back.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, Conversation, Message } from '../src/shared/types'

const { window, document } = parseHTML('<!doctype html><html><body></body></html>')
Object.assign(globalThis, {
  window,
  document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  getComputedStyle: () => ({ transform: 'none' }),
  addEventListener() {},
  removeEventListener() {}
})
Object.assign(window, { tucano: { onNavigate() {}, viewing() {} } })
Object.assign(window.HTMLElement.prototype, { getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }), animate() {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

const core = vi.hoisted(() => ({ answer: (_: string): unknown => undefined }))
vi.mock('../src/renderer/src/rpc', async (original) => ({
  ...(await original<typeof import('../src/renderer/src/rpc')>()),
  connect: async () => {},
  call: async (method: string) => structuredClone(core.answer(method))
}))
const { getState, start } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { BoardPage } = await import('../src/renderer/src/components/Board')
const settings = getState().settings

const HOUR = 3_600_000
const NOW = new Date(2026, 11, 24, 10, 0).getTime()
const at = (day: number, hour: number, minute = 0): number => new Date(2026, 11, day, hour, minute).getTime()
const lia = { id: 'lia', name: 'Lia', handle: 'lia', role: 'Ajuda', color: 'sky', grants: {} } as Agent
const eng = { id: 'eng', kind: 'channel', name: 'eng', members: ['lia'], createdAt: at(20, 9) } as Conversation
let n = 0
// A request and the reply that did it, ended two minutes after it was asked.
const done = (text: string, asked: number): Message[] => {
  const ask: Message = { id: `p${++n}`, conversationId: 'eng', author: { kind: 'person', id: 'ana' }, text, at: asked }
  return [ask, { id: `r${++n}`, conversationId: 'eng', author: { kind: 'agent', id: 'lia' }, text: 'Pronto.', at: asked + 60_000, run: { status: 'done', steps: [], replyTo: ask.id, endedAt: asked + 120_000 } } as Message]
}

let root: Root | undefined
const open = async (messages: Message[]): Promise<Element> => {
  core.answer = (method) =>
    method === 'tasks' ? []
    : method === 'snapshot' ? {
        messages, agents: [lia], conversations: [eng], delegations: [], inbox: { approvals: [], questions: [] }, settings, you: 'ana',
        people: [{ id: 'ana', name: 'Ana', role: 'owner', about: '' }],
        connectors: [], approvals: [], memories: [], artifacts: [], computers: [], browsers: [], routines: [], skills: [], platform: 'mac'
      }
    : undefined
  await act(start)
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root!.render(<BoardPage />))
  return host
}
const press = (el: Element | null): Promise<void> => act(async () => void el!.dispatchEvent(new window.Event('click', { bubbles: true })))
const titles = (board: Element): string[] => [...board.querySelectorAll('.bd-card .bd-c-title')].map((x) => x.textContent!)
const previous = (board: Element): Element | null => board.querySelector('[aria-label="Dia anterior"]')
const next = (board: Element): Element | null => board.querySelector('[aria-label="Dia seguinte"]')
const off = (el: Element | null): boolean => el!.hasAttribute('disabled')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'], now: NOW })
  setLang('pt')
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('the board on a day gone by', () => {
  it('the arrows go back a day at a time, as far as there is work done, and forward to today', async () => {
    const board = await open([...done('Fechar o caixa', at(22, 16)), ...done('Conferir os pedidos', at(23, 23, 50)), ...done('Revisar o contrato', at(24, 9))])
    expect(titles(board)).toEqual(['Revisar o contrato'])
    expect(board.querySelector('.bd-date')!.textContent).toContain('24 de dezembro')
    expect([off(previous(board)), off(next(board))]).toEqual([false, true])
    expect(board.querySelector('.bd-day-today')).toBeNull()

    await press(previous(board))
    expect(titles(board)).toEqual(['Conferir os pedidos'])
    expect(board.querySelector('.bd-date')!.textContent).toContain('23 de dezembro')
    expect([off(previous(board)), off(next(board))]).toEqual([false, false])

    await press(previous(board))
    expect(titles(board)).toEqual(['Fechar o caixa'])
    expect([off(previous(board)), off(next(board))]).toEqual([true, false]) // nothing was done before that day

    await press(next(board))
    expect(titles(board)).toEqual(['Conferir os pedidos'])
    await press(board.querySelector('.bd-day-today'))
    expect(titles(board)).toEqual(['Revisar o contrato'])
    expect(board.querySelector('.bd-day-today')).toBeNull()
  })

  it('what is still open shows on a day gone by too, as it is now', async () => {
    const ask: Message = { id: 'open', conversationId: 'eng', author: { kind: 'person', id: 'ana' }, text: 'Migrar o banco', at: at(24, 9, 30) }
    const working = { id: 'open-r', conversationId: 'eng', author: { kind: 'agent', id: 'lia' }, text: '', at: at(24, 9, 31), run: { status: 'working', steps: [], replyTo: 'open' } } as Message
    const board = await open([...done('Fechar o caixa', at(23, 16)), ask, working])
    expect(titles(board)).toEqual(['Migrar o banco'])
    await press(previous(board))
    expect(titles(board).sort()).toEqual(['Fechar o caixa', 'Migrar o banco'])
  })

  it('a day that ended with the board open is one arrow back', async () => {
    const board = await open(done('Revisar o contrato', at(24, 9)))
    expect(titles(board)).toEqual(['Revisar o contrato'])
    expect(board.querySelector('.bd-days')).toBeNull() // nothing before today: no arrows

    await act(async () => vi.advanceTimersByTime(15 * HOUR)) // 1 a.m. on the 25th
    expect(titles(board)).toEqual([])
    expect(board.querySelector('.bd-date')!.textContent).toContain('25 de dezembro')
    await press(previous(board))
    expect(titles(board)).toEqual(['Revisar o contrato'])
    expect(board.querySelector('.bd-date')!.textContent).toContain('24 de dezembro')
  })
})
