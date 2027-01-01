// The wiki when the server doesn't answer, or says why it can't (src/renderer/src/components/Wiki.tsx): each screen says so
// where it would be and asks again there, what was already there stays, and the editor never opens over a page it didn't read.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { L, setLang } from '../src/shared/lang'
import type { State, View, WikiChange, WikiPage, WikiReview, WikiSource, WikiVersion } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, {
  window,
  document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  requestAnimationFrame: () => 0,
  cancelAnimationFrame() {},
  ResizeObserver: class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
})
Object.assign(window, { tucano: {}, innerWidth: 1000, innerHeight: 700 })
Object.assign(window.HTMLElement.prototype, { getBoundingClientRect: () => ({ left: 0, top: 300, width: 90, height: 20, right: 90, bottom: 320 }) })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), navigate: vi.fn() }
})
const answers: Record<string, (params?: any) => Promise<unknown>> = {}
vi.mock('../src/renderer/src/rpc', async (original) => ({ ...(await original<typeof import('../src/renderer/src/rpc')>()), call: (method: string, params?: unknown) => answers[method]!(params) }))
const { RpcRejection } = await import('../src/renderer/src/rpc')
const { getState, navigate } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { WikiView } = await import('../src/renderer/src/components/Wiki')

const page: WikiPage = {
  title: 'Prices',
  kind: 'Topic',
  summary: 'What each plan costs.',
  updatedAt: 1,
  updatedBy: 'me',
  file: 'Prices.md',
  body: 'The yearly plan costs ten. See [[Coupons]].',
  hash: 'h1',
  meta: {},
  links: ['Coupons'],
  backlinks: [],
  missing: []
}
const wiki = {
  dir: '/w',
  kinds: ['Topic'],
  log: [],
  pending: 0,
  findings: 0,
  server: true,
  recent: [],
  sources: 3,
  pages: ['Prices', 'Coupons'].map((title) => ({ title, kind: 'Topic', summary: '', updatedAt: 1, updatedBy: 'me' })),
  graph: { nodes: ['Prices', 'Coupons'].map((title) => ({ title, kind: 'Topic', links: 1 })), edges: [['Prices', 'Coupons']] }
}
const source = { id: 's1', title: 'Price list', kind: 'file', file: 's1.md', addedAt: 1, status: 'done', origin: {}, text: 'Ten a year.' } as unknown as WikiSource & { text: string }
const change: WikiChange = { id: 'c1', at: 1, by: 'auto', state: 'pending', ops: [{ op: 'append', page: 'Prices', text: '- a new plan' }], reason: 'The price went up.' }
const version: WikiVersion = { id: 7, title: 'Prices', at: 1, by: 'me', action: 'create', before: null, after: 'The first text.', reason: 'Told in a meeting' }

const came = (): void =>
  void Object.assign(answers, {
    wiki: async () => wiki,
    wikiPage: async () => page,
    wikiHistory: async () => [version],
    wikiSource: async () => source,
    wikiSources: async () => [source],
    wikiChanges: async ({ state }: { state: string }) => (state === 'pending' ? [change] : []),
    wikiReview: async () => ({ findings: [], running: false }) as WikiReview,
    wikiSchema: async () => 'Every page starts with one sentence.'
  })
const lost = async (): Promise<never> => Promise.reject(new Error(L('ui.rpc.noConfirmation')))
const refused = async (): Promise<never> => Promise.reject(new RpcRejection('The wiki is being moved.'))

let root: Root
let rev = 0
const settle = (): Promise<void> => act(async () => new Promise((r) => setTimeout(r, 0)))
const show = async (view: Omit<Extract<View, { kind: 'wiki' }>, 'kind'>): Promise<void> => {
  fake = { ...getState(), ready: true, view: { kind: 'wiki', ...view }, wikiRev: rev }
  await act(async () => root.render(<WikiView />))
  await settle()
}
const click = async (el: Element): Promise<void> => {
  await act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
  await settle()
}
const button = (name: string, within: Element = document.body): Element | undefined => [...within.querySelectorAll('button')].find((b) => b.textContent!.trim() === name)
const alerts = (): string[] => [...document.querySelectorAll('[role="alert"] p')].map((e) => e.textContent!)
const tryAgain = async (): Promise<void> => {
  const again = [...document.querySelectorAll('[role="alert"]')].map((e) => button('Try again', e))
  expect(again).toHaveLength(1)
  await click(again[0]!)
}
// What a person reads, and what is in the fields.
const text = (): string => [document.body.textContent, ...[...document.querySelectorAll('textarea')].map((t) => t.value)].join(' ')

