// The weeks of Leve's "What was done" go by the calendar, also when the clocks
// change and one of their days has 23 or 25 hours: the routines' week, day by
// day and going from one week to another, and the bars of the last five.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { State } from '../src/renderer/src/store'
import { L, setLang } from '../src/shared/lang'
import type { Agent, Message, Person, Routine } from '../src/shared/types'

const { document, window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, {
  document,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({
    addEventListener: vi.fn<() => void>(),
    matches: false,
    removeEventListener: vi.fn<() => void>()
  }),
  Node: window.Node,
  window
})

let fake: State
vi.mock(import('../src/renderer/src/store'), async (original) => ({
  ...(await original<typeof import('../src/renderer/src/store')>()),
  useStore: <T,>(select: (s: State) => T): T => select(fake)
}))
const { getState } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { Done } = await import('../src/renderer/src/components/leve/Done')

const HOUR = 3_600_000
const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone
const LIA: Agent = {
  archived: false,
  color: 'sky',
  computer: false,
  effort: 'low',
  grants: {},
  handle: 'lia',
  id: 'lia',
  instructions: '',
  limit: 1_000_000,
  memory: 'auto',
  modelId: 'sonnet',
  name: 'Lia',
  role: '',
  used: 0
}
const ANA: Person = { about: '', id: 'ana', name: 'Ana', role: 'owner' }
// One routine for each day of the week, by the name of its day.
const DAYS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']
const ROUTINES: Routine[] = DAYS.map((name, i) => ({
  agentId: 'lia',
  conversationId: 'g',
  createdAt: 0,
  enabled: true,
  id: name,
  name,
  prompt: 'Me dá um resumo.',
  schedule: { days: [(i + 1) % 7], time: '09:00' }
}))

let root: Root
const doing = async (work: () => void): Promise<void> => {
  await act(async () => {
    work()
    await Promise.resolve()
  })
}
const open = async (tab: 'feito' | 'rotinas', now: number, messages: Message[]): Promise<void> => {
  vi.setSystemTime(now)
  fake = {
    ...getState(),
    agents: [LIA],
    messages: { g: messages },
    people: [ANA],
    ready: true,
    routines: ROUTINES,
    you: 'ana'
  }
  await doing(() => {
    root.render(<Done tab={tab} />)
  })
}
const goTo = async (label: string): Promise<void> => {
  await doing(() => {
    document.querySelector(`button[aria-label="${label}"]`)!.dispatchEvent(new window.Event('click', { bubbles: true }))
  })
}
const texts = (selector: string): string[] => [...document.querySelectorAll(selector)].map((el) => el.textContent.trim())
// The routines of the week, each in the column it is drawn in.
const columns = (): string[] => {
  const out = DAYS.map(() => '')
  for (const block of document.querySelectorAll('.lv-block')) {
    const column = /--d:\s*(?<day>-?\d+)/u.exec(block.getAttribute('style')!)
    out[Number(column!.groups!.day)] += block.querySelector('.lv-block__name')!.textContent
  }
  return out
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  setLang('pt')
  root = createRoot(document.querySelector('#root')!)
})
// The zone is named, not deleted: on Windows, Node keeps the last one when TZ goes away.
afterEach(async () => {
  await doing(() => {
    root.unmount()
  })
  vi.useRealTimers()
  process.env['TZ'] = zone
})

