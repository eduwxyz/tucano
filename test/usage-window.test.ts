// What a window counts of how it is moved around in (renderer/src/usage.ts): the screen, the door it was
// reached by, how long and whether anything was done there, and when someone looks lost. Nothing is kept
// while the data is off.
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Settings } from '../src/shared/types'
import type { State, View } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div class="sidebar"><button id="nav">x</button></div><div class="notices"><button id="aviso">x</button></div><main><p id="texto">x</p><button id="botao" data-use="agent_talk">x</button><button id="outro" data-use="segredo">x</button><input id="campo"></main><aside class="side-panel side-panel--work"><header class="work-panel__head"><button id="fechar">x</button></header><button id="linha" data-use="code_line">x</button></aside><button id="nomeado" data-ui="Board.newTask"><b id="dentro">Contrato da Ana</b></button><div data-ui-of="Pages.AgentPage.patch_modelId"><button id="opcao" role="option" data-ui="Select.Row.onPick">x</button></div><input id="nome" data-ui="Board.name"><select id="lista" data-ui="Board.sort"></select></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node })
const call = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('../src/renderer/src/rpc', async (original) => ({ ...(await original<typeof import('../src/renderer/src/rpc')>()), call }))

let state: State
let changed = (): void => {}
vi.mock('../src/renderer/src/store', async (original) => ({ ...(await original<typeof import('../src/renderer/src/store')>()), getState: () => state, subscribe: (f: () => void) => ((changed = f), () => {}) }))
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { askedForChange, keptUsage, look, onChange, onKey, onPress, openedWindow, resetUsage, screenOf, searchClosed, sendUsage, startUsage, used } = await import('../src/renderer/src/usage')
const { finishOnboarding, keptControls, onboardingStep } = await import('../src/renderer/src/usage-onboarding')

const settings = (p: Partial<Settings> = {}): Settings => ({ ...real.getState().settings, telemetryOn: true, onboarding: { done: true }, ...p })
const conv = (id: string, p: Partial<Conversation> = {}): Conversation => ({ id, kind: 'channel', name: id, members: [], ...p }) as Conversation
const go = (view: View | null, tabs: Record<string, string> = {}): void => {
  state = { ...state, view, tabs }
  look()
}
const wait = (ms: number): void => void vi.advanceTimersByTime(ms)
const el = (id: string): Element => document.getElementById(id)!
const press = (id: string, x = 5, y = 5): void => onPress({ target: el(id), clientX: x, clientY: y } as unknown as MouseEvent)
const key = (k: string, id = 'texto', more: Partial<KeyboardEvent> = {}): void => onKey({ key: k, target: el(id), metaKey: false, ctrlKey: false, altKey: false, ...more } as KeyboardEvent)
const of = (name: string): Record<string, unknown>[] => keptUsage().filter((e) => e.name === name).map((e) => e.props)

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 24, 10) })
  state = {
    ...real.getState(),
    ready: true,
    settings: settings(),
    agents: [{ id: 'a1', kind: undefined }, { id: 't', kind: 'tuca' }] as unknown as Agent[],
    conversations: [conv('geral'), conv('d1', { kind: 'dm', name: 'a1' }), conv('d2', { kind: 'dm', name: 't' }), conv('p1', { pair: true })],
    tabs: {},
    view: null
  } as State
  resetUsage()
})
afterEach(() => {
  vi.useRealTimers()
  call.mockClear()
})

describe('where the person is', () => {
  it('is a kind of place, never which one', () => {
    const at = (view: View, tabs: Record<string, string> = {}): string | undefined => screenOf({ ...state, view, tabs })
    expect(['geral', 'd1', 'd2', 'p1', 'sumiu'].map((id) => at({ kind: 'conversation', id }))).toEqual(['chat_channel', 'chat_agent', 'chat_tuca', 'chat_person', undefined])
    expect([at({ kind: 'agent', id: 'a1' }), at({ kind: 'agent', id: 'a1' }, { agent: 'canais' })]).toEqual(['agent_profile', 'agent_channels'])
    expect([at({ kind: 'settings' }), at({ kind: 'settings' }, { settings: 'modelos' }), at({ kind: 'settings' }, { settings: 'aparencia' })]).toEqual(['settings_you', 'settings_models', 'settings_you'])
    expect([at({ kind: 'wiki' }), at({ kind: 'wiki', title: 'Pix' }), at({ kind: 'wiki', title: 'Pix', edit: true })]).toEqual(['wiki_map', 'wiki_page', 'wiki_edit'])
    expect([at({ kind: 'board' }), at({ kind: 'home' })]).toEqual(['board', 'leve_home'])
  })

  it('is told on leaving: by which door, for how long, and whether anything was done', () => {
    go({ kind: 'conversation', id: 'geral' })
    wait(10_000)
    press('nav')
    go({ kind: 'board' })
    expect(of('screen_viewed')).toEqual([{ screen: 'chat_channel', door: 'auto', seconds: 10, used: false, mode: 'completo' }])
    wait(4_000)
    press('botao')
    wait(1_000)
    press('aviso')
    go({ kind: 'conversation', id: 'd1' })
    expect(of('screen_viewed')[1]).toEqual({ screen: 'board', from: 'chat_channel', door: 'sidebar', seconds: 5, used: true, mode: 'completo' })
    key('[', 'texto', { metaKey: true })
    go({ kind: 'board' })
    expect(of('screen_viewed')[2]).toMatchObject({ screen: 'chat_agent', door: 'notices' })
    go({ kind: 'org' })
    expect(of('screen_viewed')[3]).toMatchObject({ screen: 'board', door: 'back' })
  })

  it('stops counting the time of a screen nobody touches', () => {
    go({ kind: 'board' })
    wait(60 * 60_000)
    go({ kind: 'org' })
    expect(of('screen_viewed')[0]!['seconds']).toBe(300)
  })

  it('typing is doing something there', () => {
    go({ kind: 'board' })
    key('a', 'campo')
    go({ kind: 'org' })
    expect(of('screen_viewed')[0]!['used']).toBe(true)
  })
})

