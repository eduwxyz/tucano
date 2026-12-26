import { parseHTML } from 'linkedom'
import { act } from 'react'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Delegation, Message } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(document, { oninput: null }) // so React takes the input event for typing, as a browser's document has it
let fake: Pick<State, 'agents' | 'conversations' | 'me' | 'delegations' | 'approvals'> & { settings: { orgLayout?: Record<string, { x: number; y: number }> } }
let busy = new Map<string, Message>()
let admin = true
const save = vi.fn(async (_agent: Agent, _channels: string[]) => {})
const settings = vi.fn((_patch: { orgLayout?: Record<string, { x: number; y: number }> | null }) => {})
const asked = vi.fn(async (_agent: string, _text: string, _images: unknown[], _files: unknown[]) => 'dm')
const go = vi.fn()
vi.mock('../src/renderer/src/store', () => ({
  useStore: (select: (s: unknown) => unknown) => select(fake),
  amAdmin: () => admin,
  isTeam: (a: Agent) => !a.archived && a.kind !== 'tuca',
  saveAgent: (a: Agent, c: string[]) => save(a, c),
  updateSettings: (p: never) => settings(p),
  askAgent: (id: string, text: string, images: unknown[] = [], files: unknown[] = []) => asked(id, text, images, files),
  navigate: (v: unknown) => go(v),
  setTab: () => {},
  openDm: (id: string) => go({ dm: id }),
  openThread: (id: string) => go({ thread: id }),
  openTuca: () => go('tuca'),
  makeWithTuca: () => go('tuca'),
  workingOn: () => busy,
  youPerson: () => undefined // my own picture on my card: none here
}))
const ago = vi.fn((_at: number, _now?: number) => 'há 2 min')
vi.mock('../src/renderer/src/components/ui', () => ({ AgentAvatar: () => null, MeAvatar: () => null, Icon: () => null, ago, ownColor: () => ({}) }))
vi.mock('../src/renderer/src/components/Select', () => ({ Select: ({ value, onChange, options, disabled }: { value: string | null; onChange: (v: string) => void; options: { value: string; label: string }[]; disabled?: boolean }) => <select aria-label="Responde a" disabled={disabled} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select> }))
vi.mock('../src/renderer/src/components/Pages', () => ({ Sheet: ({ children, lede, actions }: { children: unknown; lede?: unknown; actions?: unknown }) => <main><p>{lede as never}</p>{actions as never}{children as never}</main> }))
const { createRoot } = await import('react-dom/client')
const { OrgPage } = await import('../src/renderer/src/components/OrgChart')
let root: ReturnType<typeof createRoot>
const bot = (id: string, reportsTo?: string, extra: Partial<Agent> = {}) => ({ id, name: id, handle: id, role: '', archived: false, ...(reportsTo ? { reportsTo } : {}), ...extra }) as Agent
const channel = (id: string, members: string[]) => ({ id, kind: 'channel', name: id, members }) as Conversation
const render = async () => act(async () => root.render(<OrgPage />))
beforeEach(async () => {
  busy = new Map()
  fake = { settings: {}, delegations: [], approvals: [], me: { name: 'Edu', initials: 'E' }, agents: [bot('orion'), bot('clara', 'orion'), bot('bento', 'orion'), bot('nico', 'bento'), bot('solo'), bot('tuca', undefined, { kind: 'tuca' }), bot('old', 'orion', { archived: true })], conversations: [channel('clientes', ['clara']), channel('eng', ['bento']), channel('vendas', ['clara'])] }
  admin = true
  save.mockReset().mockResolvedValue(undefined)
  settings.mockReset()
  asked.mockReset().mockResolvedValue('dm')
  go.mockReset()
  root = createRoot(document.getElementById('root')!)
  await render()
})
afterEach(async () => { await act(async () => root.unmount()) })
const card = (name: string): Element => [...document.querySelectorAll('.org-card')].find((c) => c.querySelector('strong')?.textContent === name)!
// A pointer event where it happens; the board listens for the move and the release on the document.
const ptr = async (el: Element | Document, type: string, x = 0, y = 0, extra: Record<string, unknown> = {}) =>
  act(async () => {
    const e = new window.Event(type, { bubbles: true, cancelable: true })
    Object.assign(e, { clientX: x, clientY: y, button: 0, relatedTarget: null, ...extra })
    el.dispatchEvent(e)
  })
