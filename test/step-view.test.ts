import { describe, expect, it } from 'vitest'
import { doingNow, doingNowText, failedRows, lastSaid, programOf, recentRows, stepsSummary, stepViews, countedOutput, type StepRowView } from '../src/shared/step-view'
import type { Step } from '../src/shared/types'

let n = 0
const step = (s: Partial<Step>): Step => ({ id: `s${++n}`, label: 'Rodou', status: 'done', ...s })
const rows = (steps: Step[]): StepRowView[] => stepViews(steps).filter((v): v is StepRowView => v.kind === 'step')

describe('the steps a reply shows', () => {
  it('leaves out each time the model thought and the reply itself, keeping what it said', () => {
    const views = stepViews([
      step({ label: 'Pensou', detail: 'Claude Code · Opus', ms: 1500 }),
      step({ label: 'Rodou', tool: 'bash', input: 'gh pr list -R x/y --state open' }),
      step({ label: 'Pensou', detail: 'Claude Code · Opus', note: 'Já tenho a lista. Agora os checks.' }),
      step({ label: 'Rodou', tool: 'bash', input: 'gh pr view 7 --json statusCheckRollup' }),
      step({ label: 'Respondeu', detail: 'Claude Code · Opus' })
    ])
    expect(views.map((v) => v.kind)).toEqual(['step', 'say', 'step'])
    expect(lastSaid(views)).toBe('Já tenho a lista. Agora os checks.')
  })

  it('names a command by what the agent said it does, and shows the program beside it', () => {
    const [described, bare] = rows([
      step({ label: 'Rodou', tool: 'bash', what: 'Listar os PRs abertos', input: 'cd /tmp; gh pr list -R x/y' }),
      step({ label: 'Rodou', tool: 'bash', input: 'for n in 1 2; do gh pr view $n; done' })
    ])
    expect(described).toMatchObject({ label: 'Listar os PRs abertos', tag: 'gh pr list' })
    expect(bare).toMatchObject({ label: 'Rodou', tag: 'gh pr view' })
  })

  it('finds the program past cd, variables and loops', () => {
    expect(programOf('cd /tmp; FOO=1 git log --oneline -5')).toBe('git log')
    expect(programOf('curl -sS -G -u "$KEY:" https://api.stripe.com/v1/x')).toBe('curl')
    expect(programOf('cd /tmp; id=$(gh run list --limit 1)')).toBe('gh run list')
    expect(programOf('mkdir -p ~/.tmp 2>/dev/null; D=$(mktemp -d); gh pr list -R x/y --json number')).toBe('gh pr list')
  })

  it('takes the rule that let a change through out of its name', () => {
    const [old, now] = rows([
      step({ label: 'Executou (sempre permitido)', detail: 'GitHub · create_comment', tool: 'create_comment' }),
      step({ label: 'Executou', detail: 'GitHub · close_issue', tool: 'close_issue', unasked: 'autonomy' })
    ])
    expect(old).toMatchObject({ label: 'Executou', unasked: 'always' })
    expect(now).toMatchObject({ label: 'Executou', unasked: 'autonomy' })
  })

  it('puts how an approval was decided on the step that asked it', () => {
    const views = rows([
      step({ label: 'Pediu aprovação', detail: 'usa STRIPE_API_KEY · curl -sS https://api.stripe.com/v1/subscriptions', approvalId: 'a1' }),
      step({ label: 'Aprovado', detail: 'Executou.', approvalId: 'a1' })
    ])
    expect(views).toHaveLength(1)
    expect(views[0]).toMatchObject({ tag: 'curl', decision: { state: 'approved', outcome: 'Executou.', approvalId: 'a1' } })
  })

  it('pairs an approval saved before steps carried its id', () => {
    const views = rows([step({ label: 'Pediu aprovação', detail: 'Supabase · execute_sql' }), step({ label: 'Recusado', detail: 'Recusado.', status: 'error' })])
    expect(views).toHaveLength(1)
    expect(views[0]!.decision?.state).toBe('refused')
    expect(views[0]!.status).toBe('done')
  })

  it('makes a call the agent got right on its next try one row, not a failure', () => {
    const views = stepViews([
      step({ label: 'Chamada sem parâmetro', detail: 'supabase__list_tables', tool: 'supabase__list_tables', status: 'error', error: 'missing project_id' }),
      step({ label: 'Consultou', detail: 'Supabase · list_tables', tool: 'list_tables' })
    ])
    expect(views).toHaveLength(1)
    expect((views[0] as StepRowView).retried).toBe(1)
    expect(failedRows(views)).toBe(0)
  })

  it('joins a failed command only with the same program working after it', () => {
    const fixed = rows([
      step({ label: 'Rodou', tool: 'bash', input: 'npm test', status: 'error', error: 'exit code 1' }),
      step({ label: 'Rodou', tool: 'bash', input: 'gh pr list' }),
      step({ label: 'Rodou', tool: 'bash', input: 'npm test -- --run' })
    ])
    expect(fixed.map((r) => [r.tag, r.retried])).toEqual([['gh pr list', 0], ['npm test', 1]])
    const other = stepViews([step({ label: 'Rodou', tool: 'bash', input: 'npm test', status: 'error' }), step({ label: 'Rodou', tool: 'bash', input: 'gh pr list' })])
    expect(failedRows(other)).toBe(1)
  })

  it('keeps a failure nobody got past', () => {
    const views = stepViews([step({ label: 'Consultou', detail: 'Supabase · list_tables', tool: 'list_tables', status: 'error' })])
    expect(failedRows(views)).toBe(1)
  })

  it('leaves to their cards the steps that only say a card exists', () => {
    const views = stepViews([
      step({ label: 'Guardou na memória', detail: 'A assinatura conta no MRR.' }),
      step({ label: 'Pediu a Produto', detail: 'DM · levantar a fila' }),
      step({ label: 'Perguntou a você', detail: 'Conta como cliente?', card: true }),
      step({ label: 'Leu a skill', detail: 'fila-do-github' })
    ])
    expect(views.map((v) => (v.kind === 'step' ? v.label : v.text))).toEqual(['Leu a skill'])
  })

  it('sums up what a finished reply touched, by tool', () => {
    const views = stepViews([
      step({ label: 'Leu a skill', detail: 'fila-do-github' }),
      ...Array.from({ length: 3 }, () => step({ label: 'Rodou', tool: 'bash', input: 'gh pr list' })),
      step({ label: 'Consultou', detail: 'Supabase · list_tables', tool: 'list_tables' }),
      step({ label: 'Consultou', detail: 'Supabase · execute_sql', tool: 'execute_sql' }),
      step({ label: 'Executou', detail: 'GitHub · create_comment', tool: 'create_comment' })
    ])
    expect(stepsSummary(views)).toBe('1 ação no GitHub · 3 comandos gh · 2 consultas no Supabase · …')
  })

  it('reads the last few things it did, the same one again as one line', () => {
    const views = stepViews([
      step({ label: 'Leu a skill', detail: 'fila' }),
      step({ label: 'Rodou', tool: 'bash', input: 'gh pr list' }),
      step({ label: 'Rodou', tool: 'bash', input: 'gh pr list --limit 200' }),
      step({ label: 'Rodou', tool: 'bash', input: 'gh pr view 1', status: 'running' })
    ])
    expect(recentRows(views).map((r) => [r.row.label, r.times])).toEqual([
      ['Leu a skill', 1],
      ['Rodou', 2]
    ])
  })

  it('says what it is doing now in words, and nothing while it only thinks', () => {
    expect(doingNowText([step({ label: 'Rodou', tool: 'bash', input: 'gh run view 1 --log-failed', status: 'running' })])).toBe('Rodou gh run view')
    expect(doingNowText([step({ label: 'Rodou', tool: 'bash', what: 'Ler o log do CI', input: 'gh run view 1', status: 'running' })])).toBe('Ler o log do CI')
    expect(doingNow([step({ label: 'Pensando', status: 'running' })])).toBeUndefined()
  })

  it('shows a result beside the name only when it is a count', () => {
    expect(countedOutput('120 linhas')).toBe(true)
    expect(countedOutput('3 itens (cortado)')).toBe(true)
    expect(countedOutput('45 linhas de texto')).toBe(false)
    expect(countedOutput('{"projects":[{"id":"x"')).toBe(false)
  })
})