describe('someone lost', () => {
  const visit = (...kinds: string[]): void => kinds.forEach((kind) => (go({ kind } as View), wait(2_000)))

  it('goes through screens without doing anything on any, and is told once', () => {
    visit('board', 'org', 'routines', 'skills', 'vault', 'connectors', 'memory')
    expect(of('lost_signal')).toEqual([{ sign: 'wandering', screen: 'vault' }])
  })

  it('starts being lost after having used something, too', () => {
    go({ kind: 'board' })
    press('botao')
    visit('org', 'routines', 'skills', 'vault', 'connectors')
    expect(of('lost_signal')).toEqual([{ sign: 'wandering', screen: 'connectors' }])
  })

  it('is not whoever does something on the way', () => {
    go({ kind: 'board' })
    press('botao')
    visit('org', 'routines', 'skills', 'vault')
    expect(of('lost_signal')).toEqual([])
  })

  it('keeps coming back to the same screen', () => {
    for (const kind of ['board', 'org', 'board', 'org', 'board']) (go({ kind } as View), press('botao'), wait(6_000))
    expect(of('lost_signal')).toEqual([{ sign: 'back_and_forth', screen: 'board' }])
    resetUsage()
    for (const id of ['geral', 'd1', 'geral', 'd1', 'geral']) (go({ kind: 'conversation', id }), press('botao'), wait(6_000))
    expect(of('lost_signal')).toEqual([])
  })

  it('presses what answers nothing, again and again in the same place', () => {
    go({ kind: 'board' })
    for (let i = 0; i < 3; i++) press('texto')
    expect(of('lost_signal')).toEqual([])
    press('texto', 9, 6)
    expect(of('lost_signal')).toEqual([{ sign: 'dead_clicks', screen: 'board' }])
    for (let i = 0; i < 6; i++) press('botao')
    expect(of('lost_signal')).toHaveLength(1)
  })

  it('searches for what is not there, or gives up; never what it was', () => {
    go({ kind: 'board' })
    searchClosed('empty')
    searchClosed('picked')
    searchClosed('nothing')
    searchClosed('left')
    expect(of('feature_used')).toEqual([{ feature: 'search_pick', screen: 'board' }])
    expect(of('lost_signal')).toEqual([{ sign: 'search_nothing', screen: 'board' }, { sign: 'search_left', screen: 'board' }])
  })
})

describe('what is pressed and closed', () => {
  it('counts the buttons that are marked, by a name in the list', () => {
    go({ kind: 'board' })
    press('botao')
    press('outro')
    press('nav')
    used('look_try')
    expect(of('feature_used').map((e) => e['feature'])).toEqual(['agent_talk', 'look_try'])
  })

  it('tells a window that was used from one that was only closed', () => {
    go({ kind: 'board' })
    const close = openedWindow('routine')
    wait(8_000)
    close(false)
    openedWindow('skill')(true) // drawn twice in development: nobody saw it
    expect(of('window_closed')).toEqual([{ window: 'routine', screen: 'board', seconds: 8, used: false }])
  })
})