const click = async (el: Element) => act(async () => { el.dispatchEvent(new window.Event('click', { bubbles: true })) })
// A press and a release in the same place: a click on a card.
const pick = async (name: string) => (await ptr(card(name), 'pointerdown', 10, 10), await ptr(document, 'pointerup', 10, 10))
// A line pulled from a card's dot (under it, or above it) and let go over another card.
const pull = async (from: string, side: 'out' | 'in', onto: string) => {
  await ptr(card(from).querySelector(`.org-port--${side}`)!, 'pointerdown', 5, 5)
  await ptr(card(onto), 'pointerover', 50, 50)
  await ptr(document, 'pointerup', 50, 50)
  await ptr(card(onto), 'pointerout', 60, 60)
}
const names = (sel: string): (string | null | undefined)[] => [...document.querySelectorAll(sel)].map((c) => c.querySelector('strong')?.textContent ?? c.textContent)
const ask = (id: string, from: string, to: string, extra: Partial<Delegation> = {}) => ({ id, from, to, conversationId: 'clientes', rootId: `root-${id}`, originConversationId: 'dm', originMessageId: 'm', requestedBy: 'p', text: 'Responder o Fulano sobre o checkout', state: 'open', createdAt: 1, ...extra }) as Delegation
// Typing as React sees it: the value set past React's own tracker, then the input event.
const type = async (input: Element, value: string): Promise<void> => {
  let proto: object | null = Object.getPrototypeOf(input)
  let set: ((v: string) => void) | undefined
  while (proto && !set) (set = Object.getOwnPropertyDescriptor(proto, 'value')?.set), (proto = Object.getPrototypeOf(proto))
  await act(async () => {
    set!.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
const at = (name: string): { x: number; y: number } => {
  const style = card(name).getAttribute('style') ?? ''
  return { x: Number(/left:\s*(-?[\d.]+)/.exec(style)?.[1]), y: Number(/top:\s*(-?[\d.]+)/.exec(style)?.[1]) }
}

it('puts me at the top and every agent on the board, with a line for each one that answers to someone', () => {
  expect(card('Edu').className).toContain('org-card--me')
  expect(names('.orgb .org-card').sort()).toEqual(['Edu', 'bento', 'clara', 'nico', 'orion', 'solo'])
  // Neither the Tuca nor an archived one.
  expect(document.body.textContent).not.toContain('tuca')
  expect(document.body.textContent).not.toContain('old')
  // Me to the top, and one for each of the three that answer to someone; none to the one on its own.
  expect(document.querySelectorAll('.orgb__lines g')).toHaveLength(4)
  expect(document.querySelectorAll('.orgb__lines g.is-me')).toHaveLength(1)
  // Whoever is above sits above; the one on its own, under everything.
  expect(at('orion').y).toBeGreaterThan(at('Edu').y)
  expect(at('nico').y).toBeGreaterThan(at('bento').y)
  expect(at('solo').y).toBeGreaterThan(at('nico').y)
  // Where each one's work arrives; in no channel, it's the DM, and nothing to warn about.
  expect(card('clara').textContent).toContain('#clientes +1')
  expect(card('nico').textContent).toContain('disponível')
  expect(card('solo').textContent).toContain('disponível')
})

it('makes an agent answer to another by pulling a line between them, keeping its channels', async () => {
  // From under Clara onto Solo: Solo answers to Clara.
  await pull('clara', 'out', 'solo')
  expect(save).toHaveBeenCalledTimes(1)
  expect(save.mock.calls[0]![0]).toMatchObject({ id: 'solo', reportsTo: 'clara' })
  // From above Clara onto Bento: Clara answers to Bento.
  await pull('clara', 'in', 'bento')
  expect(save.mock.calls[1]![0]).toMatchObject({ id: 'clara', reportsTo: 'bento' })
  expect(save.mock.calls[1]![1]).toEqual(['clientes', 'vendas'])
})

it('shows where a line being pulled may end', async () => {
  await ptr(card('orion').querySelector('.org-port--out')!, 'pointerdown', 5, 5)
  expect(document.querySelector('.orgb')?.className).toContain('is-linking')
  expect(document.querySelector('.orgb__line.is-new')).not.toBeNull()
  // Nico and Solo may come to answer to Orion; Clara and Bento already do, and I answer to no one.
  expect(card('nico').className).toContain('is-target')
  expect(card('solo').className).toContain('is-target')
  for (const name of ['clara', 'bento', 'Edu']) expect(card(name).className).toContain('is-dim')
  await ptr(card('solo'), 'pointerover')
  expect(card('solo').className).toContain('is-over')
  await ptr(document, 'pointerup')
  expect(document.querySelector('.orgb__line.is-new')).toBeNull()
  expect(save.mock.calls[0]![0]).toMatchObject({ id: 'solo', reportsTo: 'orion' })
})

it('takes an agent out by pulling its line onto me, or from the line itself', async () => {
  await pull('nico', 'in', 'Edu')
  expect(save.mock.calls[0]![0]).toMatchObject({ id: 'nico' })
  expect(save.mock.calls[0]![0].reportsTo).toBeUndefined()
  // A click on Clara's line picks it; the button on it, or Delete, undoes it.
  const lines = [...document.querySelectorAll('.orgb__hit')]
  expect(lines).toHaveLength(3) // not the one from me
  await ptr(lines[0]!, 'pointerdown')
  expect(document.querySelectorAll('.orgb__lines g.is-picked')).toHaveLength(1)
  await click(document.querySelector('.org-edge-x')!)
  expect(save.mock.calls[1]![0]).toMatchObject({ id: 'clara' })
  expect(save.mock.calls[1]![0].reportsTo).toBeUndefined()
  expect(document.querySelector('.org-edge-x')).toBeNull()
  await ptr(lines[1]!, 'pointerdown')
  await act(async () => { window.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Delete' })) })
  expect(save.mock.calls[2]![0]).toMatchObject({ id: 'bento' })
})

it('refuses a line that closes a loop, onto itself, or that changes nothing', async () => {
  await pull('nico', 'out', 'orion') // Orion would answer to someone below it
  await pull('bento', 'out', 'bento')
  await pull('orion', 'out', 'clara') // already does
  await pull('solo', 'in', 'Edu') // already answers to no one
  await pull('orion', 'out', 'Edu') // I answer to no one
  expect(save).not.toHaveBeenCalled()
})

// The store as it behaves: what is saved is what the screen draws next.
const live = (): void => void save.mockImplementation(async (a: Agent) => { fake = { ...fake, agents: fake.agents.map((x) => (x.id === a.id ? a : x)) } })

it('takes a change back for a moment, from the board or with ⌘Z', async () => {
  live()
  expect(document.querySelector('.org-undo')).toBeNull()
  await pull('clara', 'out', 'solo')
  await render()
  expect(document.querySelector('.org-undo span')?.textContent).toBe('solo agora responde a clara.')
  await click(document.querySelector('.org-undo button')!)
  // Solo answered to no one before.
  expect(save.mock.calls[1]![0]).toMatchObject({ id: 'solo' })
  expect(save.mock.calls[1]![0].reportsTo).toBeUndefined()
  expect(document.querySelector('.org-undo')).toBeNull()
  // Taking Nico out, and back under Bento with ⌘Z.
  await render()
  await pull('nico', 'in', 'Edu')
  await render()
  expect(document.querySelector('.org-undo span')?.textContent).toBe('nico não responde mais a ninguém.')
  await act(async () => { window.dispatchEvent(Object.assign(new window.Event('keydown', { cancelable: true }), { key: 'z', metaKey: true })) })
  expect(save.mock.calls[3]![0]).toMatchObject({ id: 'nico', reportsTo: 'bento' })
  // A change that didn't go through leaves nothing to take back.
  await render()
  save.mockRejectedValueOnce(new Error('não deu'))
  await pull('clara', 'out', 'solo')
  expect(document.querySelector('.org-undo')).toBeNull()
})

it('lets a line be as long as it is drawn, and refuses only a loop', async () => {
  // Under Nico, the third of its line, Solo is a fourth.
  await pull('nico', 'out', 'solo')
  expect(save.mock.calls[0]![0]).toMatchObject({ id: 'solo', reportsTo: 'nico' })
  expect(document.querySelector('[role="alert"]')).toBeNull()
  // A loop says nothing: the card was dimmed, and that is reason enough.
  await pull('nico', 'out', 'orion')
  expect(save).toHaveBeenCalledTimes(1)
  expect(document.querySelector('[role="alert"]')).toBeNull()
})

it('shows why a change did not go through', async () => {
  save.mockRejectedValueOnce(new Error('Só um admin muda os agentes.'))
  await pull('clara', 'out', 'solo')
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('Só um admin muda os agentes.')
})

it('moves a card with its branch, and keeps the board as I left it', async () => {
  const before = Object.fromEntries(['Edu', 'orion', 'clara', 'bento', 'nico', 'solo'].map((n) => [n, at(n)]))
  await ptr(card('bento'), 'pointerdown', 100, 100)
  // A twitch isn't a drag.
  await ptr(document, 'pointermove', 102, 101)
  expect(card('bento').className).not.toContain('is-moving')
  await ptr(document, 'pointermove', 160, 140)
  expect(card('bento').className).toContain('is-moving')
  expect(at('bento')).toEqual({ x: before.bento!.x + 60, y: before.bento!.y + 40 })
  expect(at('nico')).toEqual({ x: before.nico!.x + 60, y: before.nico!.y + 40 }) // it answers to Bento: it goes along
  expect(at('clara')).toEqual(before.clara)
  await ptr(document, 'pointerup', 160, 140)
  // Everything is kept where it is, by id; the release doesn't count as a click.
  const kept = settings.mock.calls[0]![0].orgLayout!
  expect(kept).toMatchObject({ me: before.Edu, orion: before.orion, clara: before.clara, solo: before.solo, bento: { x: before.bento!.x + 60, y: before.bento!.y + 40 }, nico: { x: before.nico!.x + 60, y: before.nico!.y + 40 } })
  expect(document.querySelector('.org-side')).toBeNull()
  // With ⌥ a card goes alone.
  await ptr(card('bento'), 'pointerdown', 100, 100, { altKey: true })
  await ptr(document, 'pointermove', 130, 100)
  await ptr(document, 'pointerup', 130, 100)
  expect(settings.mock.calls[1]![0].orgLayout).toMatchObject({ bento: { x: before.bento!.x + 30, y: before.bento!.y }, nico: before.nico })
})

it('moves and zooms the board straight on the page, and keeps the view once the move ends', async () => {
  vi.useFakeTimers()
  try {
    const board = document.querySelector('.orgb')!
    const stage = document.querySelector<HTMLElement>('.orgb__stage')!
    const label = document.querySelector('.org-tools__k')!
    const wheel = async (extra: Record<string, unknown>) =>
      act(async () => {
        const e = new window.Event('wheel', { bubbles: true, cancelable: true })
        Object.assign(e, { clientX: 0, clientY: 0, deltaX: 0, deltaY: 0, ...extra })
        board.dispatchEvent(e)
      })
    // Two fingers: the board slides at once, and only while it moves is it a layer of its own.
    await wheel({ deltaX: 30, deltaY: 10 })
    expect(stage.style.transform).toBe('translate(-30px, -10px) scale(1)')
    expect(board.classList.contains('is-panning')).toBe(true)
    // A pinch zooms where the pointer is, and the zoom reads right away.
    await wheel({ deltaY: -20, ctrlKey: true })
    expect(label.textContent).toBe(`${Math.round(Math.exp(0.2) * 100)}%`)
    // A moment without the wheel ends the move: the view is kept, and the layer goes.
    await act(async () => void vi.advanceTimersByTime(200))
    expect(board.classList.contains('is-panning')).toBe(false)
    expect(stage.getAttribute('style')).toContain(`scale(${Math.exp(0.2)})`)
    // A drag on the board goes on from there.
    await ptr(board, 'pointerdown', 100, 100)
    await ptr(document, 'pointermove', 140, 100)
    // (the zoom kept the corner under the pointer where it was: the board's origin moved with it)
    const f = Math.exp(0.2)
    expect(stage.style.transform).toBe(`translate(${-30 * f + 40}px, ${-10 * f}px) scale(${f})`)
    await ptr(document, 'pointerup', 140, 100)
    expect(board.classList.contains('is-panning')).toBe(false)
    expect(stage.getAttribute('style')).toContain(`translate(${-30 * f + 40}px, ${-10 * f}px)`)
  } finally {
    vi.useRealTimers()
  }
})

it('draws the board as it was left, and tidies it up when asked', async () => {
  expect([...document.querySelectorAll('button')].some((b) => b.textContent === 'Organizar')).toBe(false)
  fake = { ...fake, settings: { orgLayout: { me: { x: 0, y: 0 }, orion: { x: 500, y: 40 }, clara: { x: 10, y: 300 }, gone: { x: 9, y: 9 } } } }
  await render()
  expect(at('orion')).toEqual({ x: 500, y: 40 })
  expect(at('clara')).toEqual({ x: 10, y: 300 })
  // Whoever wasn't there when it was left goes under everything, side by side.
  expect(at('bento').y).toBeGreaterThan(300)
  expect(at('nico').y).toBe(at('bento').y)
  expect(at('nico').x).not.toBe(at('bento').x)
  await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'Organizar')!)
  expect(settings).toHaveBeenCalledWith({ orgLayout: null })
})

it('opens what there is to know about an agent on a click, and changes whom it answers to there', async () => {
  await pick('bento')
  const side = document.querySelector('.org-side')!
  expect(side.querySelector('h3')?.textContent).toBe('bento')
  expect(side.textContent).toContain('#eng')
  expect(side.textContent).toContain('nico')
  // Whom it may answer to: not itself, nor the one below it.
  const select = side.querySelector('select')!
  // Whom it may answer to: not itself, nor the one below it.
  expect([...select.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Ninguém', 'orion', 'clara', 'solo'])
  await act(async () => { Object.defineProperty(select, 'value', { configurable: true, value: 'solo' }); select.dispatchEvent(new window.Event('change', { bubbles: true })) })
  expect(save.mock.calls[0]![0]).toMatchObject({ id: 'bento', reportsTo: 'solo' })
  // Its page and its DM are a click away (twice on the card is the DM too); a press on the board closes it.
  await click([...side.querySelectorAll('button')].find((b) => b.textContent === 'Página do agente')!)
  expect(go).toHaveBeenCalledWith({ kind: 'agent', id: 'bento' })
  await act(async () => { card('clara').dispatchEvent(new window.Event('dblclick', { bubbles: true })) })
  expect(go).toHaveBeenCalledWith({ dm: 'clara' })
  await pick('clara')
  expect(document.querySelector('.org-side h3')?.textContent).toBe('clara')
  await ptr(document.querySelector('.orgb')!, 'pointerdown')
  await ptr(document, 'pointerup')
  expect(document.querySelector('.org-side')).toBeNull()
})

it('asks whoever is at the top, or the agent picked, without leaving the board', async () => {
  const box = (): HTMLInputElement => document.querySelector('.org-ask input')!
  expect(box().getAttribute('placeholder')).toBe('Pedir algo a orion…')
  await type(box(), '  veja por que a conversão caiu  ')
  await act(async () => { document.querySelector('.org-ask')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })) })
  expect(asked).toHaveBeenCalledWith('orion', 'veja por que a conversão caiu', [], [])
  expect(box().getAttribute('placeholder')).toContain('Enviado a orion')
  await pick('clara')
  expect(box().getAttribute('placeholder')).toContain('clara')
  await type(box(), 'responda o Fulano')
  await act(async () => { document.querySelector('.org-ask')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })) })
  expect(asked).toHaveBeenLastCalledWith('clara', 'responda o Fulano', [], [])
})

