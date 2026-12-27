// A piece of work as a person follows it (src/shared/work-view.ts), in the stages its steps say they are in.
import { describe, expect, it } from 'vitest'
import type { Artifact, Delegation, Message, Run, Step } from '../src/shared/types'
import { changesIn, lanes, madeIn, spentOn, timeOf, widths, workView, worthFollowing, type WorkInput } from '../src/shared/work-view'

const MIN = 60_000
const at = (m: number): number => 1_000_000 + m * MIN
const step = (id: string, m: number, s: Partial<Step> = {}): Step => ({ id, label: 'Rodou', tool: 'bash', input: `cmd ${id}`, status: 'done', at: at(m), ms: 1000, ...s })
const reply = (id: string, agent: string, from: number, to: number | undefined, run: Partial<Run> = {}, m: Partial<Message> = {}): Message => ({
  id, conversationId: 'c', author: { kind: 'agent', id: agent }, text: 'x', at: at(from), ...m,
  run: { status: to === undefined ? 'working' : 'done', steps: [step(`${id}s`, from)], job: 'j', ...(to === undefined ? {} : { endedAt: at(to) }), ...run }
})
const asked = (id: string, to: string, by: string, from: number, d: Partial<Delegation> = {}): Delegation => ({ id, from: 'lia', to, conversationId: 'c', rootId: `r-${id}`, originConversationId: 'c', originMessageId: by, requestedBy: 'eu', text: `do ${id}`, state: 'open', createdAt: at(from), ...d })
const view = (replies: Message[], more: Partial<WorkInput> = {}) => workView({ job: 'j', replies, delegations: [], artifacts: [], titleOf: (d) => d.text, waitsOnPerson: (m) => m.run?.status === 'waiting_input', ...more })!

