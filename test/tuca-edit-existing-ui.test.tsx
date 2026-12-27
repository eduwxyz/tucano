// The Tuca's cards for what exists, on screen: a routine changed in place shows before → after (and
// never "Rotina nova"), routines deleted or turned off at once list them, agents archived at once name
// them, and a new @handle shows the old one crossed out and, once applied, what else it rewrote.
// Applied by themselves, each is a receipt with Desfazer.
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Message, Proposal, Routine } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const { getState } = await import('../src/renderer/src/store')
const { Proposals } = await import('../src/renderer/src/components/Tuca')

const agent = (id: string, name: string, extra: Partial<Agent> = {}): Agent => ({ id, name, handle: name.toLowerCase(), role: '', color: 'sky', instructions: 'x', modelId: 'sonnet', effort: 'low', limit: 2_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra }) as Agent
const tuca = agent('tuca', 'Tuca', { kind: 'tuca' })
const lia = agent('lia', 'Lia')
const theo = agent('theo', 'Theo')
const dm: Conversation = { id: 'dm-lia', kind: 'dm', name: 'lia', members: ['lia'] }
const was: Routine = { id: 'r1', name: 'Resumo', agentId: 'lia', conversationId: 'dm-lia', prompt: 'Resuma os tickets.', schedule: { days: [1, 2, 3, 4, 5], time: '09:00' }, enabled: true, createdAt: 0 }
const reply = (ps: Proposal[]): Message => ({ id: 'm1', conversationId: 'd1', author: { kind: 'agent', id: 'tuca' }, text: '', at: 10, run: { status: 'done', steps: [], proposals: ps } }) as Message
const html = (ps: Proposal[]): string => {
  fake = { ...getState(), ready: true, people: [{ id: 'ana', name: 'Ana', role: 'owner', about: '' }], you: 'ana', agents: [tuca, lia, theo], connectors: [], conversations: [dm], routines: [was], skills: [], messages: { d1: [reply(ps)] } } as unknown as State
  return renderToStaticMarkup(<Proposals message={reply(ps)} />)
}
const done = { state: 'applied' as const, auto: true as const, undo: { until: Date.now() + 3_600_000 } }

describe("the Tuca's cards for what exists", () => {
  it('shows the effective numbers before and after a delegation limit change, including a reset', () => {
    const out = html([{ id: 'p1', kind: 'agent', agentId: 'lia', before: { delegationLimits: { depth: 3 } }, changes: { delegationLimits: { perReply: 8 } } }])
    expect(out).toContain('Pedidos por resposta')
    expect(out).toContain('<s class="muted">5</s> → <b>8</b>')
    expect(out).toContain('Pedidos seguidos')
    expect(out).toContain('<s class="muted">3</s> → <b>5</b>')
    expect(out).not.toContain('Pedidos em aberto')
    expect(out).toContain('só vale quando você confirmar')
  })

  it('a routine changed in place: what changes, before and after, and a receipt that says it changed', () => {
    const p: Proposal = { id: 'p1', kind: 'routine', replaces: 'r1', was: { ...was }, routine: { ...was, schedule: { days: [1, 2, 3, 4, 5], time: '11:00' } }, ...done, appliedId: 'r1' }
    const out = html([p])
    expect(out).toContain('Mudar a rotina')
    expect(out).not.toContain('Rotina nova')
    expect(out).toMatch(/<s class="muted">[^<]*9h[^<]*<\/s> → <b>[^<]*11h/)
    expect(out).toContain('Mudei a rotina “Resumo”')
    expect(out).toContain('Desfazer')
  })

  it('a new routine made off says so', () => {
    const p: Proposal = { id: 'p1', kind: 'routine', routine: { name: 'Plantão', agentId: 'theo', conversationId: '', prompt: 'p', schedule: { days: [6], time: '08:00' }, enabled: false } }
    expect(html([p])).toContain('Rotina nova, desligada')
  })

  it('routines deleted at once list them, and the receipt says what went', () => {
    const p: Proposal = { id: 'p1', kind: 'routines', action: 'delete', ids: ['r1', 'r2'], names: ['Resumo', 'Resumo (cópia)'], ...done, appliedId: 'r1' }
    const out = html([p])
    expect(out).toContain('Apagar rotinas')
    expect(out).toContain('<li>Resumo (cópia)</li>')
    expect(out).toContain('Apaguei as rotinas “Resumo”, “Resumo (cópia)”')
    expect(out).toContain('Desfazer')
  })

  it('agents archived at once name them; in a group, one line each', () => {
    const archive: Proposal = { id: 'p1', kind: 'archive', agentIds: ['lia', 'theo'], names: ['Lia', 'Theo'] }
    expect(html([archive])).toContain('Arquivar 2 agentes')
    const off: Proposal = { id: 'p2', kind: 'routines', action: 'disable', ids: ['r1'], names: ['Resumo'] }
    const out = html([archive, off])
    expect(out).toContain('Desligar a rotina “Resumo”')
    expect(out).toContain('Arquivar Lia, Theo')
  })

  it('a new @handle shows the old one, and once applied what else now calls the new one', () => {
    const p: Proposal = { id: 'p1', kind: 'agent', agentId: 'lia', changes: { handle: 'lia-suporte' }, before: { handle: 'lia' }, ...done, appliedId: 'lia', undo: { ...done.undo, prior: { handle: 'lia' }, mentions: { routines: { r9: { before: '@lia', after: '@lia-suporte' } }, agents: {} } } }
    const out = html([p])
    expect(out).toContain('<s class="muted">@lia</s> → <b>@lia-suporte</b>')
    expect(out).toContain('O @ novo também entrou no lugar do antigo em 1 rotina')
    expect(out).toContain('Mudei Lia: @handle')
  })
})