// linkedom has no FileReader: this one reads the same bytes through Blob, as the browser's does.
const previousFileReader = globalThis.FileReader
afterAll(() => Object.assign(globalThis, { FileReader: previousFileReader }))
class BlobReader {
  result: string | null = null
  error: unknown = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  readAsDataURL(blob: Blob): void {
    void blob.arrayBuffer().then((buf) => ((this.result = `data:${blob.type};base64,${Buffer.from(buf).toString('base64')}`), this.onload?.()), () => this.onerror?.())
  }
}

it('sends a file along with the question, or alone, and clears the chips after', async () => {
  Object.assign(globalThis, { FileReader: BlobReader })
  const picker = (): HTMLInputElement => document.querySelector('.org-ask input[type="file"]')!
  const submit = async (): Promise<void> => void (await act(async () => { document.querySelector('.org-ask')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })) }))
  const attach = async (name: string, body: string): Promise<void> => {
    Object.defineProperty(picker(), 'files', { configurable: true, value: [new File([body], name, { type: 'text/plain' })] })
    await act(async () => { picker().dispatchEvent(new window.Event('change', { bubbles: true })) })
  }
  const send = (): HTMLButtonElement => document.querySelector('.org-ask button.btn--primary')!
  expect(send().disabled).toBe(true)
  await attach('notas.txt', 'conversão caiu')
  expect(document.querySelector('.composer__file-name')?.textContent).toBe('notas.txt')
  expect(send().disabled).toBe(false) // an attachment alone can go
  // Taking one off is only that: its button sits outside the form, so it sends nothing.
  await attach('rascunho.txt', 'x')
  expect(document.querySelectorAll('.composer__file')).toHaveLength(2)
  const calls = asked.mock.calls.length
  await act(async () => { [...document.querySelectorAll<HTMLButtonElement>('.composer__file-x')].at(-1)!.click() })
  expect(asked.mock.calls.length).toBe(calls)
  expect(document.querySelectorAll('.composer__file')).toHaveLength(1)
  await type(document.querySelector('.org-ask input[type="text"]')!, 'olhe isto')
  await submit()
  expect(asked).toHaveBeenCalledWith('orion', 'olhe isto', [], [{ name: 'notas.txt', data: Buffer.from('conversão caiu').toString('base64') }])
  expect(document.querySelector('.org-ask-wrap .composer__images')).toBeNull() // the box is empty again
  await attach('so-arquivo.txt', 'oi')
  await submit()
  expect(asked).toHaveBeenLastCalledWith('orion', '', [], [{ name: 'so-arquivo.txt', data: Buffer.from('oi').toString('base64') }])
})

