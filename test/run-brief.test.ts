// A finished reply opens in brief (src/shared/run-brief.ts): what its steps got back stays behind, and
// the closed line reads the same as with the whole steps.
import { describe, expect, it } from 'vitest'
import { BRIEF_CUT, briefSteps } from '../src/shared/run-brief'
import { failedRows, stepsSummary, stepViews } from '../src/shared/step-view'
import type { Message, Step } from '../src/shared/types'

const long = (head: string): string => `${head} ${'x'.repeat(5_000)}`
const steps: Step[] = [
  { id: 's1', label: 'Pensou', status: 'done', note: long('Vou olhar os PRs') },
  { id: 's2', label: 'Rodou', tool: 'bash', status: 'error', input: long('cd /tmp; gh pr list --json number'), error: long('gh: not logged in') },
  { id: 's3', label: 'Rodou', tool: 'bash', status: 'done', input: long('cd /tmp; gh pr list --json number'), output: long('[{"number":1}]'), what: 'Listar os PRs abertos' },
  { id: 's4', label: 'Consultou', tool: 'list_tables', status: 'done', detail: 'Supabase · list_tables', input: long('{"schema":"public"}'), output: '12 linhas' },
  { id: 's5', label: 'Pediu aprovação', status: 'done', approvalId: 'ap1', detail: 'usa STRIPE_API_KEY · curl https://api.stripe.com', keys: ['STRIPE_API_KEY'] },
  { id: 's6', label: 'Aprovado', status: 'done', approvalId: 'ap1', detail: 'Executou.' },
  { id: 's7', label: 'Executou (sempre permitido)', tool: 'gmail_send', status: 'done', detail: 'Gmail · send_message', account: 'p2', input: long('{"to":"ana@example.com"}') },
  { id: 's8', label: 'Abriu a página', tool: 'navegador_abrir', status: 'error', detail: long('https://example.com/a'), error: 'timeout' },
  { id: 's9', label: 'Perguntou a você', status: 'done', card: true },
  { id: 's10', label: 'Respondeu', status: 'done' }
]
const message = (status: 'done' | 'working'): Message =>
  ({ id: 'm1', conversationId: 'c1', author: { kind: 'agent', id: 'a1' }, text: 'Pronto.', at: 0, run: { status, steps, endedAt: 60_000 } }) as unknown as Message

describe('a finished reply in brief', () => {
  const whole = message('done')
  const short = briefSteps(whole)

  it('leaves behind what the steps got back, and cuts what they sent', () => {
    expect(short.run!.brief).toBe(true)
    const kept = short.run!.steps
    expect(kept.some((s) => s.output || s.error || s.note || s.keys)).toBe(false)
    expect(kept.every((s) => (s.input?.length ?? 0) <= BRIEF_CUT && (s.detail?.length ?? 0) <= BRIEF_CUT)).toBe(true)
    expect(JSON.stringify(short).length).toBeLessThan(JSON.stringify(whole).length / 10)
  })

  it('reads the same on the closed line: the summary, the steps, the failures, the approval', () => {
    const before = stepViews(whole.run!.steps)
    const after = stepViews(short.run!.steps)
    expect(stepsSummary(after)).toBe(stepsSummary(before))
    expect(failedRows(after)).toBe(failedRows(before))
    const rows = (views: ReturnType<typeof stepViews>) =>
      views.filter((v) => v.kind === 'step').map((v) => (v.kind === 'step' ? { id: v.id, label: v.label, tag: v.tag?.slice(0, BRIEF_CUT), status: v.status, retried: v.retried, unasked: v.unasked, decision: v.decision } : null))
    // A step's whole detail (a long address) shows only in the open list, which brings it back whole.
    expect(rows(after)).toEqual(rows(before))
    expect(stepsSummary(after)).toContain('gh')
  })

  it('leaves a reply still working whole, and one already in brief as it is', () => {
    const working = message('working')
    expect(briefSteps(working)).toBe(working)
    expect(briefSteps(short)).toBe(short)
  })
})
