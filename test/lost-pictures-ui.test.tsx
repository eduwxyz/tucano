// The pictures of a conversation when the network loses them: alone, in a
// reply's album, the size of the window and in the side panel. They are asked
// for again, a refusal isn't, and the page says what didn't come.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest'

import type { State } from '../src/renderer/src/store'
import { L } from '../src/shared/lang'
import { artifactUrl } from '../src/shared/types'
import type { Artifact, Message } from '../src/shared/types'
import { keepFocus } from './helpers/keep-focus'

const { document, window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
keepFocus(window)
Object.assign(globalThis, {
  document,
  HTMLElement: window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
  Node: window.Node,
  window
})
// As in a browser: the desktop app has other addresses, and its page may ask
// about none of them (at the end).
Object.assign(window, { __TUCANO_WEB__: true })

let now: Partial<State> = {}
const openLightbox = vi.hoisted(() => vi.fn<(...of: unknown[]) => void>())
vi.mock(import('../src/renderer/src/store'), async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    getState: () => ({ ...real.getState(), ...now }),
    openLightbox,
    useStore: <T,>(select: (s: State) => T): T => select({ ...real.getState(), ...now })
  }
})
const { createRoot } = await import('react-dom/client')
const { FileViewer } = await import('../src/renderer/src/components/FileViewer')
const { Lightbox } = await import('../src/renderer/src/components/Lightbox')
const { ArtifactCard, ArtifactGallery } = await import('../src/renderer/src/components/Panel')
const { ResultCard } = await import('../src/renderer/src/components/ResultCard')

const picture = (id: string): Artifact => ({
  agentId: 'a1',
  conversationId: 'c1',
  createdAt: 1,
  id,
  kind: 'image',
  messageId: 'm1',
  name: `${id}.png`,
  size: 1000,
  source: '',
  title: `Picture ${id}`
})
const addressOf = (id: string): string => artifactUrl(picture(id))
// A reply that ended with the card of what it did, shown by a picture.
const RESULT: Message = {
  at: 1,
  author: { id: 'a1', kind: 'agent' },
  conversationId: 'c1',
  id: 'm1',
  run: { endedAt: 2, result: { proof: { image: 'p1' }, rows: [], title: 'The page is ready' }, status: 'done', steps: [] },
  text: ''
}

// What the network and the server do with each address: `lost`, a request that
// drops, `silent`, one with no answer and no end, or the status of the answer.
// The server has a `broken` one, which the browser can't draw, and a `slow` one,
// which doesn't come.
type Fate = 'broken' | 'lost' | 'silent' | 'slow' | number
let fateOf = (_url: string): Fate => 200
// What reached the network, in order, and when.
let asked: { at: number; method: 'GET' | 'HEAD'; url: string }[] = []
// The most questions there were at the same time.
let mostAtOnce = 0
let open = 0
const LATENCY = 10
const start = { at: 0 }
const note = (method: 'GET' | 'HEAD', url: string): void => {
  asked.push({ at: performance.now() - start.at, method, url })
}
const times = (method: 'GET' | 'HEAD'): number[] => asked.filter((request) => request.method === method).map(({ at }) => Math.floor(at / 100) / 10)

// As a browser does with a picture put on a page: asks for it once, and says
// whether it came.
const known = new WeakSet<Element>()
const drawn = new WeakSet<Element>()
const settle = (img: Element | undefined, came: boolean): void => {
  if (img !== undefined && came) {
    drawn.add(img)
  }
  img?.dispatchEvent(new window.Event(came ? 'load' : 'error'))
}
const askFor = (img: Element): void => {
  const url = img.getAttribute('src') ?? ''
  known.add(img)
  note('GET', url)
  setTimeout(() => {
    if (fateOf(url) !== 'slow') {
      settle(img, fateOf(url) === 200)
    }
  }, LATENCY)
}
const askForNew = (): void => {
  for (const img of document.querySelectorAll('img')) {
    if (!known.has(img)) {
      askFor(img)
    }
  }
}

const STEP = 50
// In small steps, for the page to change in between, until nothing is waited
// for anymore.
const pass = async (ms: number): Promise<void> => {
  const end = performance.now() + ms
  while (performance.now() < end) {
    const step = vi.getTimerCount() === 0 ? ms : Math.min(STEP, end - performance.now())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(step)
    })
    askForNew()
  }
}
const MINUTES = 600_000

