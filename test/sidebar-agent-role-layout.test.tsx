// An agent's role beside its name in the sidebar: next to a long name it went away. The room is shared out by the
// stylesheets, so it needs a browser. Playwright's Chromium when this machine has it, otherwise the Chrome installed; with
// neither, skipped.
import { existsSync, readFileSync } from 'node:fs'

import { parseHTML } from 'linkedom'
import { chromium } from 'playwright'
import type { Browser, Page as View } from 'playwright'
import { act } from 'react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN } from '../src/renderer/src/sidebar-size'
import type { State } from '../src/renderer/src/store'
import { setLang } from '../src/shared/lang'
import type { Agent, Conversation, Message } from '../src/shared/types'

// Where the sidebar is drawn, to be measured in the browser as it comes out.
const dom = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, {
  HTMLElement: dom.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
  Node: dom.Node,
  document: dom.document,
  matchMedia: () => ({
    addEventListener: vi.fn<() => void>(),
    matches: false,
    removeEventListener: vi.fn<() => void>()
  }),
  window: dom.window
})
Object.assign(dom.window, { __TUCANO_WEB__: true, tucano: {} })
vi.mock(import('open-bot-avatar/dom'), () => ({
  mountAvatar: () => ({
    destroy: vi.fn<() => void>(),
    update: vi.fn<() => void>()
  })
}))

let state: State
vi.mock(import('../src/renderer/src/store'), async (original) => ({
  ...(await original()),
  useStore: <T,>(select: (s: State) => T): T => select(state)
}))

const { createRoot } = await import('react-dom/client')
const { Sidebar } = await import('../src/renderer/src/components/Sidebar')
const { getState } = await import('../src/renderer/src/store')

const read = (path: string): Buffer => readFileSync(new URL(`../${path}`, import.meta.url))

// One font in the place of the machine's own, which the app writes with: how much room a word takes is the same everywhere.
const LETTERS = {
  latin: 'U+0000-00FF, U+0131',
  'latin-ext': 'U+0100-0130, U+0132-02BA'
}
const fonts = Object.entries(LETTERS)
  .map(([set, range]) => {
    const file = read(`node_modules/@fontsource-variable/inter/files/inter-${set}-opsz-normal.woff2`)
    return `@font-face { font-family: "Inter Variable"; font-weight: 100 900; unicode-range: ${range};
      src: url(data:font/woff2;base64,${file.toString('base64')}) }`
  })
  .join('\n')
const css = ['styles', 'skins', 'desktop', 'completo'].map((name) => read(`src/renderer/src/${name}.css`).toString('utf-8')).join('\n')

// Playwright's own Chromium, or the Chrome that a CI runner has. With neither, there is nothing to measure.
const launch = async (): Promise<Browser | undefined> => {
  const own = existsSync(chromium.executablePath())
  try {
    return await chromium.launch(own ? {} : { channel: 'chrome' })
  } catch {
    return undefined
  }
}
const browser = await launch()
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 })

let view: View
beforeAll(async () => {
  if (browser) {
    view = await browser.newPage({ viewport: { height: 700, width: 1280 } })
  }
})

afterAll(async () => {
  setLang('en')
  await browser?.close()
})

const NOW = Date.now()

const sidebarOf = async (said: Partial<State>): Promise<string> => {
  setLang('pt')
  const now = getState()
  state = {
    ...now,
    ready: true,
    settings: { ...now.settings, language: 'pt' },
    you: 'ana',
    ...said
  }
  const at = dom.document.querySelector('#root')!
  const root = createRoot(at)
  await act(async () => {
    root.render(<Sidebar />)
  })
  const { innerHTML } = at
  await act(async () => {
    root.unmount()
  })
  return innerHTML
}
const open = async (drawn: string, width: number, density = 'normal'): Promise<void> => {
  await view.setContent(`<!doctype html><html data-skin="desktop" style='--font: "Inter Variable"; --i-display: var(--font)'>
    <style>${fonts}${css} * { animation: none !important }</style>
    <div id="root"><div class="app" data-density="${density}" style="--sidebar-w: ${width}px">${drawn}<main class="main"></main></div></div>`)
  await view.evaluate(async () => {
    await document.fonts.ready
  })
}

