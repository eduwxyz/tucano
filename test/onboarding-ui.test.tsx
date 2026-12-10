// The first run on screen: nothing set up (ChatGPT and Claude to set up here, or what to subscribe
// to), found ready (tested, in three clicks), the Tuca's question and the agent it makes, the first
// message left in #geral; someone invited and their welcome; the short sidebar of a new install and
// the missions. The core is a stand-in: what's sent to it is what's checked.
import { parseHTML } from 'linkedom'
import { act, useEffect, useState } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, EngineId, EngineStatus, Person, Settings } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: true }) })
Object.assign(window, { tucano: {} })
// The conversation under "Ajustar com o Tuca" watches its size.
Object.assign(globalThis, { ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} } })
// React reads typing from the input event only where the document says it has one (linkedom doesn't).
Object.assign(document, { oninput: null })

vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
// The Loja over the test catalog: the one the app ships is empty while its items are chosen (test/fixtures/store.ts).
vi.mock('../src/shared/store', async (original) => ({ ...(await original<typeof import('../src/shared/store')>()), ...(await import('./fixtures/store')).fixtureStore() }))
// The opening animation: done at once.
vi.mock('../src/renderer/src/components/Splash', () => ({
  Splash: ({ onDone }: { onDone: () => void }) => {
    useEffect(onDone, [onDone])
    return null
  }
}))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    getState: () => fake,
    refreshEngines: vi.fn(),
    testEngine: vi.fn(async () => ({ ok: true, seconds: 1.2, message: 'ok' })),
    harnessMcps: vi.fn(async () => [{ key: 'claude:linear', name: 'Linear', address: 'https://mcp.linear.app/mcp', kind: 'remote', harnesses: ['claude'], added: false }]),
    importHarnessMcp: vi.fn(async () => 'c1'),
    localSkills: vi.fn(async () => [{ source: '/s/a', name: 'a', description: '', origin: 'Claude Code', scripts: false, bodyLength: 10 }]),
    linkSkill: vi.fn(async () => ({})),
    engineModels: vi.fn(async () => ({ models: [] })),
    setupEngine: vi.fn(async (engine: string) => ({ engine, step: 'install', state: 'running' })),
    engineSetupState: vi.fn(async () => null),
    newChannel: vi.fn(async () => 'ch1'),
    ensureTuca: vi.fn(async () => ({ conversationId: 't1' })),
    saveAgent: vi.fn(async () => {}),
    updateSettings: vi.fn(),
    toast: vi.fn(),
    navigate: vi.fn(),
    setMyName: vi.fn(async () => {}),
    openExternal: vi.fn(),
    loginEngine: vi.fn(async () => ({ opened: true, command: 'pi' })),
    voiceStatus: vi.fn(() => new Promise(() => {}))
  }
})
const store = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { Intro, GuestWelcome, foundTitle, continueLabel, leftOut } = await import('../src/renderer/src/components/Intro')
const { Sidebar } = await import('../src/renderer/src/components/Sidebar')
const { SidebarParts } = await import('../src/renderer/src/components/Workspaces')
const { Hub } = await import('../src/renderer/src/components/Hubs')
const { MissionsPage } = await import('../src/renderer/src/components/Missions')
const { Dialogs } = await import('../src/renderer/src/components/Dialogs')
const { askBody, askTitle, TourOffer } = await import('../src/renderer/src/components/Coach')
const { typeFirstMessage } = await import('../src/renderer/src/components/IntroHandoff')
const { composerDraft } = await import('../src/renderer/src/components/Conversation')

const off = (): EngineStatus => ({ installed: false, loggedIn: false })
const engines = (p: Partial<Record<EngineId, EngineStatus>> = {}): Settings['engines'] => ({ claude: off(), codex: off(), opencode: off(), pi: off(), antigravity: off(), cursor: off(), grok: off(), cline: off(), hermes: off(), endpoint: off(), ...p })