it('shows what is under way: the request, the line it travels and what each one is doing', async () => {
  busy = new Map([['nico', { id: 'm1', conversationId: 'eng', threadId: 't1', run: { status: 'working', steps: [{ id: 's', label: 'Rodou', detail: 'npm test', status: 'done' }] } } as Message]])
  fake = { ...fake, delegations: [ask('d1', 'orion', 'nico'), ask('d2', 'orion', 'clara', { asking: 'm9' }), ask('d3', 'orion', 'clara', { state: 'done' })] }
  await render()
  // A chip for each open one, which opens its thread.
  const chips = [...document.querySelectorAll('.org-now .cal-watch__chip')]
  expect(chips).toHaveLength(2)
  await click(chips[0]!)
  expect(go).toHaveBeenCalledWith({ kind: 'conversation', id: 'clientes', message: 'root-d1' })
  expect(go).toHaveBeenCalledWith({ thread: 'root-d1' })
  // Down through Bento to Nico, a dot running on each line; up from Clara, whose question waits.
  expect(document.querySelectorAll('.orgb__lines g.is-flow.is-down')).toHaveLength(2)
  expect(document.querySelectorAll('.orgb__lines g.is-flow.is-up')).toHaveLength(1)
  expect(document.querySelectorAll('.orgb__dot')).toHaveLength(3)
  // What Nico is doing this second, on its card; and from its details, the reply as it is written.
  expect(card('nico').className).toContain('is-working')
  expect(card('nico').textContent).toContain('Rodou: npm test')
  expect(card('clara').textContent).toContain('esperando orion')
  expect(card('orion').textContent).toContain('2 pedidos com o time')
  expect(card('bento').querySelector('.org-card__team')?.getAttribute('title')).toBe('1 responde a ele')
  expect(document.body.textContent).toContain('2 pedidos em aberto')
  await pick('nico')
  await click(document.querySelector('.org-side__live')!)
  expect(go).toHaveBeenCalledWith({ kind: 'conversation', id: 'eng', message: 't1' })
})

