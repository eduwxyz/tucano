// The map in someone's hand: a dragged page follows the pointer and pulls its links along, also when
// development mounts the screen twice, and no page's ring covers another page's dot.
import { parseHTML } from 'linkedom'
import { act, StrictMode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
// Frames run when the test says, so a loop that died shows as a queue that stays empty.
let frames = new Map<number, (t: number) => void>()
let last = 0
Object.assign(globalThis, {
  window,
  document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  requestAnimationFrame: (run: (t: number) => void) => (frames.set(++last, run), last),
  cancelAnimationFrame: (id: number) => void frames.delete(id),
  ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} }
})
Object.assign(window, { tucano: {}, innerWidth: 1000, innerHeight: 700 })
Object.assign(window.HTMLElement.prototype, { getBoundingClientRect: () => ({ left: 0, top: 0, width: 900, height: 600, right: 900, bottom: 600 }), setPointerCapture() {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

const { createRoot } = await import('react-dom/client')
const { WikiCanvas } = await import('../src/renderer/src/components/Wiki')

const graph = {
  nodes: ['Pix', 'Cupons', 'Estoque'].map((title) => ({ title, kind: 'Assunto', links: 1 })),
  edges: [['Pix', 'Cupons'], ['Cupons', 'Estoque']] as [string, string][]
}
let root: Root
const run = (n: number): Promise<void> =>
  act(async () => {
    for (let i = 0; i < n; i++) {
      const now = [...frames.values()]
      frames = new Map()
      for (const f of now) f(performance.now())
    }
  })
const pointer = (el: Element, type: string, x: number, y: number): Promise<void> =>
  act(async () => void el.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }), { button: 0, clientX: x, clientY: y, pointerId: 1 })))
const node = (title: string): Element => [...document.querySelectorAll('.wk-node')].find((e) => e.getAttribute('data-page') === title)!
const where = (title: string): [number, number] => node(title).getAttribute('transform')!.match(/-?[\d.]+(e-?\d+)?/g)!.map(Number) as [number, number]

beforeEach(() => {
  frames = new Map()
  root = createRoot(document.getElementById('root')!)
})
afterEach(() => act(async () => root.unmount()))

describe('dragging a page on the map', () => {
  it('moves the page and what it links to, mounted once or twice', async () => {
    for (const twice of [false, true]) {
      const map = <WikiCanvas graph={graph} pending={new Set()} only={null} panel={false} />
      await act(async () => root.render(twice ? <StrictMode key="twice">{map}</StrictMode> : map))
      await run(200)
      const page = where('Pix')
      const friend = where('Cupons')
      await pointer(node('Pix'), 'pointerdown', 100, 100)
      await pointer(node('Pix'), 'pointermove', 260, 180)
      await run(20)
      expect(Math.hypot(where('Pix')[0] - page[0], where('Pix')[1] - page[1])).toBeGreaterThan(40)
      expect(Math.hypot(where('Cupons')[0] - friend[0], where('Cupons')[1] - friend[1])).toBeGreaterThan(5)
      await pointer(node('Pix'), 'pointerup', 260, 180)
    }
  })

  it("keeps every page's ring under every page's dot", async () => {
    await act(async () => root.render(<WikiCanvas graph={graph} pending={new Set()} only={null} panel={false} />))
    const drawn = [...document.querySelectorAll('.wk-node__hit, .wk-node')].map((e) => e.getAttribute('class')!.trim().split(/\s+/)[0])
    expect(drawn).toEqual(['wk-node__hit', 'wk-node__hit', 'wk-node__hit', 'wk-node', 'wk-node', 'wk-node'])
    // the ring still answers for its page
    expect(document.querySelectorAll('.wk-node__hit[data-page="Pix"]').length).toBe(1)
  })
})
