// Every time Leve shows follows the clock picked in Settings: the done rows, the time ago, the
// routine agenda's Portuguese hour and the day line. The two done lists also share one time column
// per list, sized to the widest label, so a 12-hour time stays whole when the window is narrow.
import { existsSync, readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { chromium } from 'playwright'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Message, Person, Run } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const { getState } = await import('../src/renderer/src/store')
const { Home } = await import('../src/renderer/src/components/leve/Home')
const { Done } = await import('../src/renderer/src/components/leve/Done')
const { hours } = await import('../src/renderer/src/components/leve/Done')
const { when } = await import('../src/renderer/src/components/leve/Routine')
const { ago, clock } = await import('../src/renderer/src/components/leve/leve-data')
const { setClock } = await import('../src/shared/clock')
const { setLang } = await import('../src/shared/lang')

const NOW = new Date(2026, 10, 12, 16, 0).getTime() // Thursday, 16:00
const AT = new Date(2026, 10, 12, 15, 5).getTime() // the 15:05 the person sees as 3:05 PM
const TOMORROW = AT + 24 * 3_600_000
const agent: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false } as Agent
const person: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const run: Run = { status: 'done', steps: [], endedAt: AT } as Run
const messages: Record<string, Message[]> = {
  c1: [
    { id: 'p1', conversationId: 'c1', author: { kind: 'person', id: 'ana' }, text: 'Faz isso', at: AT - 60_000 },
    { id: 'm1', conversationId: 'c1', author: { kind: 'agent', id: 'a1' }, text: 'Separei os e-mails da semana e organizei a pasta de documentos.', at: AT, run }
  ]
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterAll(() => vi.useRealTimers())
beforeEach(() => {
  fake = {
    ...getState(), ready: true, agents: [agent], people: [person], you: 'ana',
    me: { ...getState().me, name: 'Ana' }, messages,
    conversations: [{ id: 'c1', kind: 'dm', name: 'a1', members: ['a1', 'ana'] }],
    approvals: [], inbox: { approvals: [], questions: [] }
  } as State
})

describe('every time Leve draws reads the clock the person picked', () => {
  it('reads 15:05 on a 24-hour clock and 3:05 PM on a 12-hour one', () => {
    setLang('en')
    setClock('24')
    expect(clock(AT)).toBe('15:05')
    setClock('12')
    expect(clock(AT)).toBe('3:05 PM')
  })

  it('carries the same shape into the day line and a time ago', () => {
    setLang('pt')
    setClock('24')
    expect(when(AT, NOW)).toBe('hoje, 15:05')
    expect(ago(AT, TOMORROW)).toBe('ontem, 15:05')
    setClock('12')
    expect(when(AT, NOW)).toBe('hoje, 3:05 PM')
    expect(ago(AT, TOMORROW)).toBe('ontem, 3:05 PM')
  })

  it('drops the Portuguese 7h hour from the routine agenda', () => {
    setLang('pt')
    setClock('24')
    expect(hours(AT)).toBe('15:05')
    setClock('12')
    expect(hours(AT)).toBe('3:05 PM')
  })

  for (const [setting, label] of [['24', '15:05'], ['12', '3:05 PM']] as const) {
    it(`shows ${label} in Done today and What was done on the ${setting}-hour clock`, () => {
      setLang('en')
      setClock(setting)
      const home = renderToStaticMarkup(<Home />)
      const done = renderToStaticMarkup(<Done tab="feito" />)
      const row = `<span class="lv-done__at">${label}</span>`
      expect(home).toContain(row)
      expect(done).toContain(row)
      expect(home).toContain('lv-list lv-list--done')
      expect(done).toContain('lv-list lv-list--done')
    })
  }
})

const CSS = readFileSync(new URL('../src/renderer/src/leve.css', import.meta.url), 'utf8')
// One list, two rows with different labels: the second is the longest a 12-hour clock can draw.
const row = (at: string): string => `<div class="lv-done">
  <span class="lv-done__at">${at}</span>
  <span class="lv-done__rest">
    <span class="lv-done__text"><strong>Lia</strong> Separei os e-mails da semana e organizei a pasta de documentos para a reunião de amanhã.</span>
    <button class="lv-btn lv-btn--small" type="button">See</button>
  </span>
</div>`
const markup = (): string => `<style>${CSS}</style>
  <div class="lv-page" style="width: 420px">
    <div class="lv-list lv-list--done">${row('3:05 PM')}${row('12:00 PM')}</div>
  </div>`

it.skipIf(!existsSync(chromium.executablePath()))('shares one time width per list and never scrolls sideways at 420 px', async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.setViewportSize({ width: 620, height: 800 })
    await page.setContent(markup())
    const read = await page.evaluate(() => {
      const times = [...document.querySelectorAll('.lv-done__at')]
      const ink = (el: Element): number => {
        const range = document.createRange()
        range.selectNodeContents(el)
        return [...range.getClientRects()].length
      }
      const list = document.querySelector('.lv-list') as HTMLElement
      const text = document.querySelector('.lv-done__text') as HTMLElement
      return {
        widths: times.map((el) => Math.round(el.getBoundingClientRect().width)),
        inkLines: times.map(ink),
        textLines: ink(text),
        listOverflow: list.scrollWidth - list.clientWidth,
        pageOverflow: (document.querySelector('.lv-page') as HTMLElement).scrollWidth - (document.querySelector('.lv-page') as HTMLElement).clientWidth,
        font: getComputedStyle(times[0]!).fontSize
      }
    })
    expect(read.widths[0]).toBe(read.widths[1])
    expect(read.inkLines).toEqual([1, 1])
    expect(read.textLines).toBeGreaterThan(1)
    expect(read.listOverflow).toBe(0)
    expect(read.pageOverflow).toBe(0)
    expect(read.font).toBe('13px')
  } finally {
    await browser.close()
  }
})