const WIDTHS = [SIDEBAR_MIN, SIDEBAR_DEFAULT, SIDEBAR_MAX]

const LONG_AGENT = 'Assistente de Contratos, Licitações e Convênios'
const LONG_ROLE = 'Atendimento e relacionamento com clientes'
// An agent for each: its name and its role.
type Pair = 'alone' | 'both' | 'name' | 'none' | 'role' | 'short'
const PAIRS: [Pair, string, string][] = [
  ['alone', 'Marina Duarte', 'Financeiro'],
  ['both', LONG_AGENT, LONG_ROLE],
  ['name', LONG_AGENT, 'Jurídico'],
  ['none', LONG_AGENT, ''],
  ['role', 'Lia', LONG_ROLE],
  ['short', 'Caio', 'Vendas']
]

// What a row says at its end, for each of the agents to say it.
interface Marks {
  asks?: boolean
  // It ended while the person was elsewhere.
  ended?: boolean
  mac?: boolean
  spent?: boolean
  unread?: number
  works?: boolean
}
const agentsWith = async (marks: Marks, width: number): Promise<void> => {
  const { asks = false, ended = false, mac = false, spent = false, unread = 0, works = false } = marks
  const agents = PAIRS.map(([id, name, role]): Agent => {
    return {
      archived: false,
      color: 'sky',
      computer: false,
      effort: 'low',
      grants: {},
      handle: id,
      id,
      instructions: '',
      limit: 1_000_000,
      memory: 'auto',
      modelId: 'sonnet',
      name,
      role,
      used: 0,
      ...(mac ? { computer: true, computerKind: 'mac' } : {}),
      ...(spent ? { limit: 100, used: 90 } : {})
    }
  })
  const status = ended ? 'done' : asks ? 'waiting_input' : 'working'
  const drawn = await sidebarOf({
    agents,
    conversations: PAIRS.map(([id]): Conversation => ({
      id: `dm-${id}`,
      kind: 'dm',
      members: [id],
      name: id,
      unread
    })),
    inbox: {
      ...getState().inbox,
      questions: asks
        ? PAIRS.map(([id]) => ({
            agentId: id,
            askedTo: 'ana',
            createdAt: NOW,
            deadlineAt: NOW,
            id: `said-${id}`,
            requestedBy: 'ana',
            state: 'open',
            text: ''
          }))
        : []
    },
    messages: Object.fromEntries(
      asks || ended || works
        ? PAIRS.map(([id]): [string, Message[]] => [
            `dm-${id}`,
            [
              {
                at: NOW,
                author: { id, kind: 'agent' },
                conversationId: `dm-${id}`,
                id: `said-${id}`,
                run: { status, steps: [] },
                text: ''
              }
            ]
          ])
        : []
    ),
    people: [{ about: '', id: 'ana', name: 'Ana', role: 'owner' }]
  })
  await open(drawn, width)
}

interface Words {
  // Not all of it fits, and it ends in an ellipsis.
  cut: boolean
  left: number
  right: number
  width: number
}
interface AgentRow {
  // Where all it holds has to end.
  end: number
  // Where its words may begin, after its picture, and have to end (`to`): at the first mark, or at the row's end.
  from: number
  gap: number
  height: number
  // Where each mark begins and ends, from the left.
  marks: number[][]
  name: Words
  role: Words
  to: number
}
// The browser runs it.
const agentMeasured = (row: Element): AgentRow => {
  const wordsOf = (part: string): Words => {
    const box = row.querySelector(part)!
    const { left, right, width } = box.getBoundingClientRect()
    const el = box.firstElementChild ?? box
    return {
      cut: el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis',
      left,
      right,
      width
    }
  }
  const { columnGap, paddingRight } = getComputedStyle(row)
  const gap = Number(columnGap.replace('px', ''))
  const edge = row.getBoundingClientRect()
  const end = edge.right - Number(paddingRight.replace('px', ''))
  const marks = [...row.querySelectorAll('.dot, .waiting-pill, .working-dots, .badge')].map((mark) => {
    const { left, right } = mark.getBoundingClientRect()
    return [left, right]
  })
  return {
    end,
    from: row.querySelector('.avatar')!.getBoundingClientRect().right + gap,
    gap,
    height: edge.height,
    marks,
    name: wordsOf('.nav-item__label'),
    role: wordsOf('.nav-item__role'),
    to: marks[0] ? marks[0][0]! - gap : end
  }
}
// The rows, each measured with the mouse on it when `mouse`: the gear comes, and the row gives it room.
const agentRows = async (mouse = false): Promise<Record<Pair, AgentRow>> => {
  await view.mouse.move(1000, 600)
  const row = async (which: Pair): Promise<AgentRow> => {
    const at = view.locator('.agent-row').nth(PAIRS.findIndex(([id]) => id === which))
    if (mouse) {
      await at.hover()
    }
    return await at.locator('.nav-item').evaluate(agentMeasured)
  }
  // One at a time: there is one mouse.
  return {
    alone: await row('alone'),
    both: await row('both'),
    name: await row('name'),
    none: await row('none'),
    role: await row('role'),
    short: await row('short')
  }
}