let root: Root
const base = (await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')).getState()
const ana: Person = { id: 'ana', name: 'Eduardo', role: 'owner', about: '' }
function state(p: Omit<Partial<State>, 'settings'> & { settings?: Partial<Settings> } = {}): State {
  return { ...base, ready: true, people: [], you: 'ana', agents: [], connectors: [], conversations: [], messages: {}, approvals: [], memories: [], routines: [], skills: [], tabs: {}, view: { kind: 'approvals' }, ...p, settings: { ...base.settings, workspaceName: 'Carol', engines: engines(), onboarding: { done: false, fresh: true }, ...p.settings } } as State
}

beforeEach(() => {
  fake = state()
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

const text = (): string => document.body.textContent ?? ''
const tick = (): Promise<void> => act(async () => new Promise((r) => setTimeout(r, 10)))
const button = (name: RegExp): HTMLButtonElement => {
  const b = [...document.querySelectorAll('button')].find((x) => name.test((x.textContent ?? '').trim()) && !x.disabled)
  if (!b) throw new Error(`no enabled button ${name}: ${[...document.querySelectorAll('button')].map((x) => `${x.textContent}${x.disabled ? '(off)' : ''}`).join(' | ')}`)
  return b as HTMLButtonElement
}
const click = async (name: RegExp | Element): Promise<void> => {
  const b = name instanceof RegExp ? button(name) : name
  await act(async () => void b.dispatchEvent(new window.Event('click', { bubbles: true })))
  await tick()
}
// Typing as React sees it: the value set past React's own tracker, then the input event.
const type = async (input: HTMLInputElement, value: string): Promise<void> => {
  let proto: object | null = Object.getPrototypeOf(input)
  let set: ((v: string) => void) | undefined
  while (proto && !set) (set = Object.getOwnPropertyDescriptor(proto, 'value')?.set), (proto = Object.getPrototypeOf(proto))
  await act(async () => {
    set!.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
const render = async (node: React.ReactNode): Promise<void> => {
  await act(async () => root.render(node))
  await tick()
}

describe('the first run', () => {
  it('with nothing set up: ChatGPT and Claude, set up here, or what to subscribe to; the escape hatch stays', async () => {
    await render(<Intro />)
    expect(text()).toContain('Seu time de IA')
    await click(/^Começar$/)
    // Nothing installed: the three ways to use the Tucano first; free goes on as always.
    expect(text()).toContain('Como você quer usar o Tucano?')
    await click(/^Usar grátis$/)
    expect(text()).toContain('Conectar a IA')
    expect(text()).toContain('O login é feito no site deles. O Tucano nunca vê a sua senha.')
    expect(text()).toContain('Uso OpenRouter, Ollama, chave de API, gateway da empresa ou outro programa')
    await click(/Não assino nenhuma/)
    expect(text()).toContain('você paga direto pra empresa, não pro Tucano')
    await click(button(/Ver os planos/))
    expect(store.openExternal).toHaveBeenCalledWith('https://chatgpt.com/pricing')
    await click(/ChatGPT/)
    expect(store.setupEngine).toHaveBeenCalledWith('codex')
    expect(text()).toContain('Preparando tudo no seu computador')
    expect(text()).toContain('Testar com uma resposta de verdade')
    // No jargon on the guided path.
    expect(text()).not.toMatch(/\b(MCP|harness|roteamento)\b/)
  })

  it('found ready: tested with a real reply, tools and skills to bring, the models picked; three clicks to the agent', async () => {
    fake = state({ settings: { engines: engines({ claude: { installed: true, loggedIn: true, route: 'plan', account: 'Plano Claude Max' } }) } })
    await render(<Intro />)
    await click(/^Começar$/)
    await tick()
    expect(text()).toContain('Achei 1 pronto pra usar')
    expect(store.testEngine).toHaveBeenCalledWith('haiku')
    expect(text()).toContain('Plano Claude Max · respondeu em 1,2 s')
    expect(text()).toContain('Também achei')
    expect(text()).toContain('Trazer 1 ferramenta do Claude Code')
    expect(text()).not.toContain('Linear')
    await click(/^ver qual$/)
    expect(text()).toContain('Linear')
    expect(text()).toContain('Modelos dos bastidores: Haiku pra escolher quem responde e pra memória.')
    // "Trocar": the two jobs as cards, each with its model and how quick it is, opening the app's Select.
    await click(/^Trocar$/)
    expect([...document.querySelectorAll('.intro-job__title')].map((x) => x.textContent)).toEqual(['Escolhe quem responde', 'Cuida da memória'])
    expect([...document.querySelectorAll('.intro-job b')].map((x) => x.textContent)).toEqual(['Haiku', 'Haiku'])
    expect([...document.querySelectorAll('.intro-job__tag')].map((x) => x.textContent)).toEqual(['rápido', 'rápido'])
    expect(document.querySelectorAll('.intro-job .select__trigger')).toHaveLength(2)
    expect(text()).not.toMatch(/\bMCP\b/)
    await click(/^Continuar$/)
    expect(store.importHarnessMcp).toHaveBeenCalledWith('claude:linear')
    expect(store.linkSkill).toHaveBeenCalledWith('/s/a')
    // Who the Tuca is, what comes first, then the question; the detailed form is the grid's last tile.
    expect(text()).toContain('Oi, Carol! Eu sou o Tuca. Você me diz o que precisa, e eu chamo o agente certo pra fazer.')
    expect(text()).toContain('Agora vamos criar o seu primeiro agente: um ajudante que cuida de uma parte do seu dia.')
    expect(document.querySelector('.intro-bubble.is-strong')?.textContent).toBe('Com o que ele vai te ajudar primeiro?')
    expect(document.querySelector('.intro-tiles > :last-child')?.textContent).toBe('Montar do zero · você escreve o que ele faz')
    expect(text()).not.toContain('Prefiro configurar do zero')
    await click(/Organizar minha semana/)
    expect(text()).toContain('O que Lia faz por você')
    expect(text()).toContain('Quanto Lia faz por conta própria?')
    expect(text()).toContain('Ver as suas tarefas no Todoist')
    expect(button(/^Personalizar$/)).toBeTruthy()
    expect(text()).not.toMatch(/Google/)
    await click(/Chamar Lia pro time/)
    await act(async () => new Promise((r) => setTimeout(r, 700)))
    // Last: how to see it. A harness was found here, so Completo comes recommended.
    expect(text()).toContain('Como você quer ver o Tucano?')
    expect(document.querySelector('.intro-view.is-on')?.textContent).toMatch(/^Completo/)
    // Beside it, the face picked: its picture (light, here) and one line; the picture follows the choice.
    expect(document.querySelector('.intro-preview__kicker')?.textContent).toBe('Prévia · Completo')
    expect(document.querySelector('.intro-preview__shot img')?.getAttribute('src')).toMatch(/completo-pt-(light|dark)\.webp$/)
    expect(text()).toContain('Canais, agentes, aprovações e as ferramentas de cada um, tudo à mão.')
    expect(text()).toContain('Dá pra trocar quando quiser, em Ajustes.')
    expect(document.querySelector('.intro-bubble')).toBeNull()
    await click(document.querySelector('.intro-view:not(.is-on)')!)
    expect(document.querySelector('.intro-preview__kicker')?.textContent).toBe('Prévia · Leve')
    expect(document.querySelector('.intro-preview__shot img')?.getAttribute('src')).toMatch(/leve-pt-(light|dark)\.webp$/)
    expect(text()).toContain('Só o dia a dia: o que precisa de você, o que o time fez e os seus arquivos.')
    await click(document.querySelector('.intro-view:not(.is-on)')!)
    expect(store.updateSettings).not.toHaveBeenCalledWith(expect.objectContaining({ onboarding: expect.objectContaining({ done: true }) }))
    await click(/^Entrar$/)
    expect(store.newChannel).toHaveBeenCalledWith('geral')
    const [saved, channels] = vi.mocked(store.saveAgent).mock.calls[0]! as [Agent, string[]]
    expect(channels).toEqual(['ch1'])
    // Safe by default: the web the goal needs, no computer, no browser of its own.
    expect(saved).toMatchObject({ name: 'Lia', handle: 'lia', web: true, computer: false, browser: false, modelId: 'sonnet' })
    // Normal, the recommended answer, untouched: the agent follows Settings ("Padrão").
    expect(saved.autonomy).toBeUndefined()
    // The models picked behind the scenes, and no tour: it waits in the sidebar until asked for.
    expect(store.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ routerModel: 'haiku', memoryModel: 'haiku', viewMode: 'completo', onboarding: { fresh: true, done: true, channel: 'ch1' } }))
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'ch1' })
  })

  it('nothing installed: the plans side by side; Pro opens its waitlist and takes the cloud link', async () => {
    await render(<Intro />)
    await click(/^Começar$/)
    expect(text()).toContain('Como você quer usar o Tucano?')
    expect(text()).toContain('de dois jeitos')
    for (const plan of ['Grátis', 'Pro', 'R$ 0', 'R$ 99', 'Só com o computador ligado', 'Trabalha com o computador desligado']) expect(text()).toContain(plan)
    // Pro + AI isn't sold yet: no card for it, and nothing that opens its payment.
    for (const gone of ['Pro + IA', 'R$ 189', 'IA inclusa']) expect(text()).not.toContain(gone)
    // Pro comes by invite for now: no payment is promised, the waitlist opens.
    expect(text()).toContain('O Pro entra por convite')
    await click(/^Entrar na lista do Pro$/)
    expect(store.openExternal).toHaveBeenCalledWith('https://tucano.sh/pro/#lista')
    expect(text()).toContain('Falta entrar na lista')
    expect(text()).not.toContain('Abri o pagamento')
    expect(text()).toContain('Cole aqui o link do seu Tucano na nuvem')
    await click(/Usar grátis neste computador por enquanto/)
    expect(text()).toContain('Conectar a IA')
    expect(text()).not.toContain('Conhecer o Tucano Pro')
  })

  it('a harness installed, even without its login: no plans, as today, with a discreet line about Pro', async () => {
    fake = state({ settings: { engines: engines({ codex: { installed: true, loggedIn: false } }) } })
    await render(<Intro />)
    await click(/^Começar$/)
    expect(text()).not.toContain('Como você quer usar o Tucano?')
    expect(text()).toContain('Conectar a IA')
    expect(text()).toContain('Tem muita gente deixando o Tucano na nuvem')
    await click(button(/Conhecer o Tucano Pro/))
    expect(store.openExternal).toHaveBeenCalledWith('https://tucano.sh/pro/')
  })

  it('a harness that fails its test says why in one line, and the one that works carries on', async () => {
    const expired = 'OAuth refresh failed for anthropic: 400 {"error":"invalid_grant","message":"Refresh token expired"}\n    at postJson (file:///opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/auth.js:1:1)'
    vi.mocked(store.engineModels).mockImplementation(async (e: string) => ({ models: e === 'pi' ? ['anthropic/claude-haiku-4-5'] : [] }))
    vi.mocked(store.testEngine).mockImplementation(async (m: string) => (m.startsWith('pi') ? { ok: false, message: expired } : { ok: true, seconds: 1.2, message: 'ok' }))
    fake = state({ settings: { engines: engines({ claude: { installed: true, loggedIn: true, route: 'plan', account: 'Plano Claude Max' }, pi: { installed: true, loggedIn: true, route: 'providers', account: 'Anthropic' } }) } })
    await render(<Intro />)
    await click(/^Começar$/)
    await tick()
    await tick()
    expect(text()).toContain('O login da Anthropic no Pi expirou. Entre de novo no Pi pra usar.')
    // The raw text only inside "Ver detalhes".
    expect(document.querySelector('.engine-problem__line')!.textContent).not.toMatch(/file:|node_modules/)
    expect(document.querySelector('.engine-problem__more pre')!.textContent).toContain('at postJson')
    expect(document.querySelector('.intro-row.is-failed')).not.toBeNull()
    expect(text()).toContain('Pi fica de fora por agora')
    // Only what answered counts: Claude Code, not the Pi that failed.
    expect(text()).toContain('Achei 1 pronto pra usar')
    await click(/^Entrar de novo$/)
    expect(store.loginEngine).toHaveBeenCalledWith('pi')
    const before = vi.mocked(store.testEngine).mock.calls.length
    await click(/^Tentar de novo$/)
    expect(vi.mocked(store.testEngine).mock.calls.length).toBe(before + 1)
    expect(button(/^Continuar com Claude Code$/)).toBeTruthy()
    vi.mocked(store.engineModels).mockImplementation(async () => ({ models: [] }))
    vi.mocked(store.testEngine).mockImplementation(async () => ({ ok: true, seconds: 1.2, message: 'ok' }))
  })

  it('counts only what answered, says so while testing, and names who goes on', () => {
    expect(foundTitle(0, 2)).toBe('Testando o que achei…')
    expect(foundTitle(3, 0)).toBe('Achei 3 prontos pra usar')
    expect(foundTitle(1, 0)).toBe('Achei 1 pronto pra usar')
    expect(foundTitle(0, 0)).toBe('Nenhum respondeu ao teste')
    expect(continueLabel(['claude'])).toBe('Continuar com Claude Code')
    expect(continueLabel(['claude', 'codex', 'opencode'])).toBe('Continuar com os 3')
    expect(continueLabel([])).toBe('Continuar')
    expect(leftOut(['pi'])).toBe('Pi fica de fora por agora; dá pra arrumar em Configurações.')
    expect(leftOut(['opencode', 'pi'])).toBe('OpenCode e Pi ficam de fora por agora; dá pra arrumar em Configurações.')
    setLang('en')
    expect(foundTitle(1, 0)).toBe('Found 1 ready to use')
    expect(foundTitle(2, 0)).toBe('Found 2 ready to use')
    expect(continueLabel(['claude', 'codex'])).toBe('Continue with these 2')
    setLang('pt')
  })

  it("makes the agent from the person's own words", async () => {
    fake = state({ settings: { engines: engines({ codex: { installed: true, loggedIn: true, route: 'plan' } }) } })
    await render(<Intro />)
    await click(/^Começar$/)
    await click(/^Continuar$/)
    const input = document.querySelector<HTMLInputElement>('#intro-say')!
    await type(input, 'responder clientes da minha loja no Instagram')
    await act(async () => void document.querySelector('form.intro-say')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })))
    await tick()
    expect(text()).toContain('O que Duda faz por você')
    expect(text()).toContain('Ajuda a responder os seus clientes')
  })

  it('"Montar do zero" opens the detailed form', async () => {
    fake = state({ settings: { engines: engines({ claude: { installed: true, loggedIn: true, route: 'plan' } }) } })
    await render(<Intro />)
    await click(/^Começar$/)
    await click(/^Continuar$/)
    await click(/^Montar do zero/)
    expect(text()).toContain('Quem vai trabalhar com você?')
  })
})