const filters = () => [...document.querySelectorAll('.org-now__filters button')]
const requests = () => [...document.querySelectorAll('.org-now .cal-watch__chip')]

it('filters team requests by status, keeping open work first and the latest outcomes in closing order', async () => {
  const now = Date.now()
  fake.delegations = [
    ask('done', 'orion', 'nico', { state: 'done', endedAt: now - 60_000, text: 'Relatório' }),
    ask('working', 'orion', 'clara', { createdAt: now - 90_000_000 }),
    ask('older', 'orion', 'nico', { state: 'done', endedAt: now - 180_000, createdAt: now - 240_000 }),
    ask('failed', 'orion', 'nico', { state: 'failed', endedAt: now - 120_000, threadId: 'outer', text: 'Checkout' }),
    ask('waiting', 'orion', 'clara', { asking: 'question', createdAt: now - 120_000 })
  ]
  await render()
  expect(filters().map((b) => b.querySelector('b')?.textContent)).toEqual(['1', '1', '2', '1'])
  expect(requests().map((b) => b.getAttribute('data-state'))).toEqual(['waiting', 'working', 'done', 'failed', 'done'])
  expect(ago).toHaveBeenCalledWith(now - 180_000, expect.any(Number))
  const [working, waiting, done, failed] = filters()
  await click(working!)
  expect(requests()).toHaveLength(1)
  expect(requests()[0]?.getAttribute('data-state')).toBe('working')
  await click(waiting!)
  expect(requests()[0]?.getAttribute('aria-label')).toContain('Aguardando resposta')
  await click(done!)
  expect(requests()).toHaveLength(2)
  expect(requests()[0]?.textContent).toContain('Relatório')
  await click(failed!)
  expect(failed?.getAttribute('aria-pressed')).toBe('true')
  expect(requests()).toHaveLength(1)
  expect(requests()[0]?.getAttribute('aria-label')).toContain('orion → nico · Checkout')
  await click(requests()[0]!)
  expect(go).toHaveBeenCalledWith({ kind: 'conversation', id: 'clientes', message: 'outer' })
  expect(go).toHaveBeenCalledWith({ thread: 'outer' })
  await click(failed!)
  expect(requests()).toHaveLength(5)
})

