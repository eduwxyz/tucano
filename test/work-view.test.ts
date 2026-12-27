// A piece of work as a person follows it (src/shared/work-view.ts) and the stages an agent tells (src/shared/work-plan.ts).
import { describe, expect, it } from 'vitest'
import type { Artifact, Delegation, Message, Run, Step } from '../src/shared/types'
import { closeStages, nextStages, type Stage } from '../src/shared/work-plan'
import { changesIn, lanes, workView, worthFollowing, type WorkInput } from '../src/shared/work-view'

const MIN = 60_000
const at = (m: number): number => 1_000_000 + m * MIN
const step = (id: string, m: number, s: Partial<Step> = {}): Step => ({ id, label: 'Rodou', tool: 'bash', input: `cmd ${id}`, status: 'done', at: at(m), ms: 1000, ...s })
const reply = (id: string, agent: string, from: number, to: number | undefined, run: Partial<Run> = {}, m: Partial<Message> = {}): Message => ({
  id, conversationId: 'c', author: { kind: 'agent', id: agent }, text: 'x', at: at(from), ...m,
  run: { status: to === undefined ? 'working' : 'done', steps: [step(`${id}s`, from)], job: 'j', ...(to === undefined ? {} : { endedAt: at(to) }), ...run }
})
const asked = (id: string, to: string, by: string, from: number, d: Partial<Delegation> = {}): Delegation => ({ id, from: 'lia', to, conversationId: 'c', rootId: `r-${id}`, originConversationId: 'c', originMessageId: by, requestedBy: 'eu', text: `do ${id}`, state: 'open', createdAt: at(from), ...d })
const view = (replies: Message[], more: Partial<WorkInput> = {}) => workView({ job: 'j', replies, delegations: [], artifacts: [], titleOf: (d) => d.text, waitsOnPerson: (m) => m.run?.status === 'waiting_input', ...more })!

describe('the stages an agent tells', () => {
  const told = (raw: unknown, before?: Stage[], now = at(5)) => (nextStages(raw, before, now, at(0)) as { stages: Stage[] }).stages
  it('takes its times from the clock: one already on keeps its start, one that ended unseen started when the last did', () => {
    const one = told([{ title: 'Pesquisar', state: 'now' }, { title: 'Escrever', state: 'next' }], undefined, at(1))
    expect(one).toEqual([{ title: 'Pesquisar', state: 'now', at: at(1) }, { title: 'Escrever', state: 'next' }])
    const two = told([{ title: 'pesquisar ', state: 'done' }, { title: 'Escrever', state: 'done' }, { title: 'Testar', state: 'now' }], one)
    expect(two).toEqual([{ title: 'pesquisar', state: 'done', at: at(1), endedAt: at(5) }, { title: 'Escrever', state: 'done', at: at(5), endedAt: at(5) }, { title: 'Testar', state: 'now', at: at(5) }])
    // Told again later, what had ended keeps when it did.
    expect(told([{ title: 'Pesquisar', state: 'done' }, { title: 'Testar', state: 'done' }], two, at(9))[0]).toMatchObject({ endedAt: at(5) })
  })
  it('asks for a list worth telling, drops repeats, and never keeps more than fit', () => {
    expect(nextStages([{ title: 'Só uma', state: 'now' }], undefined, 1, 0)).toMatchObject({ error: expect.any(String) })
    expect(nextStages('x', undefined, 1, 0)).toMatchObject({ error: expect.any(String) })
    expect(told([{ title: 'A', state: 'now' }, { title: 'a', state: 'next' }, { title: 'B', state: 'whatever' }]).map((s) => [s.title, s.state])).toEqual([['A', 'now'], ['B', 'next']])
    expect(told(Array.from({ length: 12 }, (_, i) => ({ title: `Etapa ${i}`, state: 'next' })))).toHaveLength(8)
  })
  it('the one it was on ends with the reply', () => {
    expect(closeStages([{ title: 'A', state: 'now', at: at(1) }, { title: 'B', state: 'next' }], at(3))).toEqual([{ title: 'A', state: 'done', at: at(1), endedAt: at(3) }, { title: 'B', state: 'next' }])
  })
})