describe('how far the agent goes on its own', () => {
  const ready = (): State => state({ settings: { engines: engines({ claude: { installed: true, loggedIn: true, route: 'plan' } }) } })
  const toAgent = async (): Promise<void> => {
    await render(
      <>
        <Intro />
        <Dialogs />
      </>
    )
    await click(/^Começar$/)
    await click(/^Continuar$/)
    await click(/Organizar minha semana/)
  }
  const rows = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.autonomy-pick__row')]
  const picked = (): string => rows().find((r) => r.getAttribute('aria-checked') === 'true')?.textContent ?? ''
  const hint = (): string => document.querySelector('.autonomy-pick__hint')?.textContent ?? ''
  const create = async (): Promise<Agent> => {
    await click(/Chamar Lia pro time/)
    await act(async () => new Promise((r) => setTimeout(r, 700)))
    return vi.mocked(store.saveAgent).mock.calls[0]![0] as Agent
  }

  it('asks it on the agent, with Normal picked and recommended, and no lock line', async () => {
    fake = ready()
    await toAgent()
    expect(text()).toContain('Quanto Lia faz por conta própria?')
    expect(text()).not.toContain('pede o seu ok')
    expect(rows().map((r) => r.textContent)).toEqual(['Me pergunta antes de mudar qualquer coisa', 'Faz o dia a dia por conta própria e pergunta antes do que importaRecomendado', 'Faz tudo por conta própria, até enviar e pagar'])
    expect(picked()).toContain('Faz o dia a dia')
    expect(hint()).toContain('Pede antes de enviar, apagar, publicar, pagar')
  })

  it('creates the agent with Careful when that is the answer, and the hint follows', async () => {
    fake = ready()
    await toAgent()
    await click(rows()[0]!)
    expect(picked()).toContain('Me pergunta antes')
    expect(hint()).toContain('Pede antes de escrever num app')
    expect((await create()).autonomy).toBe('careful')
  })

  it('asks the same confirmation as Settings before No guardrails; cancelled, nothing changes', async () => {
    fake = ready()
    await toAgent()
    await click(rows()[2]!)
    expect(text()).toContain('Deixar agir sem travas?')
    expect(text()).toContain('Envia, apaga, publica, paga e clica sem te perguntar.')
    await click(/^Cancelar$/)
    expect(text()).not.toContain('Deixar agir sem travas?')
    expect(picked()).toContain('Faz o dia a dia')
    await click(rows()[2]!)
    await click(/^Sem travas$/)
    expect(picked()).toContain('Faz tudo por conta própria')
    expect(hint()).toContain('Ainda pede o que é de alto risco')
    expect((await create()).autonomy).toBe('free')
  })

  it('keeps Normal as the agent\'s own when Settings say otherwise', async () => {
    fake = ready()
    fake.settings.autonomy = 'careful'
    await toAgent()
    expect(picked()).toContain('Faz o dia a dia')
    expect((await create()).autonomy).toBe('normal')
  })

  it('is also in the detailed form, from "Montar do zero"', async () => {
    fake = ready()
    await render(
      <>
        <Intro />
        <Dialogs />
      </>
    )
    await click(/^Começar$/)
    await click(/^Continuar$/)
    await click(/^Montar do zero/)
    await click(/^Continuar$/)
    expect(text()).toMatch(/Quanto .+ faz por conta própria\?/)
    expect(picked()).toContain('Faz o dia a dia')
    expect(text()).not.toContain('Nada disso acontece sem o seu ok')
  })

  it('"Personalizar" keeps the answer when his version is used', async () => {
    const tuca = { id: 'tuca', kind: 'tuca', name: 'Tuca', handle: 'tuca', role: '', color: 'amber', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1, used: 0, grants: {}, memory: 'auto', computer: false, archived: false } as Agent
    const draft = { name: 'Lia', role: 'Agenda', color: 'violet', instructions: 'Organiza a semana, com mais calma.', modelId: 'sonnet', effort: 'low', web: true, grants: {} }
    const proposal = { id: 'm1', conversationId: 't1', author: { kind: 'agent', id: 'tuca' }, text: 'Assim?', at: 1, run: { status: 'done', steps: [], agentDraft: draft } } as unknown as State['messages'][string][number]
    fake = state({ agents: [tuca], conversations: [{ id: 't1', kind: 'dm', name: 'Tuca', members: ['tuca'] } as State['conversations'][number]], messages: { t1: [proposal] }, settings: { engines: engines({ claude: { installed: true, loggedIn: true, route: 'plan' } }) } })
    await toAgent()
    await click(rows()[0]!)
    await click(/^Personalizar$/)
    await click(/Usar esse agente/)
    expect(text()).toContain('O que Lia faz por você')
    expect(picked()).toContain('Me pergunta antes')
    const saved = await create()
    expect(saved).toMatchObject({ instructions: 'Organiza a semana, com mais calma.', autonomy: 'careful' })
  })

  it("the tour's balloon promises only what the level does", () => {
    expect(askTitle('Lia')).toBe('Quando Lia precisar de você, pede aqui.')
    expect(askBody('careful')).toContain('Antes de mudar qualquer coisa')
    expect(askBody('normal')).toContain('Antes de enviar, apagar, publicar ou pagar')
    expect(askBody('free')).toContain('só pede o que é de alto risco')
    expect(askBody('free')).toContain('depois de ler algo de fora')
    expect(askBody('free', false)).not.toContain('de fora')
    for (const l of ['careful', 'normal', 'free'] as const) expect(askTitle('Lia') + askBody(l)).not.toMatch(/Nada acontece sem você/)
  })
})