it('counts a visible pending approval as waiting only while it needs an answer', async () => {
  fake.delegations = [ask('approval', 'orion', 'clara', { approval: 'a' })]
  await render()
  expect(requests()[0]?.getAttribute('data-state')).toBe('working')
  fake.approvals = [{ id: 'a', state: 'pending' } as State['approvals'][number]]
  await render()
  expect(requests()[0]?.getAttribute('data-state')).toBe('waiting')
  await click(filters()[1]!)
  fake.approvals = [{ ...fake.approvals[0]!, state: 'approved' }]
  await render()
  expect(requests()[0]?.getAttribute('data-state')).toBe('working')
  expect(filters()[1]?.querySelector('b')?.textContent).toBe('0')
})

it('keeps a finished request visible when work stops, without reviving its line, card or a stale filter', async () => {
  const d = ask('a', 'orion', 'clara', { asking: 'question' })
  fake.delegations = [d]
  await render()
  await click(filters()[1]!)
  expect(filters()[1]?.getAttribute('aria-pressed')).toBe('true')
  fake.delegations = [{ ...d, state: 'done', endedAt: Date.now() }]
  await render()
  expect(filters().map((b) => b.querySelector('b')?.textContent)).toEqual(['0', '0', '1', '0'])
  expect(filters()[1]?.hasAttribute('disabled')).toBe(true)
  expect(requests()[0]?.getAttribute('data-state')).toBe('done')
  expect(document.querySelector('.orgb__dot')).toBeNull()
  expect(card('clara').textContent).not.toContain('esperando')
  expect(card('orion').textContent).not.toContain('pedido com o time')
  fake.delegations = [...fake.delegations, ask('b', 'orion', 'clara', { asking: 'next' })]
  await render()
  expect(requests()).toHaveLength(2)
})

