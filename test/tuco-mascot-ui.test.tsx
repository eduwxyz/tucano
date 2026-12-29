// The app's mark and the one asleep, with the switch off (the toucan of always) and on (Tuco).
import { parseHTML } from 'linkedom'
import { act } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Settings } from '../src/shared/types'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, Event: window.Event, IS_REACT_ACT_ENVIRONMENT: true })
const state = { settings: {} as Partial<Settings> }
vi.mock('../src/renderer/src/store', async (original) => ({ ...(await original<object>()), useStore: (select: (s: typeof state) => unknown) => select(state) }))
const { createRoot } = await import('react-dom/client')
const { AgentAvatar, SleepingToucan, SNOW_EVENT, TucaMark } = await import('../src/renderer/src/components/ui')

beforeEach(() => void (state.settings = {}))
afterEach(() => void vi.useRealTimers())

describe('off', () => {
  it('is the toucan, whether never set or turned off', () => {
    const never = renderToStaticMarkup(<><TucaMark busy happy /><SleepingToucan /></>)
    expect(never).toContain('tuca__jaw')
    expect(never).toContain('sleeping-toucan__z')
    expect(never).not.toContain('tuco')
    state.settings = { tucoMascot: false }
    expect(renderToStaticMarkup(<><TucaMark busy happy /><SleepingToucan /></>)).toBe(never)
  })

  it('has nothing new to show while he waits on the person', () => {
    expect(renderToStaticMarkup(<TucaMark asks />)).toBe(renderToStaticMarkup(<TucaMark />))
  })
})

describe('on', () => {
  beforeEach(() => void (state.settings = { tucoMascot: true }))

  it('is Tuco, in the same size, still called the Tuca, with the states he had', () => {
    const html = renderToStaticMarkup(<TucaMark size={34} />)
    expect(html).toMatch(/^<svg class="avatar avatar--tuca avatar--tuco\s*" width="34" height="34"/)
    expect(html).toContain('aria-label="Tuca"')
    expect(html).not.toContain('tuca__jaw')
    expect(renderToStaticMarkup(<TucaMark busy />)).toContain('is-busy')
    expect(renderToStaticMarkup(<TucaMark happy />)).toContain('is-happy')
  })

  it('pecks at his tile while he waits on the person, and not while he works', () => {
    const tuca = { name: 'Tuca', color: 'amber', kind: 'tuca' } as const
    const asking = renderToStaticMarkup(<AgentAvatar agent={tuca} asks />)
    expect(asking).toContain('is-asking')
    expect(asking).toContain('tuco__knock')
    for (const other of [<AgentAvatar agent={tuca} />, <AgentAvatar agent={tuca} asks busy />]) {
      const html = renderToStaticMarkup(other)
      expect(html).not.toContain('is-asking')
      expect(html).not.toContain('tuco__knock')
      expect(html).not.toContain('tuco__glint')
    }
  })

  it('sleeps on an empty page, and says nothing to a screen reader there', () => {
    const html = renderToStaticMarkup(<SleepingToucan size={44} />)
    expect(html).toContain('avatar--tuco')
    expect(html).toContain('is-asleep')
    expect(html).toContain('aria-hidden="true"')
    expect(html).not.toContain('sleeping-toucan')
  })

  it('has gradients of its own: two on a page never share an id', () => {
    const ids = [...renderToStaticMarkup(<><TucaMark /><TucaMark /></>).matchAll(/ id="([^"]+)"/g)].map((m) => m[1])
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('lets it snow from the hat', async () => {
    const root = createRoot(document.getElementById('root')!)
    await act(async () => root.render(<TucaMark />))
    const snow = vi.fn()
    window.addEventListener(SNOW_EVENT, snow)
    await act(async () => void document.querySelector('.tuca__hat')!.dispatchEvent(new window.Event('click', { bubbles: true })))
    expect(snow).toHaveBeenCalledTimes(1)
    await act(async () => root.unmount())
  })

  it('stays pleased long enough to say so: the squint comes after the toucan’s 600 ms', async () => {
    vi.useFakeTimers()
    const tuca = { name: 'Tuca', color: 'amber', kind: 'tuca' } as const
    const happyAt = async (ms: number): Promise<boolean> => {
      const root = createRoot(document.getElementById('root')!)
      await act(async () => root.render(<AgentAvatar agent={tuca} busy />))
      await act(async () => root.render(<AgentAvatar agent={tuca} />))
      await act(async () => vi.advanceTimersByTime(ms))
      const happy = document.querySelector('.is-happy') !== null
      await act(async () => root.unmount())
      return happy
    }
    expect(await happyAt(1200)).toBe(true)
    expect(await happyAt(1600)).toBe(false)
    state.settings = {}
    expect(await happyAt(500)).toBe(true)
    expect(await happyAt(700)).toBe(false)
  })
})