describe('following a piece of work', () => {
  it('a file only read in one stage and written in the next, by something that never names it, is of the next', () => {
    const v = view([reply('m1', 'lia', 0, 9, { steps: [step('a', 1, { stage: 'Entender', input: 'cd loja && grep -n "x => y" locales/pt.json | head -3 2>/dev/null' }), step('b', 5, { stage: 'Escrever os textos', input: "python3 - <<'EOF'\nfor l in ['en', 'pt']: open(f'locales/{l}.json', 'w')\nEOF" })], changes: [{ id: 'p', name: 'loja', whole: true, files: [{ path: 'locales/pt.json', adds: 9, dels: 1, state: 'changed', at: at(5) }] }] })])
    expect(v.stages.map((s) => s.changes.length)).toEqual([0, 1])
  })

  it('a file changed again while testing stays where it was made', () => {
    const file = (o: object) => ({ path: 'src/devin.ts', adds: 9, dels: 0, state: 'new' as const, at: at(6), ...o })
    const v = (o: object) => view([reply('m1', 'lia', 0, 9, { steps: [step('a', 1, { stage: 'Escrever', input: 'cat > src/devin.ts' }), step('b', 5, { stage: 'Testar', input: 'sed -i x src/devin.ts' })], changes: [{ id: 'p', name: 'loja', whole: true, files: [file(o)] }] })]).stages.map((s) => s.changes.length)
    expect([v({}), v({ since: at(1) })]).toEqual([[0, 1], [1, 0]])
  })

  it('its time is the work’s: a wait on the person is told apart, and takes only a slice of the line', () => {
    const v = view([reply('m1', 'lia', 0, 10, { status: 'waiting_input', answeredBy: 'eu', questions: [{ question: 'Qual?', kind: 'single', options: [] }] } as Partial<Run>), reply('m2', 'lia', 173, 179)], { waitsOnPerson: () => false })
    const t = timeOf(v, at(999))
    expect([t.worked / MIN, t.waited / MIN]).toEqual([16, 163])
    const w = widths(v, at(999))
    expect(w.map((x) => +(x.size / MIN).toFixed(2))).toEqual([10, 1.92, 6])
  })

  it('who is on it and in what, while two agents work', () => {
    const v = view(
      [
        reply('m1', 'lia', 0, undefined, { steps: [step('a', 1, { stage: 'Pesquisar' }), step('b', 4, { stage: 'Escrever o código', status: 'running', what: 'Rodar os testes' })] }),
        reply('m2', 'theo', 4, undefined, { handed: 'd1' }, { conversationId: 'dm' })
      ],
      { delegations: [asked('d1', 'theo', 'm1', 4), asked('d2', 'nina', 'm1', 5)] }
    )
    expect(v).toMatchObject({ crew: ['lia', 'theo', 'nina'], state: 'working' })
    expect(v.stages.map((s) => [s.agentId, s.title, s.state, s.rows.length])).toEqual([['lia', 'Pesquisar', 'done', 1], ['lia', 'Escrever o código', 'now', 1], ['theo', 'do d1', 'now', 1], ['nina', 'do d2', 'now', 0]])
    expect(v.stages[1]!.doing).toBe('Rodar os testes')
    expect(v.endedAt).toBeUndefined()
  })

  const times = (v: ReturnType<typeof view>, now = at(99)) => v.stages.map((s) => [s.title, s.spans.map((x) => [(x.from - at(0)) / MIN, x.to === undefined ? 'now' : (x.to - at(0)) / MIN]), spentOn(s, now) / MIN])

  it('a stage begins with its first step and lasts until the next one’s; what says nothing stays where it is', () => {
    const think = (id: string, m: number): Step => ({ id, label: 'Pensou', work: 'think', status: 'done', at: at(m), ms: 1000 })
    const v = view([reply('m1', 'lia', 0, 9, { steps: [think('t', 0), step('a', 1, { stage: 'Entender' }), think('u', 2), step('b', 3), step('c', 4, { stage: 'Fazer a linha' }), step('d', 5, { stage: 'fazer a linha.' }), step('e', 6, { stage: 'Testar' })] })])
    expect(times(v)).toEqual([['Entender', [[0, 4]], 4], ['Fazer a linha', [[4, 6]], 2], ['Testar', [[6, 9]], 3]])
    expect(v.stages.map((s) => s.rows.length)).toEqual([2, 2, 1])
  })

  it('going back to a stage is the same one, and only the time in it counts', () => {
    const v = view([reply('m1', 'lia', 0, 10, { steps: [step('a', 0, { stage: 'Escrever' }), step('b', 3, { stage: 'Testar' }), step('c', 5, { stage: 'Escrever' }), step('d', 6, { stage: 'Testar' })] })])
    expect(times(v)).toEqual([['Escrever', [[0, 3], [5, 6]], 4], ['Testar', [[3, 5], [6, 10]], 6]])
  })

  it('two calls side by side are each in their own, for as long as each one takes', () => {
    const steps = (done: boolean): Step[] => [step('a', 0, { stage: 'Escrever' }), step('t', 2, { stage: 'Testar', ...(done ? { ms: 4 * MIN } : { status: 'running', ms: undefined }) }), step('b', 2, { stage: 'Escrever' })]
    expect(times(view([reply('m1', 'lia', 0, 9, { steps: steps(true) })]))).toEqual([['Escrever', [[0, 9]], 9], ['Testar', [[2, 6]], 4]])
    expect(view([reply('m1', 'lia', 0, undefined, { steps: steps(false) })]).stages.map((s) => s.state)).toEqual(['now', 'now'])
  })

  it('a command that goes on after the reply keeps its stage on, and its whole time is the stage’s', () => {
    const run = (state: 'running' | 'done'): Partial<Run> => ({ steps: [step('a', 0, { stage: 'Escrever' }), step('t', 5, { stage: 'Testar' })], background: [{ id: 'b', what: 'os testes', state, startedAt: at(5), step: 't', ...(state === 'done' ? { endedAt: at(8) } : {}) }] })
    const on = view([reply('m1', 'lia', 0, 6, run('running'))])
    expect(on.stages[1]).toMatchObject({ state: 'now', running: true, doing: 'os testes' })
    const over = view([reply('m1', 'lia', 0, 6, run('done')), reply('m2', 'lia', 8, 9, { steps: [step('c', 8, { stage: 'Testar' })] })])
    expect(times(over)).toEqual([['Escrever', [[0, 5]], 5], ['Testar', [[5, 9]], 4]])
    expect(over.stages[1]).not.toHaveProperty('running')
  })

  it('what the person approved runs in the stage it was asked in, and the wait on them ends with their yes', () => {
    const asks = step('q', 2, { stage: 'Testar', label: 'Pediu aprovação', what: 'Rodar a suíte', approvalId: 'p', work: 'look', tool: undefined })
    const yes = (s: Partial<Step>): Step => step('y', 6, { stage: 'Testar', label: 'Aprovado', approvalId: 'p', input: undefined, ...s })
    const run = (s: Partial<Step>): Message => reply('m1', 'lia', 0, 3, { steps: [step('a', 0, { stage: 'Escrever' }), asks, yes(s)] })
    const on = view([run({ status: 'running', ms: undefined })])
    expect(on.state).toBe('working')
    expect(on.endedAt).toBeUndefined()
    expect(on.stages.find((s) => s.title === 'Testar')).toMatchObject({ state: 'now', doing: 'Rodar a suíte' })
    expect(times(on, at(8))).toEqual([['Escrever', [[0, 2]], 2], ['Testar', [[2, 3], [6, 'now']], 3]])
    const over = view([run({ ms: 4 * MIN }), reply('m2', 'lia', 10, 12, { steps: [step('c', 10, { stage: 'Testar' })] })])
    expect(times(over)).toEqual([['Escrever', [[0, 2]], 2], ['Testar', [[2, 3], [6, 12]], 7]])
  })

  it('with a new name at every step, only so many stages show, and no step nor time is lost', () => {
    const v = view([reply('m1', 'lia', 0, 30, { steps: Array.from({ length: 20 }, (_, i) => step(`s${i}`, i, { stage: `Etapa ${i}` })) })])
    expect(v.stages).toHaveLength(12)
    expect(v.stages.flatMap((s) => s.rows)).toHaveLength(20)
    expect(v.stages.reduce((n, s) => n + spentOn(s, 0), 0)).toBe(30 * MIN)
  })

  it('a stage over two replies is one, and only the last word on a place counts', () => {
    const files = (n: number) => [{ path: 'a.ts', adds: n, dels: 0, state: 'changed' as const }]
    const v = view([
      reply('m1', 'lia', 0, 4, { steps: [step('a', 1, { stage: 'Testar' })], changes: [{ id: 'copy', name: 'loja', whole: true, files: files(1) }] }),
      reply('m2', 'lia', 6, 9, { continues: 'm1', steps: [step('b', 7, { stage: 'Testar' })], changes: [{ id: 'copy', name: 'loja', whole: true, files: files(5) }, { id: 'edits', name: '', files: files(2) }] })
    ])
    expect(times(v)).toEqual([['Testar', [[0, 4], [6, 9]], 7]])
    expect(changesIn(v).map((c) => [c.messageId, c.set.id, c.set.files[0]!.adds])).toEqual([['m2', 'copy', 5], ['m2', 'edits', 2]])
  })

  it('a file is in the stage that wrote it, not in the last one, told as it is now', () => {
    const file = (path: string, m: number, adds = 1) => ({ path, adds, dels: 0, state: 'changed' as const, at: at(m) })
    const steps = [step('r', 0, { stage: 'Entender', input: 'cat src/a.ts', work: 'look' }), step('w', 2, { stage: 'Escrever', input: "cat > src/a.ts <<'E'" }), step('t', 4, { stage: 'Testar', input: 'npm test' }), step('g', 6, { stage: 'Enviar', input: 'git push' })]
    const set = (files: ReturnType<typeof file>[]) => [{ id: 'copy', name: 'loja', whole: true as const, files }]
    const where = (v: ReturnType<typeof view>) => v.stages.map((s) => [s.title, s.changes.flatMap((c) => c.set.mine!.map((p) => `${p} ${c.set.files.find((f) => f.path === p)!.adds}`))])
    // "b.ts" is named by no step: the one on when it was written. "a.ts", written over by a branch looked at and back, stays.
    expect(where(view([reply('m1', 'lia', 0, 7, { steps, changes: set([file('src/a.ts', 4.5), file('src/b.ts', 3)]) })]))).toEqual([['Entender', []], ['Escrever', ['src/a.ts 1', 'src/b.ts 1']], ['Testar', []], ['Enviar', []]])
    const again = view([reply('m1', 'lia', 0, 7, { steps, changes: set([file('src/a.ts', 2)]) }), reply('m2', 'lia', 8, 9, { steps: [step('x', 8, { stage: 'Corrigir', input: 'sed -i s/a/b/ src/c.ts' })], changes: set([file('src/a.ts', 2, 6), file('src/c.ts', 8)]).map((c) => ({ ...c, mine: ['src/c.ts'] })) })])
    expect(where(again)).toEqual([['Entender', []], ['Escrever', ['src/a.ts 6']], ['Testar', []], ['Enviar', []], ['Corrigir', ['src/c.ts 1']]])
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

  it('a reply that only passed work on is no stage, a colleague’s part is one, and pictures go with the stage they were made in', () => {
    const pic = (id: string, m: number): Artifact => ({ id, agentId: 'lia', conversationId: 'c', messageId: 'm3', kind: 'image', name: `${id}.png`, title: id, source: `/${id}.png`, size: 1, createdAt: at(m) })
    const v = view(
      [
        reply('m1', 'nina', 0, 1, { steps: [] }),
        reply('m3', 'lia', 1, 6, { handed: 'd1', steps: [step('r', 1, { stage: 'Rascunho' }), step('f', 3, { stage: 'Final' })] }),
        reply('m4', 'nina', 6, 9, { steps: [step('x', 6, { stage: 'Rever' }), step('y', 8, { stage: 'Publicar' })] })
      ],
      { delegations: [asked('d1', 'lia', 'm1', 1, { state: 'done' })], artifacts: [pic('p1', 2), pic('p2', 5), { ...pic('p3', 7), messageId: 'm4' }, { ...pic('p4', 8.5), messageId: 'm4' }] }
    )
    expect(v.crew).toEqual(['nina', 'lia'])
    expect(v.stages.map((s) => [s.title, s.images])).toEqual([['do d1', ['p1', 'p2']], ['Rever', ['p3']], ['Publicar', ['p4']]])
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
  it('two agents, a second stage after a minute, something left running, or two minutes', () => {
    const alone = view([reply('m1', 'lia', 0, undefined)])
    expect(worthFollowing(alone, at(1))).toBe(false)
    const set = (whole?: true) => ({ changes: [{ id: 'p', name: 'loja', ...(whole ? { whole } : {}), files: [{ path: 'a.ts', adds: 3, dels: 1, state: 'changed' as const }, { path: 'dela.ts', adds: 9, dels: 9, state: 'changed' as const }], mine: ['a.ts'] }] })
    const short = view([reply('m1', 'lia', 0, 0.2, set(true))])
    expect([worthFollowing(short, at(1)), worthFollowing(view([reply('m1', 'lia', 0, 0.2, set())]), at(1))]).toEqual([true, false])
    expect(madeIn(short)).toEqual({ files: 1, adds: 3, dels: 1 })
    expect(worthFollowing(alone, at(2))).toBe(true)
    const staged = view([reply('m1', 'lia', 0, undefined, { steps: [step('a', 0, { stage: 'Ler' }), step('b', 0.5, { stage: 'Escrever' })] })])
    expect([worthFollowing(staged, at(0.9)), worthFollowing(staged, at(1))]).toEqual([false, true])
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