describe('someone invited to a team', () => {
  const lia: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: 'Pesquisa e resume', color: 'violet', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1, used: 0, grants: {}, memory: 'auto', computer: false, archived: false }
  const marina: Person = { id: 'mar', name: 'Marina', role: 'member', about: '' }

  it('says who invited them, shows the team and the deal, and starts the short tour', async () => {
    fake = state({ people: [ana, marina, { id: 'rafa', name: 'Rafa', role: 'member', about: '' }], you: 'mar', agents: [lia], settings: { workspaceLabel: 'Agência Norte', onboarding: { done: true, guest: { by: 'Eduardo' } } } })
    await render(<GuestWelcome />)
    expect(text()).toContain('Eduardo te chamou pro time')
    expect(text()).toContain('Agência Norte')
    expect(text()).toContain('Pesquisa e resume')
    expect(text()).toContain('Eduardo e Rafa já estão aqui')
    expect(text()).toContain('O que você fala direto com um agente só você lê. Nem Eduardo.')
    expect(text()).toContain('Nos canais, o time todo vê.')
    expect(text()).toContain('Os agentes pedem o ok de quem decide antes do que o time combinou.')
    await click(/^Atendimento$/)
    await click(/Entrar no time/)
    expect(store.setMyName).toHaveBeenCalledWith('Marina', 'Atendimento')
    expect(store.updateSettings).toHaveBeenCalledWith({ onboarding: { done: true, tour: { done: ['first'] } } })
  })
})