const page = document.querySelector<HTMLElement>('#root')
let root: Root | undefined
const show = async (what: ReactNode): Promise<void> => {
  start.at = performance.now()
  await act(async () => {
    root?.render(what)
    await Promise.resolve()
  })
  askForNew()
}
const showUntilAsked = async (what: ReactNode): Promise<void> => {
  await show(what)
  await pass(LATENCY)
}
// The pictures a person sees: drawn, and with nothing around them hidden.
const seen = (): (string | null)[] => [...document.querySelectorAll('img')].filter((img) => drawn.has(img) && img.closest('[hidden]') === null).map((img) => img.getAttribute('src'))
const words = (): string => page?.textContent ?? ''
const tryAgain = (): HTMLButtonElement | undefined => [...document.querySelectorAll('button')].find(({ textContent }) => textContent === L('ui.conversation.tryAgain'))
const press = async (button: HTMLButtonElement | undefined): Promise<void> => {
  await act(async () => {
    button?.dispatchEvent(new window.Event('click', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(0)
  })
  askForNew()
}
const networkBack = (): void => {
  window.dispatchEvent(new window.Event('online'))
}
const FAILED = L('ui.fileViewer.iCouldntOpenThisFile')
const LOADING = L('ui.workspaceManager.loading')

const lightboxOf = (ids: string[], index: number): Partial<State> => ({
  lightbox: {
    index,
    items: ids.map((id) => ({ title: `Picture ${id}`, url: addressOf(id) }))
  }
})
// The places a picture of a conversation is in.
const PLACES: [string, () => ReactNode][] = [
  ['alone', () => <ArtifactCard id="p1" />],
  ['in an album', () => <ArtifactGallery ids={['p1', 'p2']} />],
  ['in the card of a result', () => <ResultCard message={RESULT} />],
  ['the size of the window', () => <Lightbox />],
  ['in the side panel', () => <FileViewer kind="image" loadText={async () => await Promise.resolve(null)} name="p1.png" size={1000} title="Picture p1" url={addressOf('p1')} />]
]

beforeEach(() => {
  vi.useFakeTimers()
  fateOf = () => 200
  asked = []
  mostAtOnce = 0
  open = 0
  openLightbox.mockClear()
  now = {
    messages: { c1: [RESULT] },
    artifacts: Array.from({ length: 40 }, (_, i) => picture(`p${i + 1}`)),
    ...lightboxOf(['p1', 'p2'], 0)
  }
  vi.stubGlobal('fetch', async (url: string, { method, signal }: { method: 'HEAD'; signal: AbortSignal }) => {
    note(method, url)
    open += 1
    mostAtOnce = Math.max(mostAtOnce, open)
    await new Promise((resolve) => {
      signal.addEventListener('abort', resolve)
      if (fateOf(url) !== 'silent') {
        setTimeout(resolve, LATENCY)
      }
    })
    open -= 1
    const fate = fateOf(url)
    if (signal.aborted || fate === 'lost' || fate === 'silent') {
      throw new TypeError('Failed to fetch')
    }
    return new Response(null, {
      status: typeof fate === 'number' ? fate : 200
    })
  })
  root = page === null ? undefined : createRoot(page)
})

afterEach(async () => {
  await act(async () => {
    root?.unmount()
    // A question still open ends here, for want of an answer.
    await vi.advanceTimersByTimeAsync(10_000)
  })
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe.each(PLACES)('a picture %s', (_name, place) => {
  it('comes by itself when the network lost it once', async () => {
    fateOf = (url) => (url === addressOf('p1') ? 'lost' : 200)
    await showUntilAsked(place())
    expect(seen()).not.toContain(addressOf('p1'))
    expect(words()).toContain(LOADING)
    fateOf = () => 200
    await pass(1100)
    // At the address it always had.
    expect(seen()).toContain(addressOf('p1'))
    expect(words()).not.toContain(LOADING)
    expect(tryAgain()).toBeUndefined()
  })

  it("isn't asked for again when it came", async () => {
    await showUntilAsked(place())
    const before = asked.length
    await pass(MINUTES)
    expect(asked).toHaveLength(before)
    expect(times('HEAD')).toStrictEqual([])
  })

  it('is asked about once when the server refuses it, and the page says so', async () => {
    fateOf = (url) => (url === addressOf('p1') ? 404 : 200)
    await showUntilAsked(place())
    await pass(MINUTES)
    networkBack()
    await pass(MINUTES)
    expect(asked.filter(({ url }) => url === addressOf('p1')).map((r) => r.method)).toStrictEqual(['GET', 'HEAD'])
    expect(words()).toContain(FAILED)
    expect(tryAgain()).toBeDefined()
    expect(document.querySelector('button button')).toBeNull()
  })

  it('comes when the person asks again, who goes on from it', async () => {
    fateOf = (url) => (url === addressOf('p1') ? 403 : 200)
    await showUntilAsked(place())
    await pass(MINUTES)
    tryAgain()?.focus()
    await press(tryAgain())
    // On its way: the button stays, with the keyboard.
    expect(words()).toContain(LOADING)
    expect(words()).not.toContain(FAILED)
    expect(document.activeElement).toBe(tryAgain())
    await pass(100)
    expect(words()).toContain(FAILED)
    expect(document.activeElement).toBe(tryAgain())
    fateOf = () => 200
    await press(tryAgain())
    await pass(100)
    expect(seen()).toContain(addressOf('p1'))
    expect(words()).not.toContain(FAILED)
    const [img] = document.querySelectorAll('img')
    expect(document.activeElement).toBe(img?.closest('button') ?? img)
  })
})

describe('a picture the network lost', () => {
  beforeEach(() => {
    fateOf = () => 'lost'
  })

  it('is asked about after longer and longer waits, and then no more', async () => {
    await showUntilAsked(<ArtifactCard id="p1" />)
    await pass(MINUTES)
    expect(times('HEAD')).toStrictEqual([1, 3, 7, 15, 31])
    // The picture itself is only asked for once the server answers.
    expect(times('GET')).toStrictEqual([0])
  })

  it('is said to be missing while the page still asks for it', async () => {
    await showUntilAsked(<ArtifactCard id="p1" />)
    await pass(6000)
    expect(words()).not.toContain(FAILED)
    expect(tryAgain()).toBeUndefined()
    await pass(2000)
    expect(words()).toContain(FAILED)
    expect(tryAgain()).toBeDefined()
    fateOf = () => 200
    await pass(10_000)
    expect(seen()).toStrictEqual([addressOf('p1')])
  })

  it('is asked for at once when the network comes back', async () => {
    await showUntilAsked(<ArtifactCard id="p1" />)
    await pass(4000)
    fateOf = () => 200
    networkBack()
    await pass(100)
    expect(seen()).toStrictEqual([addressOf('p1')])
  })

  it('starts over when the network comes back after the page gave up', async () => {
    await showUntilAsked(<ArtifactCard id="p1" />)
    await pass(MINUTES)
    asked = []
    start.at = performance.now()
    networkBack()
    await pass(MINUTES)
    expect(times('HEAD')).toStrictEqual([0, 1, 3, 7, 15, 31])
    networkBack()
    fateOf = () => 200
    await pass(100)
    expect(seen()).toStrictEqual([addressOf('p1')])
  })

  it.each([408, 429, 500, 503])('waits for a server that answers %i for now', async (status) => {
    fateOf = () => status
    await showUntilAsked(<ArtifactCard id="p1" />)
    await pass(2000)
    expect(words()).toContain(LOADING)
    fateOf = () => 200
    await pass(2000)
    expect(seen()).toStrictEqual([addressOf('p1')])
  })

  it.each([405, 501])('is asked for all the same through a proxy that answers %i to the question', async (status) => {
    await showUntilAsked(<ArtifactCard id="p1" />)
    fateOf = () => status
    await pass(1015)
    fateOf = () => 200
    await pass(100)
    expect(seen()).toStrictEqual([addressOf('p1')])
  })

  it("stops when the server has it and the browser can't draw it", async () => {
    fateOf = () => 'broken'
    await showUntilAsked(<ArtifactCard id="p1" />)
    await pass(MINUTES)
    expect(times('GET')).toHaveLength(6)
    expect(words()).toContain(FAILED)
  })

  it('waits only so long for an answer', async () => {
    fateOf = () => 'silent'
    await showUntilAsked(<ArtifactCard id="p1" />)
    await pass(MINUTES)
    expect(times('HEAD')).toStrictEqual([1, 8, 17, 30, 51])
    expect(words()).toContain(FAILED)
  })

  it('is asked for at once when the network comes back during a question', async () => {
    fateOf = () => 'silent'
    await showUntilAsked(<ArtifactCard id="p1" />)
    await pass(1500)
    expect(times('HEAD')).toStrictEqual([1])
    fateOf = () => 200
    networkBack()
    await pass(200)
    expect(seen()).toStrictEqual([addressOf('p1')])
  })

  it("can be asked for again when the server has it and it doesn't come", async () => {
    await showUntilAsked(<ArtifactCard id="p1" />)
    fateOf = () => 'slow'
    await pass(8000)
    expect(tryAgain()).toBeUndefined()
    await pass(5000)
    // Still on its way: nothing says that it was lost, and no one asks again.
    expect(words()).toContain(LOADING)
    expect(tryAgain()).toBeDefined()
    await pass(MINUTES)
    expect(times('GET')).toHaveLength(2)
    fateOf = () => 200
    await press(tryAgain())
    await pass(200)
    expect(seen()).toStrictEqual([addressOf('p1')])
  })

  it('still comes after the page said that it was late', async () => {
    await showUntilAsked(<ArtifactCard id="p1" />)
    fateOf = () => 'slow'
    await pass(15_000)
    await act(async () => {
      settle([...document.querySelectorAll('img')].at(-1), true)
      await Promise.resolve()
    })
    expect(seen()).toStrictEqual([addressOf('p1')])
    expect(tryAgain()).toBeUndefined()
  })

  it("isn't asked for once it left the page", async () => {
    await showUntilAsked(<ArtifactCard id="p1" />)
    await pass(500)
    await show(null)
    await pass(MINUTES)
    networkBack()
    await pass(MINUTES)
    expect(asked).toHaveLength(1)
  })

  it("isn't put back if it left the page during the question", async () => {
    await showUntilAsked(<ArtifactCard id="p1" />)
    fateOf = () => 200
    await pass(1005)
    expect(times('HEAD')).toHaveLength(1)
    await show(null)
    await pass(MINUTES)
    expect(asked).toHaveLength(2)
  })

  it('keeps the keyboard that was on it', async () => {
    await show(<ArtifactCard id="p1" />)
    document.querySelector<HTMLElement>('.artifact-image__show')?.focus()
    await pass(LATENCY)
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Picture p1')
    fateOf = () => 200
    await pass(1100)
    expect(document.activeElement?.className).toBe('artifact-image__show')
  })

  it("doesn't take the keyboard from whoever is elsewhere", async () => {
    await showUntilAsked(<ArtifactCard id="p1" />)
    await pass(MINUTES)
    expect(document.activeElement).toBe(document.body)
    fateOf = () => 200
    networkBack()
    await pass(100)
    expect(seen()).toHaveLength(1)
    expect(document.activeElement).toBe(document.body)
  })

  it('is read aloud only to whoever asked for it', async () => {
    await showUntilAsked(<ArtifactCard id="p1" />)
    await pass(MINUTES)
    const said = document.querySelector('[aria-live]')
    expect(said?.getAttribute('aria-live')).toBe('off')
    await press(tryAgain())
    expect(said?.getAttribute('aria-live')).toBe('polite')
  })
})

describe('many pictures lost together', () => {
  const ids = Array.from({ length: 40 }, (_, i) => `p${i + 1}`)
  const all = (
    <>
      {ids.map((id) => (
        <ArtifactCard id={id} key={id} />
      ))}
    </>
  )

  it('ask no more than one of them would while there is no answer', async () => {
    fateOf = () => 'lost'
    await showUntilAsked(all)
    await pass(MINUTES)
    expect(times('HEAD')).toHaveLength(5)
    expect([...document.querySelectorAll('button')].filter(({ textContent }) => textContent === L('ui.conversation.tryAgain'))).toHaveLength(40)
  })

  it('come one after another once the network is back', async () => {
    fateOf = () => 'lost'
    await showUntilAsked(all)
    await pass(MINUTES)
    asked = []
    fateOf = () => 200
    networkBack()
    await pass(1000)
    expect(seen()).toHaveLength(40)
    expect(times('HEAD')).toHaveLength(40)
    expect(times('GET')).toHaveLength(40)
    expect(mostAtOnce).toBe(1)
  })

  it.each(['p1', 'p20', 'p40'])("don't wait for one that the server fails on (%s)", async (id) => {
    fateOf = (url) => (url === addressOf(id) ? 500 : 'lost')
    await showUntilAsked(all)
    fateOf = (url) => (url === addressOf(id) ? 500 : 200)
    await pass(MINUTES)
    expect(seen()).toHaveLength(39)
  })

  it("don't keep the one that a person asks for waiting", async () => {
    fateOf = (url) => (url === addressOf('p1') ? 404 : 'silent')
    await showUntilAsked(
      <>
        <ArtifactCard id="p1" />
        <ArtifactCard id="p2" />
      </>
    )
    await pass(2000)
    // The question about the other one is still open.
    expect(times('HEAD')).toStrictEqual([1, 1])
    fateOf = (url) => (url === addressOf('p1') ? 200 : 'silent')
    await press(tryAgain())
    await pass(200)
    expect(seen()).toStrictEqual([addressOf('p1')])
  })

  it.each([
    ['p1', 'p2'],
    ['p2', 'p1']
  ])('are asked for from the last one pressed (%s, then %s)', async (first, last) => {
    fateOf = () => 'lost'
    await showUntilAsked(
      <>
        <ArtifactCard id="p1" />
        <ArtifactCard id="p2" />
      </>
    )
    await pass(MINUTES)
    fateOf = (url) => (url === addressOf(last) ? 200 : 'silent')
    for (const id of [first, last]) {
      await press(document.querySelector<HTMLButtonElement>(`.lost-picture[aria-label="Picture ${id}"] button`) ?? undefined)
    }
    await pass(200)
    expect(seen()).toStrictEqual([addressOf(last)])
  })

  it("don't wait for one that the server refuses", async () => {
    fateOf = () => 'lost'
    await showUntilAsked(all)
    fateOf = (url) => (url === addressOf('p40') ? 404 : 200)
    await pass(2000)
    expect(seen()).toHaveLength(39)
  })
})

test("still opens the pictures that an album's last cell counts, without its own", async () => {
  fateOf = (url) => (url === addressOf('p4') ? 404 : 200)
  await showUntilAsked(<ArtifactGallery ids={Array.from({ length: 9 }, (_, i) => `p${i + 1}`)} />)
  await pass(2000)
  const place = document.querySelector<HTMLElement>('.lost-picture')
  expect(place?.className).toBe('lost-picture gallery__cell')
  expect(place?.getAttribute('style')).toContain('span 1')
  const others = [...(place?.querySelectorAll('button') ?? [])].at(-1)
  expect(others?.textContent).toBe('+5')
  await press(others)
  expect(openLightbox).toHaveBeenCalledWith(expect.any(Array), 3)
})

test('leaves behind the one before when the window goes to another picture', async () => {
  fateOf = (url) => (url === addressOf('p1') ? 'lost' : 200)
  await showUntilAsked(<Lightbox />)
  expect(words()).toContain(LOADING)
  now = { ...now, ...lightboxOf(['p1', 'p2'], 1) }
  await showUntilAsked(<Lightbox />)
  expect(seen()).toStrictEqual([addressOf('p2')])
  expect(words()).not.toContain(LOADING)
  await pass(MINUTES)
  expect(times('HEAD')).toStrictEqual([])
})

describe('in the desktop app, which reads its pictures from the computer', () => {
  beforeEach(() => {
    Object.assign(window, { __TUCANO_WEB__: false })
    now = { ...now, ...lightboxOf(['p1', 'p2'], 0) }
    // Its page may not ask about a picture: the browser refuses every question.
    vi.stubGlobal('fetch', async (url: string) => {
      note('HEAD', url)
      throw await Promise.resolve(new TypeError('Failed to fetch'))
    })
  })
  afterEach(() => {
    Object.assign(window, { __TUCANO_WEB__: true })
  })

  it('says at once that one that is not there did not come, and asks nothing', async () => {
    expect(addressOf('p1')).toMatch(/^tucano:/u)
    fateOf = () => 404
    await showUntilAsked(<ArtifactCard id="p1" />)
    expect(words()).toContain(FAILED)
    expect(tryAgain()).toBeDefined()
    await pass(MINUTES)
    networkBack()
    await pass(MINUTES)
    expect(asked.map((r) => r.method)).toStrictEqual(['GET'])
  })

  it('reads it again when the person asks, and shows it once it is there', async () => {
    fateOf = () => 404
    await showUntilAsked(<Lightbox />)
    await press(tryAgain())
    expect(words()).toContain(LOADING)
    await pass(100)
    expect(words()).toContain(FAILED)
    fateOf = () => 200
    await press(tryAgain())
    await pass(100)
    expect(seen()).toStrictEqual([addressOf('p1')])
    expect(words()).not.toContain(FAILED)
    expect(asked.map((r) => r.method)).toStrictEqual(['GET', 'GET', 'GET'])
  })
})