// `monday`: of the week that has the day of the change.
describe.each([
  { change: 8, hours: 23, monday: 2, month: 2, tz: 'America/New_York' },
  { change: 29, hours: 23, monday: 23, month: 2, tz: 'Europe/Lisbon' },
  { change: 24, hours: 23, monday: 20, month: 3, tz: 'Africa/Cairo' },
  { change: 25, hours: 25, monday: 19, month: 9, tz: 'Europe/Lisbon' },
  { change: 32, hours: 25, monday: 26, month: 9, tz: 'America/New_York' },
  // Here the day of the change begins at 1:00.
  { change: 37, hours: 23, monday: 31, month: 7, tz: 'America/Santiago' },
  { change: 29, hours: 25, monday: 26, month: 9, tz: 'Africa/Cairo' }
])('with a day of $hours hours in $tz', ({ change, hours, monday, month, tz }) => {
  // `day`: counted from that Monday.
  const at = (day: number, hour = 0, minute = 0): number => new Date(2026, month, monday + day, hour, minute).getTime()
  const ran = (day: number): Message => ({
    at: at(day, 9),
    author: { id: DAYS[(day + 70) % 7]!, kind: 'routine' },
    conversationId: 'g',
    id: `r${day}`,
    text: 'Me dá um resumo.'
  })
  const headings = (week: number): string[] => DAYS.map((name, i) => `${name} ${new Date(at(week * 7 + i)).getDate()}`)
  const range = (week: number): string => {
    const last = new Date(at(week * 7 + 6))
    return `${new Date(at(week * 7)).getDate()} a ${last.getDate()} de ${last.toLocaleDateString('pt-BR', { month: 'long' })}`
  }

  beforeEach(() => {
    process.env['TZ'] = tz
  })

  // Without the change of the clocks, the rest would prove nothing.
  it('has that day in the week', () => {
    const day = change - monday
    expect(day).toBeLessThan(7)
    expect((at(day + 1) - at(day)) / HOUR).toBe(hours)
  })

  it.each([
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 0],
    [1, -1]
  ])('keeps each routine on its day, from week %i to week %i', async (from, to) => {
    // Wednesday, at noon.
    const now = at(from * 7 + 2, 12)
    const past = Array.from({ length: 28 }, (_, i) => ran(i - 14))
    await open(
      'rotinas',
      now,
      past.filter((m) => m.at < now)
    )
    const step = to < from ? 'previousWeek' : 'nextWeek'
    for (let i = 0; i < Math.abs(to - from); i += 1) {
      await goTo(L(`ui.leve.done.${step}`))
    }

    expect(texts('.lv-agenda__days span:not(:empty)')).toStrictEqual(headings(to))
    expect(texts('.lv-weekbar__range')).toStrictEqual([range(to)])
    expect(columns()).toStrictEqual(DAYS)
  })

  it.each([0, 1, 2, 3, 4, 5, 6])('marks today, %i days on', async (day) => {
    await open('rotinas', at(day, 12), [])

    expect(texts('.lv-agenda__days .is-today')).toStrictEqual([headings(0)[day]])
    expect(document.querySelector('.lv-agenda__today')!.getAttribute('style')).toMatch(new RegExp(`--d:\\s*${day}\\b`, 'u'))
  })

  it.each([0, 1, 2, 3, 4])('keeps what was done in its week, %i weeks on', async (week) => {
    // In each week, one thing right after it began and one late on its last day.
    const weeks = [4, 3, 2, 1, 0].map((ago) => week - ago)
    const done = weeks.flatMap((w) => [at(w * 7, 0, 10), at(w * 7 + 6, 22, 50)])
    await open(
      'feito',
      at(week * 7 + 6, 22, 55),
      done.map((t) => ({
        at: t,
        author: { id: 'lia', kind: 'agent' },
        conversationId: 'g',
        id: `m${t}`,
        run: { endedAt: t, status: 'done', steps: [] },
        text: 'Feito.'
      }))
    )

    expect(texts('.lv-weeks__label')).toStrictEqual([
      ...weeks.slice(0, 4).map((w) => {
        const first = new Date(at(w * 7))
        return `${first.getDate()}/${first.getMonth() + 1}`
      }),
      L('ui.leve.done.this')
    ])
    // Two things in each: every bar is as tall as the tallest.
    expect([...document.querySelectorAll('.lv-weeks__stack')].map((bar) => /height:\s*(?<tall>[\d.]+)%/u.exec(bar.innerHTML)?.groups?.tall)).toStrictEqual(['100', '100', '100', '100', '100'])
    expect(texts('.lv-good')).toStrictEqual([L('ui.leve.done.okThingsDone', { ok: 2 })])
  })
})