describe('after the introduction', () => {
  const geral = { id: 'ch1', kind: 'channel', name: 'geral', members: ['a1'] } as State['conversations'][number]
  const mine = { id: 'm1', conversationId: 'ch1', author: { kind: 'person', id: 'ana' }, text: '@lia oi', at: 1 } as unknown as State['messages'][string][number]

  it('offers the tour instead of starting it, from the first mark still due', async () => {
    fake = state({ conversations: [geral], messages: { ch1: [mine] }, settings: { onboarding: { done: true, channel: 'ch1' } } })
    await render(<TourOffer />)
    expect(text()).toContain('Fazer o tour · 1 min')
    await click(/Fazer o tour/)
    // The first message already went: the tour picks up after it, where it is.
    expect(store.updateSettings).toHaveBeenCalledWith({ onboarding: { done: true, channel: 'ch1', tour: { done: ['first'] } } })
    expect(store.navigate).not.toHaveBeenCalled()
  })

  it('opens #geral for the first message when it was never sent', async () => {
    fake = state({ conversations: [geral], settings: { onboarding: { done: true, channel: 'ch1' } } })
    await render(<TourOffer />)
    await click(/Fazer o tour/)
    expect(store.updateSettings).toHaveBeenCalledWith({ onboarding: { done: true, channel: 'ch1', tour: { done: [] } } })
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'ch1' })
  })

  it('can be dismissed, and is gone once the tour was taken, skipped, or on an install from before', async () => {
    fake = state({ settings: { onboarding: { done: true, channel: 'ch1' } } })
    await render(<TourOffer />)
    await click(document.querySelector<HTMLButtonElement>('.tour-offer__x')!)
    expect(store.updateSettings).toHaveBeenCalledWith({ onboarding: { done: true, channel: 'ch1', tour: { done: [], skipped: true } } })
    for (const onboarding of [{ done: true, tour: { done: [] } }, { done: true, tour: { skipped: true } }, undefined, { done: false }]) {
      fake = state({ settings: { onboarding } })
      await render(<TourOffer />)
      expect(document.querySelector('.tour-offer')).toBeNull()
    }
  })

  it('types the first message into #geral and sends it the way the person would', async () => {
    // A channel of its own: the introduction above left its first message on its way to ch1.
    fake = state({ conversations: [{ ...geral, id: 'ch9' }], view: { kind: 'conversation', id: 'ch9' } })
    const sent: string[] = []
    function Field(): React.ReactNode {
      const [v, setV] = useState('')
      return (
        <main className="main">
          <div className="composer">
            <textarea value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (sent.push(v), setV(''))} />
          </div>
        </main>
      )
    }
    await render(<Field />)
    await act(async () => typeFirstMessage('ch9', '@lia me ajuda a planejar a semana.', 0))
    await act(async () => new Promise((r) => setTimeout(r, 60)))
    expect(sent).toEqual(['@lia me ajuda a planejar a semana.'])
  })

  it('leaves the first message waiting, unsent, when the channel never opens', async () => {
    vi.useFakeTimers()
    try {
      fake = state({ conversations: [geral], view: { kind: 'approvals' } })
      typeFirstMessage('ch2', '@lia oi', 0)
      await vi.advanceTimersByTimeAsync(4500)
      expect(composerDraft('ch2')).toBe('@lia oi')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the sidebar and the missions', () => {
  const geral = { id: 'ch1', kind: 'channel', name: 'geral', members: ['a1'] } as State['conversations'][number]
  const lia: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: 'Agenda', color: 'violet', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1, used: 0, grants: {}, memory: 'auto', computer: false, archived: false }
  const labels = (): string[] => [...document.querySelectorAll('.nav-item__label')].map((x) => x.textContent ?? '')

  // The workspace's name at the top opens its menu; Conectores and Configurações sit at the foot.
  const openMenu = (): Promise<void> => click(document.querySelector('.workspace-picker__button')!)
  const menuItems = (): string[] => [...document.querySelectorAll('[role="menu"] .menu__item')].map((x) => x.textContent ?? '')
  const tabs = (): string[] => [...document.querySelectorAll('.hub__tab')].map((x) => x.textContent ?? '')

  it('starts short on a new install: the Tuca, what waits on you, the channel, the agent, the missions; Conectores and the settings at the foot', async () => {
    fake = state({ agents: [lia], conversations: [geral], settings: { onboarding: { done: true, fresh: true } } })
    await render(<Sidebar />)
    // The Tuca heads the agents, and the org chart closes them. The Loja is there from the start: no mission brings it.
    expect(labels()).toEqual(['Aprovações', 'Loja', 'geral', 'Tuca', 'Lia', 'Organograma'])
    expect(text()).toContain('Missões')
    expect(text()).toContain('Próxima: fale com Lia')
    expect(document.querySelector('.sidebar__tool--connectors')?.textContent).toBe('Conectores')
    await click(document.querySelector('.sidebar__gear')!)
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'settings' })
    await openMenu()
    expect(menuItems().join(' | ')).not.toMatch(/Conectores|Configurações/)
    // Enviar feedback is at the foot from the start, for everyone, always in sight; not in the menu.
    expect([...document.querySelectorAll('.sidebar__foot .sidebar__tool')].map((x) => x.textContent)).toEqual(['Enviar feedback', 'Conectores', 'Cofre'])
    expect(menuItems()).not.toContain('Enviar feedback')
  })

  it('grows as missions bring parts, tagged new until opened', async () => {
    fake = state({ agents: [lia], conversations: [geral], connectors: [{ id: 'c1' } as State['connectors'][number]], settings: { onboarding: { done: true, fresh: true } } })
    await render(<Sidebar />)
    expect(text()).toContain('Você liberou Conectores')
    const connectors = document.querySelector('.sidebar__tool--connectors')!
    expect(connectors.textContent).toContain('NOVO')
    await click(connectors)
    expect(store.updateSettings).toHaveBeenCalledWith({ onboarding: { done: true, fresh: true, seen: ['connectors'] } })
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'connectors' })
  })

  it('shows a hub once one of its tabs is unlocked, and then with all its tabs', async () => {
    // Something on autopilot: Rotinas is unlocked, so Operação shows whole; nothing of Conhecimento is.
    const routine = { id: 'r1' } as State['routines'][number]
    fake = state({ agents: [lia], conversations: [geral], routines: [routine], settings: { onboarding: { done: true, fresh: true } } })
    await render(<Sidebar />)
    expect(labels()).toEqual(['Aprovações', 'Operação', 'Loja', 'geral', 'Tuca', 'Lia', 'Organograma'])
    expect(document.querySelector('[data-hub="operations"]')?.textContent).toContain('NOVO')
    await render(<Hub tab="routines">{null}</Hub>)
    expect(tabs()).toEqual(['RotinasNOVO', 'Boletim', 'Uso e limites'])
    expect(document.querySelector('.hub__title')?.textContent).toBe('Operação')
    // Opened, it stops being new.
    expect(store.updateSettings).toHaveBeenCalledWith({ onboarding: { done: true, fresh: true, seen: ['routines'] } })
  })

  it('is whole for someone who already used Tucano, and after "Mostrar tudo de uma vez"', async () => {
    for (const onboarding of [undefined, { done: true }, { done: true, fresh: true, showAll: true }]) {
      fake = state({ agents: [lia], conversations: [geral], settings: { onboarding } })
      await render(<Sidebar />)
      expect(labels()).toEqual(expect.arrayContaining(['Conhecimento', 'Operação']))
      expect(document.querySelector('.sidebar__tool--connectors')?.textContent).toBe('Conectores')
      await render(<Hub tab="memory">{null}</Hub>)
      expect(tabs()).toEqual(['Memória', 'Wiki', 'Skills', 'Documentos'])
      await render(<Hub tab="usage">{null}</Hub>)
      expect(tabs()).toEqual(['Rotinas', 'Boletim', 'Uso e limites'])
    }
  })

  it('lists the six missions, with what each brings, and turns the short sidebar off on request', async () => {
    fake = state({ agents: [lia], conversations: [geral], settings: { onboarding: { done: true, fresh: true } } })
    await render(<MissionsPage />)
    expect([...document.querySelectorAll('.mission > b')].map((b) => b.textContent)).toEqual(['Fale com Lia', 'Aprove algo', 'Conecte uma conta', 'Monte um segundo agente', 'Deixe algo no automático', 'Guarde algo que importa'])
    expect(text()).toContain('Libera Conectores')
    await click(/Mostrar tudo de uma vez/)
    expect(store.updateSettings).toHaveBeenCalledWith({ onboarding: { done: true, fresh: true, showAll: true } })
  })

  it('brings hidden missions back from the workspace menu', async () => {
    fake = state({ agents: [lia], conversations: [geral], settings: { onboarding: { done: true, fresh: true, checklistHidden: true } } })
    await render(<Sidebar />)
    expect(text()).not.toContain('Próxima:')
    await openMenu()
    await click(/Mostrar as missões/)
    expect(store.updateSettings).toHaveBeenCalledWith({ onboarding: { done: true, fresh: true, checklistHidden: false } })
  })
})