const NO_ANSWER = "The server didn't answer, so this couldn't be read."
const READ_AGAIN = [
  { screen: 'the map', view: {}, method: 'wiki', shows: '2 pages' },
  { screen: 'a page', view: { title: 'Prices' }, method: 'wikiPage', shows: 'The yearly plan costs ten.' },
  { screen: 'a source', view: { source: 's1' }, method: 'wikiSource', shows: 'Ten a year.' },
  { screen: 'the sources', view: { tab: 'sources' }, method: 'wikiSources', shows: 'Price list' },
  { screen: "the curator's changes", view: { tab: 'pending' }, method: 'wikiChanges', shows: 'a new plan' },
  { screen: 'the review', view: { tab: 'review' }, method: 'wikiReview', shows: 'Review now' }
] as const
const READ_ONCE = [
  { screen: 'the editor of a page', view: { title: 'Prices', edit: true }, method: 'wikiPage', shows: 'The yearly plan costs ten.' },
  { screen: 'the editor of the schema', view: { edit: true }, method: 'wikiSchema', shows: 'Every page starts with one sentence.' }
] as const

beforeEach(() => {
  setLang('en')
  came()
  rev += 1
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe.each([...READ_AGAIN, ...READ_ONCE])('$screen that did not come', ({ view, method, shows }) => {
  it('says so, and comes when asked again', async () => {
    answers[method] = lost
    await show(view)
    expect(alerts()).toEqual([NO_ANSWER])
    expect(text()).not.toContain(shows)

    await tryAgain()
    expect(alerts()).toEqual([NO_ANSWER])

    came()
    await tryAgain()
    expect(alerts()).toEqual([])
    expect(text()).toContain(shows)
  })

  it('says why, when the server said', async () => {
    answers[method] = refused
    await show(view)
    expect(alerts()).toEqual(['The wiki is being moved.'])
  })
})

describe.each(READ_AGAIN)('$screen that did not come again after a change', ({ view, method, shows }) => {
  it('stays, saying so, until it does', async () => {
    await show(view)
    expect(alerts()).toEqual([])

    answers[method] = lost
    rev += 1
    await show(view)
    expect(alerts()).toEqual([NO_ANSWER])
    expect(text()).toContain(shows)

    came()
    rev += 1
    await show(view)
    expect(alerts()).toEqual([])
    expect(text()).toContain(shows)
  })
})

describe('the wiki that did not come', () => {
  it('is not said to have no sources', async () => {
    answers.wiki = lost
    await show({})
    const foot = (): string => document.querySelector('.wk-foot')!.textContent!
    expect(foot()).not.toMatch(/\d/)
    came()
    await tryAgain()
    expect(foot()).toContain('3 sources')
  })

  it('is said beside the page that did', async () => {
    answers.wiki = lost
    await show({ title: 'Prices' })
    expect(alerts()).toEqual([NO_ANSWER])
    expect(text()).toContain('The yearly plan costs ten.')
  })

  it('shows each answer as it comes, but none that is older than what is there', async () => {
    const waiting: ((body: string) => Promise<void>)[] = []
    const failing: (() => Promise<void>)[] = []
    answers.wikiPage = () =>
      new Promise((come, fail) => {
        waiting.push((body) => act(async () => come({ ...page, body })))
        failing.push(() => act(async () => fail(new Error('Too late.'))))
      })
    for (let i = 0; i < 4; i += 1) {
      rev += 1
      await show({ title: 'Prices' })
    }
    await waiting[1]!('The second text.')
    expect(text()).toContain('The second text.')
    await waiting[2]!('The third text.')
    expect(text()).toContain('The third text.')
    await failing[0]!()
    expect(alerts()).toEqual([])
    await waiting[3]!('The last text.')
    expect(text()).toContain('The last text.')
  })

  it('asks once, however many times they press', async () => {
    answers.wiki = lost
    await show({})
    const asked = vi.fn(() => new Promise(() => {}))
    answers.wiki = asked
    const again = button('Try again')!
    expect(again.getAttribute('aria-busy')).toBe('false')
    await click(again)
    await click(again)
    expect(asked).toHaveBeenCalledTimes(1)
    expect(again.getAttribute('aria-busy')).toBe('true')
    expect(alerts()).toEqual([NO_ANSWER])
  })
})

describe.each([
  { what: 'a page', view: { title: 'Prices' }, method: 'wikiPage', says: "This page doesn't exist (yet)." },
  { what: 'a source', view: { source: 's1' }, method: 'wikiSource', says: 'This source no longer exists.' }
])('$what that does not exist', ({ view, method, says }) => {
  it('says only that, until a reading fails', async () => {
    answers[method] = async () => null
    await show(view)
    expect(alerts()).toEqual([])
    expect(text()).toContain(says)
    answers[method] = lost
    rev += 1
    await show(view)
    expect(alerts()).toEqual([NO_ANSWER])
  })
})

describe('a page whose sources did not come', () => {
  it('names them by what the page calls them', async () => {
    answers.wikiPage = async () => ({ ...page, body: 'Ten a year. [the list](sources/s1.md)' })
    answers.wikiSources = lost
    await show({ title: 'Prices' })
    expect(alerts()).toEqual([])
    expect(text()).toContain('Ten a year.')
  })
})

describe("a page's history", () => {
  it('says that it did not come, and comes when asked again', async () => {
    answers.wikiHistory = lost
    await show({ title: 'Prices' })
    await click(button('History')!)
    expect(alerts()).toEqual([NO_ANSWER])
    expect(text()).toContain('The yearly plan costs ten.')
    came()
    await tryAgain()
    expect(alerts()).toEqual([])
    expect(text()).toContain('Told in a meeting')
  })

  it('is read again after a change, and says why a version did not come back', async () => {
    await show({ title: 'Prices' })
    await click(button('History')!)
    answers.wikiHistory = async () => [{ ...version, reason: 'Told on the phone' }]
    rev += 1
    await show({ title: 'Prices' })
    expect(text()).toContain('Told on the phone')
    answers.wikiRestore = async () => Promise.reject(new Error('Someone changed it first.'))
    await click(button('restore')!)
    expect(text()).toContain('Someone changed it first.')
  })

  it('stays hidden when its answer comes after it was closed', async () => {
    let late = (_: unknown): void => {}
    answers.wikiHistory = () => new Promise((r) => (late = r))
    await show({ title: 'Prices' })
    await click(button('History')!)
    await click(button('Hide history')!)
    await act(async () => late([version]))
    expect(text()).not.toContain('Told in a meeting')
  })
})

describe('the editor of a page that did not come', () => {
  it('has nothing to write on or to save, and goes back to the page', async () => {
    answers.wikiPage = lost
    await show({ title: 'Prices', edit: true })
    expect(document.querySelectorAll('textarea, input')).toHaveLength(0)
    expect(button('Save')).toBeUndefined()
    await click([...document.querySelectorAll('button')].find((b) => b.textContent!.includes('Back'))!)
    expect(navigate).toHaveBeenCalledWith({ kind: 'wiki', title: 'Prices' })
  })

  it('never writes over what the person began to write', async () => {
    answers.wikiPage = lost
    await show({ title: 'Prices', edit: true })
    const come: (() => void)[] = []
    answers.wikiPage = () => new Promise((r) => come.push(() => r(page)))
    await tryAgain()
    await tryAgain()
    expect(come).toHaveLength(1)
    await act(async () => come[0]!())
    const field = Object.entries(document.querySelector('textarea')!).find(([k]) => k.startsWith('__reactProps'))![1] as { onChange: (e: unknown) => void }
    await act(async () => field.onChange({ target: { value: 'What the person wrote.' } }))
    rev += 1
    await show({ title: 'Prices', edit: true })
    expect(document.querySelector('textarea')!.value).toBe('What the person wrote.')
  })

  it('opens without the kinds of the wiki, which are only offered', async () => {
    answers.wiki = lost
    await show({ title: 'Prices', edit: true })
    expect(alerts()).toEqual([])
    expect(button('Save')).toBeDefined()
  })
})

describe('the review', () => {
  it('says that it began as soon as it is asked for', async () => {
    answers.wikiRunReview = () => new Promise(() => {})
    await show({ tab: 'review' })
    await click(button('Review now')!)
    expect(button('Reviewing…')).toBeDefined()
  })
})

describe('what a link points to', () => {
  it('is asked again the next time, when it did not come', async () => {
    await show({ title: 'Prices' })
    const link = [...document.querySelectorAll('.wk-doc button, .wk-doc a')].find((e) => e.textContent === 'Coupons')!
    const rest = async (): Promise<void> => {
      for (const type of ['mouseout', 'mouseover']) await act(async () => void link.dispatchEvent(new window.Event(type, { bubbles: true })))
      await act(async () => new Promise((r) => setTimeout(r, 600)))
    }
    answers.wikiPage = lost
    await rest()
    expect(document.querySelector('.wk-peek')).toBeNull()
    came()
    await rest()
    expect(document.querySelector('.wk-peek')?.textContent).toContain('What each plan costs.')
  })
})