describe('following a piece of work', () => {
  it('who is on it, in what, and what is left, while two agents work', () => {
    const v = view(
      [
        reply('m1', 'lia', 0, undefined, { plan: [{ title: 'Pesquisar', state: 'done', at: at(0), endedAt: at(3) }, { title: 'Escrever o código', state: 'now', at: at(3) }, { title: 'Abrir o PR', state: 'next' }], steps: [step('a', 1), step('b', 4, { status: 'running', what: 'Rodar os testes' })] }),
        reply('m2', 'theo', 4, undefined, { handed: 'd1' }, { conversationId: 'dm' })
      ],
      { delegations: [asked('d1', 'theo', 'm1', 4), asked('d2', 'nina', 'm1', 5)] }
    )
    expect(v).toMatchObject({ crew: ['lia', 'theo', 'nina'], state: 'working', planned: true, left: [{ agentId: 'lia', title: 'Abrir o PR' }] })
    expect(v.stages.map((s) => [s.agentId, s.title, s.state, s.rows.length])).toEqual([['lia', 'Pesquisar', 'done', 1], ['lia', 'Escrever o código', 'now', 1], ['theo', 'do d1', 'now', 1], ['nina', 'do d2', 'now', 0]])
    expect(v.stages[1]!.doing).toBe('Rodar os testes')
    expect(v.endedAt).toBeUndefined()
  })

  it('the first stage began with the reply, and one told only once it was over shares the time of the one before', () => {
    const v = view([reply('m1', 'lia', 0, 9, { plan: [{ title: 'Entender', state: 'done', at: at(1), endedAt: at(4) }, { title: 'Fazer a linha', state: 'done', at: at(4), endedAt: at(4) }, { title: 'Testar', state: 'done', at: at(4), endedAt: at(9) }], steps: [step('a', 0), step('b', 3), step('c', 5)], changes: [{ id: 'copy', name: 'loja', whole: true, files: [] }] })])
    expect(v.stages.map((s) => [s.title, s.at, s.endedAt, s.rows.length, s.changes.length])).toEqual([['Entender, fazer a linha', at(0), at(4), 2, 0], ['Testar', at(4), at(9), 1, 1]])
  })

  it('a stage over two replies is one, and only the last word on a place counts', () => {
    const files = (n: number) => [{ path: 'a.ts', adds: n, dels: 0, state: 'changed' as const }]
    const plan = (state: 'now' | 'done'): Stage[] => [{ title: 'Testar', state, at: at(1), ...(state === 'done' ? { endedAt: at(9) } : {}) }]
    const v = view([
      reply('m1', 'lia', 0, 4, { plan: closeStages(plan('now'), at(4)), changes: [{ id: 'copy', name: 'loja', whole: true, files: files(1) }] }),
      reply('m2', 'lia', 6, 9, { continues: 'm1', plan: plan('done'), changes: [{ id: 'copy', name: 'loja', whole: true, files: files(5) }, { id: 'edits', name: '', files: files(2) }] })
    ])
    expect(v.stages).toHaveLength(1)
    expect(v.stages[0]).toMatchObject({ at: at(0), endedAt: at(9), state: 'done' })
    expect(changesIn(v).map((c) => [c.messageId, c.set.id, c.set.files[0]!.adds])).toEqual([['m2', 'copy', 5], ['m2', 'edits', 2]])
  })

  it('waits on the person until they answer, and says for how long after', () => {
    const q = { questions: [{ question: 'Posso trocar?', kind: 'single' as const, options: [{ label: 'Pode' }] }] }
    const open = view([reply('m1', 'theo', 0, 3, { ...q, status: 'waiting_input' })])
    expect(open).toMatchObject({ state: 'waiting' })
    expect(open.stages.at(-1)).toMatchObject({ state: 'you', asks: 'Posso trocar?', at: at(3) })
    const after = view([reply('m1', 'theo', 0, 3, { ...q, status: 'done', answeredBy: 'eu' }), reply('m2', 'theo', 8, 9)])
    expect(after).toMatchObject({ state: 'done', endedAt: at(9) })
    expect(after.stages.map((s) => [s.asks, s.at, s.endedAt])).toEqual([[undefined, at(0), at(3)], ['Posso trocar?', at(3), at(8)], [undefined, at(8), at(9)]])
  })

  it('a reply that only passed work on, or only wrote the answer, is no stage; pictures go with the stage they were made in', () => {
    const pic = (id: string, m: number): Artifact => ({ id, agentId: 'lia', conversationId: 'c', messageId: 'm3', kind: 'image', name: `${id}.png`, title: id, source: `/${id}.png`, size: 1, createdAt: at(m) })
    const v = view(
      [
        reply('m1', 'nina', 0, 1, { steps: [] }),
        reply('m3', 'lia', 1, 6, { handed: 'd1', plan: [{ title: 'Rascunho', state: 'done', at: at(1), endedAt: at(3) }, { title: 'Final', state: 'done', at: at(3), endedAt: at(6) }] }),
        reply('m4', 'nina', 6, 7, { steps: [] })
      ],
      { delegations: [asked('d1', 'lia', 'm1', 1, { state: 'done' })], artifacts: [pic('p1', 2), pic('p2', 5)] }
    )
    expect(v.crew).toEqual(['nina', 'lia'])
    expect(v.stages.map((s) => [s.title, s.images])).toEqual([['Rascunho', ['p1']], ['Final', ['p2']]])
  })

  it('a command left running keeps it going, and one that failed says so', () => {
    expect(view([reply('m1', 'lia', 0, 1, { background: [{ id: 'b', what: 'os testes', state: 'running', startedAt: at(1) }] })])).toMatchObject({ state: 'working', waits: [{ messageId: 'm1', id: 'b', what: 'os testes' }] })
    expect(view([reply('m1', 'lia', 0, 1, { status: 'failed' })])).toMatchObject({ state: 'failed', stages: [{ state: 'failed' }] })
  })

  it('nothing of another job, nor of a private hand-off', () => {
    expect(workView({ job: 'x', replies: [reply('m1', 'lia', 0, 1)], delegations: [], artifacts: [], titleOf: () => '', waitsOnPerson: () => false })).toBeUndefined()
    expect(view([reply('m1', 'lia', 0, 1)], { delegations: [asked('d', 'theo', 'm1', 0, { private: true })] }).crew).toEqual(['lia'])
  })
})

