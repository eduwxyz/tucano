// On a server, a computer someone lent it can be off (the Tucano app closed there). An agent that uses it
// says so in two places only: a quiet line above its DM's field, and a line in its card. Nothing while it's on.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Agent, Connector } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { nodeUrl } from '../src/shared/node-link'
import { lentComputersOf, lentWords, worksOnMine } from '../src/renderer/src/lent'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })

let fake: State
const navigate = vi.fn()
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), getState: () => fake, navigate: (v: unknown) => navigate(v) }
})
const { createRoot } = await import('react-dom/client')
const { ComputerOff } = await import('../src/renderer/src/components/Conversation')
const base = (await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')).getState()

const node = (id: string, name: string, status: Connector['status'], owner?: string): Connector => ({ id, name, kind: 'remote', url: nodeUrl(name, owner), auth: 'none', status, tools: [] }) as unknown as Connector
const nina = { id: 'n1', name: 'Nina', grants: { mac: 'read_write' } } as unknown as Agent
const people = [
  { id: 'edu', name: 'Edu', role: 'owner', about: '' },
  { id: 'ana', name: 'Ana', role: 'member', about: '' }
]

let root: Root
const render = async (connectors: Connector[], agent: Agent = nina): Promise<string> => {
  fake = { ...base, ready: true, people, you: 'edu', connectors } as unknown as State
  await act(async () => root.render(<ComputerOff agent={agent} />))
  return document.getElementById('root')!.textContent ?? ''
}
beforeEach(() => {
  navigate.mockClear()
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => act(async () => root.unmount()))

it("finds the lent computers an agent may use, whose they are and whether they're on", () => {
  const connectors = [node('mac', 'MacBook do Edu', 'connected'), node('pc', 'PC da Ana', 'disconnected', 'ana'), node('linear', 'Linear', 'connected')]
  connectors[2]!.url = 'https://mcp.linear.app/mcp'
  const s = { connectors, people, you: 'edu' }
  expect(lentComputersOf(s, { grants: { mac: 'read', pc: 'read_write', linear: 'read' } })).toEqual([
    { id: 'mac', name: 'MacBook do Edu', on: true, owner: 'edu', mine: true },
    { id: 'pc', name: 'PC da Ana', on: false, owner: 'ana', mine: false }
  ])
  expect(lentComputersOf(s, { grants: { mac: 'none' } })).toEqual([])
})

it('knows when what I ask for is done on my computer: "runs on the server" would be wrong then', () => {
  const at = (status: Connector['status'], workplace?: Agent['workplace'], you = 'edu'): boolean => worksOnMine({ connectors: [node('mac', 'MacBook do Edu', status)], people, you }, { grants: { mac: 'read_write' }, workplace })
  expect([at('connected', 'computer_first'), at('disconnected', 'computer_first')]).toEqual([true, false])
  expect([at('connected', 'computer_only'), at('disconnected', 'computer_only')]).toEqual([true, true])
  expect([at('connected', 'server'), at('connected'), at('connected', 'computer_first', 'ana')]).toEqual([false, false, false])
})

it('says nothing while the computer is on', async () => {
  expect(await render([node('mac', 'MacBook do Edu', 'connected')])).toBe('')
})

it("says the computer isn't connected and the agent can't reach it, with the way to my computers when it's mine", async () => {
  const text = await render([node('mac', 'MacBook do Edu', 'disconnected')])
  expect(text).toContain('MacBook do Edu não está conectado. Nina responde, mas só usa esse computador quando ele voltar.')
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Ver computadores') as unknown as HTMLElement
  await act(async () => button.click())
  expect(navigate).toHaveBeenCalledWith({ kind: 'connectors' })
})

it('says what happens meanwhile, as it was chosen: on from the server, or waiting for it', async () => {
  const mac = [node('mac', 'MacBook do Edu', 'disconnected')]
  const onServer = { ...nina, computer: true, computerKind: 'mac' } as Agent
  const from = 'MacBook do Edu não está conectado. Enquanto isso, Nina trabalha pelo servidor, sem a sua tela, os seus logins e os seus arquivos.'
  expect(await render(mac, { ...onServer, workplace: 'computer_first' })).toContain(from)
  expect(await render(mac, onServer)).toContain(from) // no choice made: core/workplace.ts says the same to the agent
  expect(await render(mac, { ...onServer, workplace: 'computer_only' })).toContain('não está conectado. Nina só trabalha por lá: o que precisar de computador fica pra quando voltar.')
  expect(await render(mac, { ...onServer, workplace: 'server' })).toContain('Nina responde, mas só usa esse computador quando ele voltar.')
  // Another of mine is on: she works there, not from the server.
  const two = [...mac, node('pc', 'PC do Edu', 'connected')]
  expect(await render(two, { ...onServer, grants: { mac: 'read_write', pc: 'read_write' } })).not.toContain('pelo servidor')
})

it("names someone else's computer without a way to settings that aren't mine", async () => {
  const ana = { ...nina, grants: { pc: 'read' } } as unknown as Agent
  const text = await render([node('pc', 'PC da Ana', 'disconnected', 'ana')], ana)
  expect(text).toContain('PC da Ana não está conectado.')
  expect(text).not.toContain('Ver computadores')
})

it("says another computer of mine is connected without this agent having it, and nothing about a twin it doesn't need", async () => {
  const again = { ...node('mac2', 'MacBook do Edu', 'connected'), url: nodeUrl('new-id') } as Connector
  const old = node('mac', 'MacBook do Edu', 'disconnected')
  const twin = await render([old, again])
  expect(twin).toContain('MacBook do Edu está conectado agora, mas Nina só tem acesso a outra ligação com o mesmo nome, que não está.')
  expect(twin).not.toContain('MacBook do Edu não está conectado')
  // Under another name, both are said.
  expect(await render([old, { ...again, name: 'iMac' }])).toContain('MacBook do Edu não está conectado. Nina responde, mas só usa esse computador quando ele voltar. iMac está conectado agora, mas Nina ainda não tem acesso.')
  // It has the new one too: the old connection is nothing to act on.
  expect(await render([old, again], { ...nina, grants: { mac: 'read_write', mac2: 'read_write' } } as unknown as Agent)).toBe('')
  // Someone else's computer being on says nothing about mine.
  expect(await render([old, node('pc', 'PC da Ana', 'connected', 'ana')])).not.toContain('PC da Ana')
})

it('tells two computers of the same name apart: connected now, or when each was last seen', () => {
  const now = new Date(2026, 11, 26, 15, 0).getTime()
  expect(lentWords({ status: 'connected', seenAt: now }, now)).toBe('conectado agora')
  expect(lentWords({ status: 'disconnected', seenAt: new Date(2026, 11, 17, 9, 5).getTime() }, now)).toBe('visto por último em 17/12')
  expect(lentWords({ status: 'disconnected', seenAt: new Date(2026, 11, 26, 9, 5).getTime() }, now)).toBe('visto por último hoje às 09:05')
  expect(lentWords({ status: 'disconnected', seenAt: new Date(2025, 11, 17).getTime() }, now)).toBe('visto por último em 17/12/2025')
  expect(lentWords({ status: 'disconnected' }, now)).toBe('não conectado')
})
