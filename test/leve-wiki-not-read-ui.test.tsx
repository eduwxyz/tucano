// What the team knows, in Leve, when the wiki doesn't come (src/renderer/src/components/leve: Files.tsx, WikiPage.tsx):
// a page that couldn't be read never reads as one that is gone, nor the list as one with no pages. Each says that it
// couldn't, asks again there, and keeps what was already on the screen.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { L, setLang } from '../src/shared/lang'
import type { State, View, WikiPage } from '../src/renderer/src/store'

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
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), navigate: vi.fn() }
})
const answers: Record<string, () => Promise<unknown>> = {}
const asked = vi.fn()
vi.mock('../src/renderer/src/rpc', async (original) => ({
  ...(await original<typeof import('../src/renderer/src/rpc')>()),
  call: (method: string, params?: unknown) => {
    asked(method, params)
    return answers[method]!()
  }
}))
const { RpcRejection } = await import('../src/renderer/src/rpc')
const { getState } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { Files } = await import('../src/renderer/src/components/leve/Files')

const page: WikiPage = {
  title: 'Prices',
  kind: 'Topic',
  summary: 'What each plan costs.',
  updatedAt: 1,
  updatedBy: 'me',
  file: 'Prices.md',
  body: 'The yearly plan costs ten.',
  hash: 'h1',
  meta: {},
  links: [],
  backlinks: [],
  missing: []
}
const wikiOf = (...titles: string[]): object => ({ pages: titles.map((title, i) => ({ title, kind: 'Topic', summary: '', updatedAt: i + 1, updatedBy: 'me' })) })

const SCREENS = [
  {
    screen: 'a page',
    view: { kind: 'wiki', title: 'Prices' },
    method: 'wikiPage',
    answer: page,
    shows: 'The yearly plan costs ten.',
    nothing: null,
    empty: 'This page no longer exists.',
    couldnt: "I couldn't open this page."
  },
  {
    screen: 'the list of pages',
    view: { kind: 'arquivos', tab: 'sabe' },
    method: 'wiki',
    answer: wikiOf('Prices', 'Coupons'),
    shows: 'Coupons',
    nothing: wikiOf(),
    empty: 'No pages yet.',
    couldnt: "I couldn't open the pages."
  }
] as const

const fails = (e: Error) => async (): Promise<never> => Promise.reject(e)
const lost = async (): Promise<never> => Promise.reject(new Error(L('ui.rpc.noConfirmation')))

let root: Root
let rev = 0
let view: View
const settle = (): Promise<void> => act(async () => new Promise((r) => setTimeout(r, 0)))
const draw = async (): Promise<void> => {
  fake = { ...getState(), ready: true, view, wikiRev: rev }
  await act(async () => root.render(<Files tab="sabe" />))
  await settle()
}
// The wiki changed, so what is on the screen is read again.
const changed = async (): Promise<void> => {
  rev += 1
  await draw()
}
const text = (): string => document.body.textContent!
const alerts = (): string[] => [...document.querySelectorAll('[role="alert"]')].map((e) => e.textContent!.replace(/\s+/g, ' ').trim())
const again = (): Element => document.querySelector('[role="alert"] button')!
const press = async (el: Element): Promise<void> => {
  await act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
  await settle()
}

beforeEach(() => {
  setLang('en')
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  asked.mockClear()
})

describe.each(SCREENS)('$screen in Leve', ({ view: where, method, answer, shows, nothing, empty, couldnt }) => {
  const comes = async (): Promise<unknown> => answer
  const comesEmpty = async (): Promise<unknown> => nothing
  beforeEach(() => {
    view = where
  })

  it('says that it could not open when no answer came, never that there is nothing, and comes when asked again', async () => {
    answers[method] = lost
    await draw()
    expect(alerts()).toEqual([`${couldnt} Try again`])
    expect(text()).not.toContain(empty)

    await press(again())
    expect(alerts()).toEqual([`${couldnt} Try again`])

    answers[method] = comes
    await press(again())
    expect(alerts()).toEqual([])
    expect(text()).toContain(shows)
  })

  it('says why, when the server said', async () => {
    answers[method] = fails(new RpcRejection('The wiki is being moved.'))
    await draw()
    expect(alerts()).toEqual([`${couldnt} The wiki is being moved. Try again`])
    expect(text()).not.toContain(empty)
  })

  it('says to reopen the app when it was the app that stopped', async () => {
    const stopped = L('ui.rpc.tucanoStoppedWorkingReopen')
    answers[method] = fails(new Error(stopped))
    await draw()
    expect(alerts()).toEqual([`${couldnt} ${stopped} Try again`])
  })

  it.each([
    { when: 'no answer comes', failure: () => new Error(L('ui.rpc.noConfirmation')), says: '' },
    { when: 'the server refuses', failure: () => new RpcRejection('The wiki is being moved.'), says: ' The wiki is being moved.' }
  ])('keeps what was on the screen when $when, and stops saying so once it is read', async ({ failure, says }) => {
    answers[method] = comes
    await draw()
    answers[method] = fails(failure())
    await changed()
    expect(text()).toContain(shows)
    expect(alerts()).toEqual([`${couldnt}${says} Try again`])

    answers[method] = comes
    await changed()
    expect(text()).toContain(shows)
    expect(alerts()).toEqual([])
  })

  it('shows that it asks, and can be asked again when that hangs, whatever the first one says later', async () => {
    answers[method] = lost
    await draw()
    let hung: (e: Error) => void = () => {}
    answers[method] = () => new Promise((_, no) => (hung = no))
    const button = again()
    await press(button)
    expect(again()).toBe(button)
    expect(button.textContent).toBe('Opening…')

    answers[method] = comes
    await press(button)
    expect(text()).toContain(shows)
    await act(async () => hung(new Error('Too late.')))
    expect(alerts()).toEqual([])
    expect(text()).toContain(shows)
  })

  it('still says that there is nothing when the server says so', async () => {
    answers[method] = comesEmpty
    await draw()
    expect(text()).toContain(empty)
    expect(alerts()).toEqual([])

    // It may have been written meanwhile: nobody knows until it is read.
    answers[method] = lost
    await changed()
    expect(text()).not.toContain(empty)
    expect(alerts()).toEqual([`${couldnt} Try again`])
  })
})

it('asks for the page that was opened', async () => {
  view = { kind: 'wiki', title: 'Prices' }
  answers['wikiPage'] = async () => page
  await draw()
  expect(asked.mock.calls).toEqual([['wikiPage', { title: 'Prices' }]])
})

it('lists first the page that changed last', async () => {
  view = { kind: 'arquivos', tab: 'sabe' }
  answers['wiki'] = async () => wikiOf('Prices', 'Coupons')
  await draw()
  expect([...document.querySelectorAll('.lv-pages .lv-file strong')].map((e) => e.textContent)).toEqual(['Coupons', 'Prices'])
})