// What the row says at its end, and in how many marks.
const MARKS: [string, Marks, number][] = [
  ['nothing else', {}, 0],
  ['3 unread', { unread: 3 }, 1],
  ['the working dots', { works: true }, 1],
  ['a question', { asks: true }, 1],
  ['a computer and 3 unread', { mac: true, unread: 3 }, 1],
  ['a question, a limit near and 3 unread', { asks: true, spent: true, unread: 3 }, 3]
]
// The widest bar has room for a long name and a role.
const TIGHT = [SIDEBAR_MIN, SIDEBAR_DEFAULT]

describe.skipIf(!browser)("an agent's role in the sidebar", () => {
  it.each(TIGHT.flatMap((width) => MARKS.map(([said, marks, count]) => [width, said, marks, count] as const)))(
    'at %i, with %s, is in sight beside a long name, which has most of the room',
    async (width, _said, marks, count) => {
      await agentsWith(marks, width)
      const { both, name, none } = await agentRows()
      expect(none.marks).toHaveLength(count)
      for (const row of [both, name]) {
        const { from, gap, name: called, role, to } = row
        expect(called.cut).toBeTruthy()
        expect(called.width).toBeGreaterThan(role.width)
        // There is room for the two, but with three marks in the narrowest bar: what is left there is the name's.
        expect(role.width).toBeGreaterThanOrEqual(count > 1 && width === SIDEBAR_MIN ? 0 : 20)
        expect(role.width === 0 || called.width > 35).toBeTruthy()
        // One after the other, up to the first mark, and the marks where they are with no role to give room to.
        expect(called.left).toBeCloseTo(from, 1)
        expect(role.left - called.right).toBeCloseTo(gap, 1)
        expect(role.right).toBeCloseTo(to, 1)
        expect(row.marks).toStrictEqual(none.marks)
      }
      // However much it has to say.
      expect(both.role.cut).toBeTruthy()
      expect(both.role.width).toBeLessThan((both.to - both.from) * 0.4)
    }
  )

  it.each(WIDTHS)('at %i, takes what a short name leaves, as far as the row goes', async (width) => {
    await agentsWith({}, width)
    const { role, short } = await agentRows()
    expect([short.name.cut, short.role.cut]).toStrictEqual([false, false])
    expect(role.name.cut).toBeFalsy()
    for (const { from, gap, name: called, role: said, to } of [role, short]) {
      expect(called.left).toBeCloseTo(from, 1)
      expect(said.left - called.right).toBeCloseTo(gap, 1)
      expect(said.right).toBeCloseTo(to, 1)
    }
  })

  it.each(TIGHT)('at %i, gives way to the name when there is none', async (width) => {
    await agentsWith({}, width)
    const { none } = await agentRows()
    expect(none.name.cut).toBeTruthy()
    expect(none.role.width).toBe(0)
    expect(none.name.right).toBeCloseTo(none.to - none.gap, 1)
  })

  it.each(TIGHT.flatMap((width) => MARKS.map((m) => [width, ...m] as const)))('at %i, with %s, pushes nothing out as the mouse brings the gear', async (width, _said, marks) => {
    await agentsWith(marks, width)
    const rows = await agentRows(true)
    for (const { end, marks: at, name, role } of Object.values(rows)) {
      const last = at.at(-1)?.[1] ?? role.right
      expect(last).toBeLessThan(end + 0.1)
      expect(role.right).toBeLessThan((at[0]?.[0] ?? end) + 0.1)
      expect(name.right).toBeLessThan(role.left + 0.1)
    }
    for (const { name, role } of [rows.both, rows.name]) {
      expect(role.width === 0 || name.width > 35).toBeTruthy()
    }
  })

  it('never cuts a short name that fits, in the narrowest bar', async () => {
    await agentsWith({ unread: 3, works: true }, SIDEBAR_MIN)
    const { short } = await agentRows()
    expect([short.name.cut, short.role.cut]).toStrictEqual([false, true])
    expect(short.role.right).toBeCloseTo(short.to, 1)
  })

  it('shares the narrowest bar with a name that would fit alone, and both are whole in the usual one', async () => {
    await agentsWith({}, SIDEBAR_MIN)
    const narrow = await agentRows()
    expect([narrow.alone.name.cut, narrow.alone.role.cut]).toStrictEqual([true, true])
    expect(narrow.alone.role.width).toBeGreaterThan(20)
    expect(narrow.alone.name.width).toBeGreaterThan(narrow.alone.role.width)
    await agentsWith({}, SIDEBAR_DEFAULT)
    const { alone } = await agentRows()
    expect([alone.name.cut, alone.role.cut]).toStrictEqual([false, false])
  })

  it('is whole at the usual width, beside a long name and what is unread', async () => {
    await agentsWith({ unread: 3 }, SIDEBAR_DEFAULT)
    const { name } = await agentRows()
    expect([name.name.cut, name.role.cut]).toStrictEqual([true, false])
  })

  it.each(TIGHT)("at %i, is within the mouse's reach, which says all of it", async (width) => {
    await agentsWith({ unread: 3 }, width)
    const at = PAIRS.findIndex(([id]) => id === 'both')
    const row = view.locator('.agent-row').nth(at)
    // The gear comes with the mouse, and the role makes room for it.
    await row.hover()
    const { x, y, height, width: wide } = (await row.locator('.nav-item__role').boundingBox())!
    await view.mouse.move(x + wide / 2, y + height / 2)
    const said = await view.evaluate(() => [...document.querySelectorAll('[title]:hover')].at(-1)?.getAttribute('title'))
    expect(said).toBe(LONG_ROLE)
  })

  it('is said once by a screen reader, however little of it shows', async () => {
    await agentsWith({}, SIDEBAR_MIN)
    const said = await view.getByRole('button', { name: LONG_ROLE }).filter({ hasText: LONG_AGENT }).ariaSnapshot()
    expect(said.split(`${LONG_AGENT} ${LONG_ROLE}`)).toHaveLength(2)
    expect(said.split(LONG_ROLE)).toHaveLength(2)
  })

  it.each(TIGHT)('at %i, leaves its place to what says that the work ended, which is whole', async (width) => {
    await agentsWith({ ended: true, unread: 1 }, width)
    const said = view.locator('.agent-row .nav-item__ended')
    await expect(said.count()).resolves.toBe(PAIRS.length)
    const words = await said.evaluateAll((all) =>
      all.map((el) => [el.textContent, el.scrollWidth > el.clientWidth, el.getBoundingClientRect().right <= el.closest('.nav-item')!.getBoundingClientRect().right])
    )
    expect(new Set(words.map(String))).toStrictEqual(new Set([String(['terminou', false, true])]))
  })

  it('says all of a name too long to fit, under the mouse', async () => {
    await agentsWith({}, SIDEBAR_MIN)
    const names = await view.locator('.agent-row .nav-item__label').evaluateAll((all) => all.map((el) => el.getAttribute('title')))
    expect(names).toStrictEqual(PAIRS.map(([, name]) => name))
  })

  it('takes no more height', async () => {
    await agentsWith({ unread: 3 }, SIDEBAR_MIN)
    const rows = Object.values(await agentRows())
    expect(new Set(rows.map(({ height }) => height))).toStrictEqual(new Set([rows[0]!.height]))
    expect(rows[0]!.height).toBe(44)
  })
})