describe('taking items out of the top of the sidebar', () => {
  const geral = { id: 'ch1', kind: 'channel', name: 'geral', members: ['a1'] } as State['conversations'][number]
  const lia: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: 'Agenda', color: 'violet', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1, used: 0, grants: {}, memory: 'auto', computer: false, archived: false }
  const waiting = { id: 'ap1', state: 'pending', agentId: 'a1' } as State['approvals'][number]
  const labels = (): string[] => [...document.querySelectorAll('.sidebar__scroll > .top-row .nav-item__label')].map((x) => x.textContent ?? '')
  const row = (name: string): Element => [...document.querySelectorAll('.top-row')].find((r) => r.querySelector('.nav-item__label')?.textContent === name)!
  const openMenu = (): Promise<void> => click(document.querySelector('.workspace-picker__button')!)
  // Configurações › Aparência › Na barra lateral: every part, ticked while it's in the sidebar.
  const parts = (): [string, boolean][] => [...document.querySelectorAll('.sidebar-parts [role="checkbox"]')].map((x) => [x.querySelector('.sidebar-parts__text > span')?.textContent ?? '', x.getAttribute('aria-checked') === 'true'])
  const boxes = (): Element[] => [...document.querySelectorAll('.sidebar-parts [role="checkbox"]')]
  const settled = { done: true }

  it('takes an item out from itself: a right click, or its "•••", then "Tirar da barra"', async () => {
    fake = state({ agents: [lia], conversations: [geral], settings: { onboarding: settled } })
    await render(<Sidebar />)
    expect(labels()).toEqual(['Aprovações', 'Quadro', 'Conhecimento', 'Operação', 'Loja'])
    await act(async () => {
      const e = new window.Event('contextmenu', { bubbles: true, cancelable: true })
      Object.assign(e, { clientX: 40, clientY: 120 })
      row('Quadro').dispatchEvent(e)
    })
    expect([...document.querySelectorAll('.menu [role="menuitem"]')].map((x) => x.textContent)).toEqual(['Abrir', 'Tirar da barra'])
    await click(/^Tirar da barra$/)
    expect(store.updateSettings).toHaveBeenCalledWith({ sidebarHidden: ['board'] })
    // The toast takes it back at once.
    expect(store.toast).toHaveBeenCalledWith('Quadro saiu da barra.', expect.objectContaining({ label: 'Desfazer' }))
    fake = { ...fake, settings: { ...fake.settings, sidebarHidden: ['board'] } }
    ;(vi.mocked(store.toast).mock.calls[0]![1] as { run: () => void }).run()
    expect(store.updateSettings).toHaveBeenLastCalledWith({ sidebarHidden: [] })
    // The "•••" opens the same menu.
    await click(row('Operação').querySelector('.top-row__more')!)
    expect(document.querySelector('.menu')?.textContent).toContain('Tirar da barra')
  })

  it('leaves out what was taken out, and lists everything in the settings to bring it back', async () => {
    fake = state({ agents: [lia], conversations: [geral], settings: { onboarding: settled, sidebarHidden: ['board', 'operations'] } })
    await render(<Sidebar />)
    expect(labels()).toEqual(['Aprovações', 'Conhecimento', 'Loja'])
    // The workspace menu no longer has the list, nor the theme (both in Configurações › Aparência).
    await openMenu()
    expect(document.querySelectorAll('[role="menuitemcheckbox"]')).toHaveLength(0)
    expect(text()).not.toMatch(/Tema escuro|Tema claro|Na barra/)
    await render(<SidebarParts />)
    expect(parts()).toEqual([['Tuca', true], ['Aprovações', true], ['Quadro', false], ['Conhecimento', true], ['Operação', false], ['Loja', true]])
    expect(text()).toContain('Volta quando algo espera por você')
    // Ticking brings it back; unticking takes it out, without the toast: it's done where it comes back from.
    await click(boxes()[2]!)
    expect(store.updateSettings).toHaveBeenCalledWith({ sidebarHidden: ['operations'] })
    await click(boxes()[0]!)
    expect(store.updateSettings).toHaveBeenCalledWith({ sidebarHidden: ['board', 'operations', 'tuca'] })
    expect(store.toast).not.toHaveBeenCalled()
  })

  it('takes a channel out from its "•••", lists it in the settings, and brings it back while something waits in it', async () => {
    const dados = { id: 'ch2', kind: 'channel', name: 'dados', members: ['a1'] } as State['conversations'][number]
    const channels = (): string[] => [...document.querySelectorAll('.channel-row .nav-item__label')].map((x) => x.textContent ?? '')
    fake = state({ agents: [lia], conversations: [geral, dados], settings: { onboarding: settled, sidebarHidden: ['board'] } })
    await render(<Sidebar />)
    const rowOf = (name: string): Element => [...document.querySelectorAll('.channel-row')].find((r) => r.querySelector('.nav-item__label')?.textContent === name)!
    await click(rowOf('dados').querySelector('.channel-row__more')!)
    expect([...document.querySelectorAll('.menu [role="menuitem"]')].map((x) => x.textContent)).toEqual(['Abrir', 'Tirar da barra'])
    await click(/^Tirar da barra$/)
    // Kept beside the top items taken out, by id.
    expect(store.updateSettings).toHaveBeenCalledWith({ sidebarHidden: ['board', 'channel:ch2'] })
    expect(store.toast).toHaveBeenCalledWith('#dados saiu da barra.', expect.objectContaining({ label: 'Desfazer' }))
    fake = state({ agents: [lia], conversations: [geral, dados], settings: { onboarding: settled, sidebarHidden: ['board', 'channel:ch2'] } })
    await render(<Sidebar />)
    expect(channels()).toEqual(['geral'])
    // A question waiting in it brings it back.
    const asks = { id: 'm1', conversationId: 'ch2', author: { kind: 'agent', id: 'a1' }, text: '', at: 0, run: { status: 'waiting_input', steps: [] } } as unknown as State['messages'][string][number]
    fake = { ...fake, messages: { ch2: [asks] } }
    await render(<Sidebar />)
    expect(channels()).toEqual(['geral', 'dados'])
    // The settings list it, unticked; ticking puts it back and leaves the top items as they are.
    fake = state({ agents: [lia], conversations: [geral, dados], settings: { onboarding: settled, sidebarHidden: ['board', 'channel:ch2'] } })
    await render(<SidebarParts />)
    expect(parts().at(-1)).toEqual(['#dados', false])
    await click(boxes().at(-1)!)
    expect(store.updateSettings).toHaveBeenLastCalledWith({ sidebarHidden: ['board'] })
  })

  it('brings Aprovações back by itself while something waits on the person, and says why', async () => {
    fake = state({ agents: [lia], conversations: [geral], settings: { onboarding: settled, sidebarHidden: ['approvals'] } })
    await render(<Sidebar />)
    expect(labels()).not.toContain('Aprovações')
    fake = state({ agents: [lia], conversations: [geral], approvals: [waiting], settings: { onboarding: settled, sidebarHidden: ['approvals'] } })
    await render(<Sidebar />)
    expect(labels()).toContain('Aprovações')
    expect(row('Aprovações').className).toContain('is-back')
    expect(row('Aprovações').textContent).toContain('Você tinha tirado da barra. Some de novo quando nada esperar por você.')
    expect(row('Aprovações').querySelector('.top-row__more')).toBeNull()
  })

  it('says under the top items what was taken out, and puts each back where it was on a click', async () => {
    fake = state({ agents: [lia], conversations: [geral], settings: { onboarding: settled, sidebarHidden: ['board', 'operations'] } })
    await render(<Sidebar />)
    const toggle = document.querySelector('.tucked__toggle')!
    expect(toggle.textContent).toBe('2 escondidos')
    expect(document.querySelectorAll('.tucked__item')).toHaveLength(0)
    await click(toggle)
    expect([...document.querySelectorAll('.tucked__item .nav-item__label')].map((x) => x.textContent)).toEqual(['Quadro', 'Operação'])
    await click(document.querySelectorAll('.tucked__item')[1]!)
    expect(store.updateSettings).toHaveBeenCalledWith({ sidebarHidden: ['board'] })
    // Nothing taken out, no line.
    fake = state({ agents: [lia], conversations: [geral], settings: { onboarding: settled } })
    await render(<Sidebar />)
    expect(document.querySelector('.tucked')).toBeNull()
  })

  it('brings Conhecimento back by itself while a memory suggestion waits in it', async () => {
    const suggested = { id: 'm1', state: 'pending', text: 'Ana prefere reuniões curtas' } as State['memories'][number]
    fake = state({ agents: [lia], conversations: [geral], memories: [suggested], settings: { onboarding: settled, sidebarHidden: ['knowledge'] } })
    await render(<Sidebar />)
    expect(row('Conhecimento').className).toContain('is-back')
    expect(document.querySelector('.tucked')).toBeNull() // it's in the sidebar, not among those taken out
  })

  it('keeps only what this sidebar has in the settings: no Quadro before there are agents', async () => {
    fake = state({ conversations: [geral], settings: { onboarding: settled } })
    await render(<SidebarParts />)
    expect(parts().map(([name]) => name)).not.toContain('Quadro')
  })
})
