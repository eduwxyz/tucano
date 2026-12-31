// The page made of the usage data (scripts/lib/usage-report.mjs): the two funnels and the path of an install, from
// events as they leave the app.
import { describe, expect, it } from 'vitest'
// @ts-expect-error a script, with no types of its own
import { fromEvents, fromServer, report } from '../scripts/lib/usage-report.mjs'

const NOON = Date.UTC(2026, 11, 29, 15)
const DAY = 24 * 3_600_000
type Props = Record<string, unknown>
const event = (install: string, name: string, at: number, p: Props = {}): string => JSON.stringify({ type: 'track', payload: { name, properties: { install_id: install, surface: 'desktop', schema: 2, os: 'mac', app_version: '0.9.3', __timestamp: new Date(at).toISOString(), ...p } } })
const said = { kind: 'message', where: 'dm' }
const reply = { origin: 'person', status: 'done', engine: 'codex', model: 'custom', model_name: 'gpt-5.5', duration_ms: 2_000 }
const intro = (id: string): string[] => [event(id, 'onboarding_completed', NOON), event(id, 'person_action', NOON + 1, said)]
const numbers = (lines: string[], without: string[] = []): { first: number[]; making: number[]; html: string } => {
  const { html } = report(fromEvents(lines), { days: 30, without, names: { 'Skills.newSkill': 'Nova </script> skill' } }) as { html: string }
  const data = JSON.parse(/\)\((\{.*\})\)<\/script>/.exec(html)![1]!) as { first: { n: number }[]; making: { n: number }[] }
  return { first: data.first.map((s) => s.n), making: data.making.map((s) => s.n), html }
}

describe('the funnels', () => {
  it('from the introduction to the habit, each step among those of the one before', () => {
    const lines = [
      ...intro('aaaaaaaa-1'),
      ...intro('bbbbbbbb-2'),
      event('bbbbbbbb-2', 'turn_completed', NOON + 2, reply),
      ...intro('cccccccc-3'),
      event('cccccccc-3', 'turn_completed', NOON + 2, reply),
      event('cccccccc-3', 'person_action', NOON + DAY, said),
      ...intro('dddddddd-4'), // came back, though nothing ever answered
      event('dddddddd-4', 'person_action', NOON + DAY, said),
      event('eeeeeeee-5', 'person_action', NOON, said) // no introduction in these days
    ]
    expect(numbers(lines).first).toEqual([4, 2, 1, 1, 0])
    expect(numbers(lines, ['cccccccc']).first).toEqual([3, 1, 0, 0, 0])
  })

  it('of making an agent: a visit each, and not the one the introduction made', () => {
    const at = (session: string, name: string, ms: number, p: Props = {}): string => event('aaaaaaaa-1', name, NOON + ms, { session, ...p })
    const open = { screen: 'agent_new' }
    const lines = [
      at('s1', 'agent_created', 0, { source: 'manual' }),
      at('s1', 'screen_opened', 10, open),
      at('s2', 'screen_opened', 0, open),
      at('s2', 'control_used', 10, { ...open, control: 'Skills.newSkill', how: 'press' }),
      at('s3', 'screen_opened', 0, open),
      at('s3', 'control_used', 10, { ...open, how: 'type' }),
      at('s3', 'agent_created', 20, { source: 'manual' }),
      at('s3', 'agent_first_reply', 30, { status: 'done', since_ms: 10 }),
      at('s4', 'screen_opened', 0, { screen: 'board' })
    ]
    const { making, html } = numbers(lines)
    expect(making).toEqual([3, 2, 1, 1])
    expect(html.match(/<\/script>/g)).toHaveLength(1) // whatever a word holds, it stays data
  })
})

it('only ever asks to read, and leaves out the installs it is told to', async () => {
  const asked: string[] = []
  await fromServer(async (sql: string) => (asked.push(sql), []), { days: 7, without: ['abcdef12'] })
  expect(asked).toHaveLength(2)
  for (const sql of asked) {
    expect(sql).toMatch(/^SELECT /)
    expect(sql).toContain("NOT startsWith(properties['install_id'], 'abcdef12')")
  }
})