it('leaves private, cancelled, missing, archived and out-of-window work off the board', async () => {
  const now = Date.now()
  fake.delegations = [
    ask('a', 'orion', 'nico', { state: 'done', private: true, endedAt: now }),
    ask('b', 'orion', 'nico', { state: 'cancelled', endedAt: now }),
    ask('c', 'missing', 'nico', { state: 'done', endedAt: now }),
    ask('d', 'orion', 'old', { state: 'failed', endedAt: now }),
    ask('e', 'orion', 'nico', { state: 'done', endedAt: now - 86_400_000 }),
    ask('f', 'orion', 'nico', { state: 'failed', endedAt: now - 86_400_001 }),
    ask('g', 'orion', 'nico', { state: 'failed' })
  ]
  await render()
  expect(document.querySelector('.org-now')).toBeNull()
})

it('ages outcomes out of the last 24 hours while the board stays open, even without store updates', async () => {
  vi.useFakeTimers()
  try {
    const cutoff = Date.now() - 86_400_000
    fake.delegations = [
      ask('a', 'orion', 'clara', { state: 'failed', endedAt: cutoff + 60_000 }),
      ask('b', 'orion', 'nico', { state: 'done', endedAt: cutoff + 120_000 })
    ]
    await render()
    await click(filters()[3]!)
    expect(requests()[0]?.getAttribute('data-state')).toBe('failed')
    await act(async () => { vi.advanceTimersByTime(60_000) })
    expect(filters().map((b) => b.querySelector('b')?.textContent)).toEqual(['0', '0', '1', '0'])
    expect(requests()[0]?.getAttribute('data-state')).toBe('done')
    await act(async () => { vi.advanceTimersByTime(60_000) })
    expect(document.querySelector('.org-now')).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

it('lets a member look without moving anyone', async () => {
  admin = false
  await render()
  expect(document.querySelector('.org-port')).toBeNull()
  expect(document.querySelector('.orgb__hit')).toBeNull()
  await ptr(card('bento'), 'pointerdown', 100, 100)
  await ptr(document, 'pointermove', 180, 160)
  await ptr(document, 'pointerup', 180, 160)
  expect(settings).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
  await pick('bento')
  expect(document.querySelector('.org-side select')?.hasAttribute('disabled')).toBe(true)
})

it('starts a tree in a click when no one answers to anyone', async () => {
  fake = { ...fake, agents: [bot('lia'), bot('theo'), bot('nina')] }
  live()
  await render()
  expect(document.querySelector('.org-coach h2')?.textContent).toBe('Fale com um só. Ele divide o trabalho.')
  // Everyone is on the board all the same, with no one to ask yet.
  expect(names('.orgb .org-card').sort()).toEqual(['Edu', 'lia', 'nina', 'theo'])
  expect(document.querySelector('.org-ask')).toBeNull()
  await click([...document.querySelectorAll('.org-chip--pick')].find((b) => b.textContent?.includes('lia'))!)
  expect(save.mock.calls.map((c) => [c[0].id, c[0].reportsTo])).toEqual([['theo', 'lia'], ['nina', 'lia']])
  // One change, taken back as one.
  await render()
  expect(document.querySelector('.org-undo span')?.textContent).toBe('Todos respondem a lia agora.')
  await click(document.querySelector('.org-undo button')!)
  expect(save.mock.calls.slice(2).map((c) => [c[0].id, c[0].reportsTo])).toEqual([['nina', undefined], ['theo', undefined]])
})

it('lets an admin choose an entry point, marks it, hangs the sectors from it and asks it from the box', async () => {
  // Not chosen yet: Orion heads the one sector, and its panel offers the choice.
  expect(card('orion').textContent).toContain('Chefe do setor')
  await pick('orion')
  const box = document.querySelector('.org-pop__entry input') as HTMLInputElement
  expect(box.checked).toBe(false)
  await act(async () => { Object.defineProperty(box, 'checked', { configurable: true, value: true }); box.dispatchEvent(new window.Event('click', { bubbles: true })) })
  expect(save.mock.calls[0]![0]).toMatchObject({ id: 'orion', entry: true })
  // Chosen: orion ← clara, bento; bento ← nico. Bento's team is the sector; Orion is over it, with Mira's beside.
  fake = { ...fake, agents: [...fake.agents.map((x) => (x.id === 'orion' ? { ...x, entry: true } : x)), bot('mira'), bot('lino', 'mira')], delegations: [ask('e1', 'orion', 'bento')] }
  await render()
  expect(card('orion').textContent).toContain('Porta de entrada')
  expect(card('orion').textContent).not.toContain('Chefe do setor')
  expect(card('bento').textContent).toContain('Chefe do setor')
  expect([...document.querySelectorAll('.org-zone__name')].map((z) => z.textContent)).toEqual(['Setor de bento', 'Setor de mira'])
  // Its request to a sector goes down its own line, lit, and says which sector it is for.
  expect(document.querySelector('.org-xlabel')?.textContent).toContain('Pedido para Setor de bento')
  expect(document.querySelectorAll('.org-xline')).toHaveLength(0)
  expect(document.querySelectorAll('.orgb__lines g.is-flow.is-down')).toHaveLength(1)
  expect(document.querySelector('main > p')?.textContent).toContain('1 pedido entre setores')
  // A card that answers to someone has no such choice.
  await pick('bento')
  expect(document.querySelector('.org-pop__entry')).toBeNull()
})

it('lights every line up to the sector\'s head when a request skips whoever is between', async () => {
  // Nico answers to Bento, who answers to Orion: Nico passed it straight to Orion, its sector's head.
  fake = { ...fake, delegations: [ask('u2', 'nico', 'orion')] }
  await render()
  expect(document.querySelectorAll('.orgb__lines g.is-flow.is-up')).toHaveLength(2)
  expect(document.querySelectorAll('.orgb__lines g.is-flow.is-down')).toHaveLength(0)
  expect(document.querySelector('.org-now')?.textContent).toContain('(chefe)')
})

it('tints each sector behind its branch, names it in its panel, and draws a request between two heads', async () => {
  // Two trees, two sectors: Orion's (unnamed) and Mira's, named, with Lino below it.
  fake = { ...fake, agents: [...fake.agents, bot('mira', undefined, { sectorName: 'Financeiro', sectorDoes: 'Cobranças' }), bot('lino', 'mira')], delegations: [ask('x1', 'mira', 'orion'), ask('u1', 'lino', 'mira')] }
  await render()
  expect([...document.querySelectorAll('.org-zone__name')].map((z) => z.textContent)).toEqual(['Setor de orion', 'Financeiro'])
  expect(document.querySelector('.org-zone__does.is-empty')?.textContent).toBe('Diga o que este setor resolve') // wide enough, with nothing written yet; Mira's is too narrow for that line
  expect(card('orion').textContent).toContain('Chefe do setor')
  expect(card('lino').textContent).not.toContain('Chefe do setor')
  const lede = document.querySelector('main > p')?.textContent
  expect(lede).toContain('2 setores')
  expect(lede).toContain('1 pedido entre setores')
  // Mira asked Orion: a dashed line between the two heads, named for the sector it went to.
  expect(document.querySelectorAll('.org-xline')).toHaveLength(1)
  expect(document.querySelector('.org-xlabel')?.textContent).toContain('Pedido para Setor de orion')
  // Lino passed it up to Mira: the line between them flows up.
  expect(document.querySelectorAll('.orgb__lines g.is-flow.is-up')).toHaveLength(1)
  // A click on the sector's name opens its panel, with what came from other sectors. A name typed is
  // saved even when the panel closes before the field is left (a press on the board).
  await click(document.querySelector('.org-zone__name')!)
  const side = document.querySelector('.org-side')!
  expect(side.querySelector('h3')?.textContent).toBe('Setor de orion')
  expect(side.textContent).toContain('Pedido de mira')
  await type(side.querySelector('input')!, 'Técnico')
  expect(document.querySelector('.org-side h3')?.textContent).toBe('Técnico')
  await ptr(document.querySelector('.orgb')!, 'pointerdown')
  await ptr(document, 'pointerup')
  expect(document.querySelector('.org-side')).toBeNull()
  expect(save).toHaveBeenCalledTimes(1)
  expect(save.mock.calls[0]![0]).toMatchObject({ id: 'orion', sectorName: 'Técnico', sectorDoes: '' })
  // A member only looks.
  admin = false
  await render()
  await click(document.querySelector('.org-zone__name')!)
  expect(document.querySelector('.org-side h3')).not.toBeNull()
  expect(document.querySelector('.org-side input')).toBeNull()
})