describe('when it is worth a card, and the line of colors on it', () => {
  it('two agents, told stages, something left running, or two minutes', () => {
    const alone = view([reply('m1', 'lia', 0, undefined)])
    expect(worthFollowing(alone, at(1))).toBe(false)
    expect(worthFollowing(alone, at(2))).toBe(true)
    expect(worthFollowing(view([reply('m1', 'lia', 0, 1)]), at(99))).toBe(false)
    expect(worthFollowing(view([reply('m1', 'lia', 0, 1)], { delegations: [asked('d', 'theo', 'm1', 0)] }), at(1))).toBe(true)
  })
  it('shows who was at it at each moment, two at once included, and the wait for the person', () => {
    const v = view(
      [
        reply('m1', 'lia', 0, 10),
        reply('m2', 'theo', 4, 8, { handed: 'd1' }),
        reply('m3', 'lia', 12, 14, { status: 'waiting_input', questions: [{ question: 'Ok?', kind: 'text' }] })
      ],
      { delegations: [asked('d1', 'theo', 'm1', 4, { state: 'done' })] }
    )
    expect(lanes(v, at(20)).map((l) => [(l.from - at(0)) / MIN, (l.to - at(0)) / MIN, l.agents.join('+'), !!l.you])).toEqual([[0, 4, 'lia', false], [4, 8, 'lia+theo', false], [8, 14, 'lia', false], [14, 20, '', true]])
  })
})