describe('the path, with a yes to today’s terms', () => {
  const full = (p: Partial<Settings> = {}): void => void (state = { ...state, settings: settings({ telemetryFull: true, ...p }) })
  const path = (): string[] => keptUsage().map((e) => [e.name, e.props['control'] ?? e.props['window'] ?? e.props['screen'] ?? e.props['feature'], e.props['how']].filter(Boolean).join(' '))

  it('is every control used, by its name in the code, in the order it happened', () => {
    full()
    go({ kind: 'board' })
    press('dentro')
    const close = openedWindow('routine')
    press('opcao')
    key('A', 'nome')
    key('n', 'nome')
    press('nomeado')
    key('a', 'nome') // gone into again
    onChange({ target: el('lista') })
    press('texto') // nothing there
    wait(1_000)
    close(true)
    expect(path()).toEqual(['screen_opened board', 'control_used Board.newTask press', 'window_opened routine', 'control_used Select.Row.onPick choose', 'control_used Board.name type', 'control_used Board.newTask press', 'control_used Board.name type', 'control_used Board.sort choose', 'window_closed routine'])
    expect(of('control_used')[1]).toEqual({ control: 'Select.Row.onPick', of: 'Pages.AgentPage.patch_modelId', how: 'choose', screen: 'board', window: 'routine' })
    expect(of('control_used')[0]).not.toHaveProperty('window')
    const at = keptUsage().map((e) => e.at)
    expect(new Set(at).size).toBe(at.length) // no two at once: their order is in their times
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(JSON.stringify(keptUsage())).not.toContain('Ana')
  })

  it('is handed over with how long ago each was', () => {
    full()
    go({ kind: 'board' })
    wait(4_000)
    press('nomeado')
    wait(1_000)
    sendUsage()
    const { events } = (call.mock.calls[0] as unknown as [string, { events: { name: string; ago: number }[] }])[1]
    expect(events.map((e) => [e.name, e.ago])).toEqual([['screen_opened', 5_000], ['control_used', 1_000]])
  })

  it('is not kept with a yes to less', () => {
    go({ kind: 'board' })
    press('nomeado')
    openedWindow('routine')
    expect(keptUsage()).toEqual([])
  })

  it('of the introduction waits for its answer, apart', () => {
    full({ telemetryOn: false, telemetryFull: false, onboarding: { done: false } })
    onboardingStep('goal', 'viewed')
    press('nomeado')
    expect(keptUsage()).toEqual([])
    expect(keptControls()).toEqual([{ control: 'Board.newTask', how: 'press', step: 'goal' }])
    finishOnboarding(false, 'leve', undefined)
    expect(keptControls()).toEqual([])
    expect(call).not.toHaveBeenCalled()
  })

  it('knows the screen that makes an agent, however it is opened', () => {
    expect([{ kind: 'tuca' }, { kind: 'tuca', making: true }, { kind: 'tuca', byHand: true }].map((v) => screenOf({ ...state, view: v as View }))).toEqual(['chat_tuca', 'agent_new', 'agent_new'])
  })
})

describe('the panel beside the conversation', () => {
  const show = (panel: State['panel']): void => {
    state = { ...state, panel }
    changed()
  }

  it('of a piece of work is a window: how long it stayed open, and whether anything in it was used', () => {
    const stop = startUsage()
    go({ kind: 'conversation', id: 'geral' })
    show({ kind: 'work', job: 'segredo', token: 1 })
    wait(3_000)
    press('fechar')
    show(null)
    show({ kind: 'work', job: 'segredo', token: 2 })
    show({ kind: 'work', job: 'outro', token: 3 }) // another work in the same panel
    wait(4_000)
    press('linha')
    show({ kind: 'picture', id: 'segredo' })
    wait(2_000)
    show(null)
    expect(of('window_closed')).toEqual([
      { window: 'work', screen: 'chat_channel', seconds: 3, used: false },
      { window: 'work', screen: 'chat_channel', seconds: 4, used: true },
      { window: 'picture', screen: 'chat_channel', seconds: 2, used: false }
    ])
    // Which button opened the work is said by the button; no event goes without a name.
    expect(of('feature_used').map((e) => e['feature'])).toEqual(['code_line', 'picture_open'])
    expect(JSON.stringify(keptUsage())).not.toMatch(/segredo|outro/)
    stop()
  })

  it('counts a change asked for by pointing, never what it says', () => {
    askedForChange('code', 3, 2)
    askedForChange('picture', 1)
    expect(of('change_asked')).toEqual([{ on: 'code', notes: 3, files: 2 }, { on: 'picture', notes: 1 }])
  })
})

describe('what is kept and sent', () => {
  it('is nothing while the data is off, or during the introduction', () => {
    for (const p of [{ telemetryOn: false }, { onboarding: { done: false } }] as Partial<Settings>[]) {
      state = { ...state, settings: settings(p) }
      go({ kind: 'board' })
      press('botao')
      go({ kind: 'org' })
      openedWindow('routine')(true)
      expect(keptUsage()).toEqual([])
    }
    sendUsage()
    expect(call).not.toHaveBeenCalled()
  })

  it('goes in one call, and a minute holds only so many', () => {
    go({ kind: 'board' })
    for (let i = 0; i < 300; i++) used('look_try')
    expect(keptUsage()).toHaveLength(240)
    sendUsage()
    expect(call).toHaveBeenCalledTimes(1)
    expect(call.mock.calls[0]).toEqual(['trackUsage', { events: expect.any(Array) }])
    sendUsage()
    sendUsage()
    expect(keptUsage()).toEqual([])
    wait(61_000)
    used('look_try')
    expect(keptUsage()).toHaveLength(1)
  })
})
