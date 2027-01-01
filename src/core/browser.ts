// An agent's browser (spec §24): it opens pages, clicks and types like a person,
// in a Chromium of its own that the main process keeps (src/main/browser.ts).
// The agent names what to click in words or by number; the app finds it on the
// page, by its text or, when chosen, with Jev. A click that buys, publishes,
// sends or deletes something becomes an approval, like a sensitive tool.
import { randomUUID } from 'node:crypto'
import { closeSync, constants, fstatSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { JEV_CLASSIFIER, type ClassifierConfig } from '../shared/classifiers'
import { CAPTCHA_NAMES, readMoves, type CaptchaMove, type CaptchaSeen, type CaptchaVendor } from '../shared/captcha'
import { captchaRule } from '../shared/always'
import { L } from '../shared/lang'
import type { CoreEvent } from '../shared/rpc'
import { MAX_FILE_BYTES, CONTINUE_IN_DM, type Agent, type Artifact, type BrowserElement, type BrowserOp, type BrowserReply, type BrowserView } from '../shared/types'
import { laneAgent, laneKey, laneSuffix, onSite, siteOf, TEAM_LANE } from '../shared/lane'
import type { BrowserExit, ProxyWhen } from '../shared/exit'
import type { BOT_CHECK_RESULTS, BOT_CHECKS } from '../shared/usage-telemetry'
import { pageOrigin } from '../shared/vault'
import { readWall, wallNote, windowGetsPast } from '../shared/wall'
import { artifactKind } from './computer'
import type { Db } from './db'
import { downloaded, downloadsFolder, downloadsSince, listDownloads, pendingDownloads } from './downloads'
import { inside } from './exits'
import { textResult, type ToolDef } from './gateway'
import { jevBox, jevElement } from './jev'
import { PORTS } from './tunnel'

export const NAVEGADOR = 'navegador' // the "connector" of browser click approvals
export const BROWSER_CLICK = 'browser_click'
export const BROWSER_DOWNLOADS = 'browser_downloads'
export const BROWSER_ATTACH = 'browser_attach'
export const LOGIN = 'browser_login'
export const CAPTCHA = 'browser_captcha'
// What only makes sense in the app's own chat, with the person's saved logins: not on a computer lent to a server.
export const CHAT_ONLY_BROWSER_TOOLS = new Set([BROWSER_DOWNLOADS, BROWSER_ATTACH, LOGIN])

// `lane`: which profile of which agent (shared/lane.ts). Alone it is the agent's id, as it always was.
export type BrowserHost = (lane: string, op: BrowserOp, args?: Record<string, unknown>) => Promise<BrowserReply>

// Who was alone here when the first person was invited (inherit in index.ts): the profile each agent had
// until then stays theirs, under the same key, and the team's starts empty. A team from before profiles had
// owners never gets it: the profile it shared is the team's, and each person's starts empty.
export const BROWSER_OWNER = 'browserOwner'

// Which profile of an agent a piece of work uses. `person`: whose it is for, in a conversation only they
// read (their DM with the agent); unset: the team's. Alone there is one, in the folder it always had.
export const laneOf =
  (db: Pick<Db, 'teamMode' | 'meta'>) =>
  (agentId: string, person?: string): string => {
    if (!db.teamMode()) return agentId
    const first = db.meta(BROWSER_OWNER)
    if (person) return person === first ? agentId : laneKey(agentId, person)
    return first ? laneKey(agentId, TEAM_LANE) : agentId
  }

const KEYS = ['enter', 'escape', 'tab', 'backspace', 'space', 'arrowdown', 'arrowup', 'arrowleft', 'arrowright', 'pagedown', 'pageup']
// The tools, in the app's language.
export const browserTools = (): ToolDef[] => {
  const target = {
    type: 'string',
    description: L('core.browser.whatByTheTextThatShowsThe')
  }
  return [
    {
      name: 'browser_open',
      description: L('core.browser.opensAnAddressInYourBrowser'),
      inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] }
    },
    {
      name: BROWSER_CLICK,
      description: L('core.browser.clicksAnElementOfThePage'),
      inputSchema: {
        type: 'object',
        properties: {
          target,
          x: { type: 'number', description: L('core.browser.pointAcross') },
          y: { type: 'number', description: L('core.browser.pointDown') },
          reason: { type: 'string', description: L('core.browser.whyInOneSentenceItShowsIn') }
        }
      }
    },
    {
      name: 'browser_type',
      description: L('core.browser.typesInAFieldReplacingWhat'),
      inputSchema: { type: 'object', properties: { target, text: { type: 'string' }, enter: { type: 'boolean' } }, required: ['target', 'text'] }
    },
    {
      name: 'browser_key',
      description: L('core.browser.pressesAKeyKeysEnterOrSpace', { keys: KEYS.join(', ') }),
      inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] }
    },
    {
      name: 'browser_scroll',
      description: L('core.browser.scrollsThePageOneScreenDown'),
      inputSchema: { type: 'object', properties: { direction: { type: 'string', enum: ['down', 'up', 'left', 'right'] } }, required: ['direction'] }
    },
    { name: 'browser_back', description: L('core.browser.goesBackToThePreviousPage'), inputSchema: { type: 'object', properties: {} } },
    {
      name: 'browser_read',
      description: L('core.browser.readsTheTextOfTheWholePage'),
      inputSchema: { type: 'object', properties: {} }
    },
    {
      name: 'browser_screenshot',
      description: L('core.browser.youGetAScreenshotOfTheScreen'),
      inputSchema: { type: 'object', properties: { show: { type: 'boolean' } } }
    },
    {
      name: 'browser_wait',
      description: L('core.browser.waits1To20SecondsForAPage'),
      inputSchema: { type: 'object', properties: { seconds: { type: 'number' } }, required: ['seconds'] }
    },
    {
      name: CAPTCHA,
      description: L('core.browser.dealsWithTheCaptcha'),
      inputSchema: {
        type: 'object',
        properties: {
          moves: {
            type: 'array',
            description: L('core.browser.captchaMoves'),
            items: {
              type: 'object',
              properties: { kind: { type: 'string', enum: ['click', 'drag', 'hold'] }, x: { type: 'number' }, y: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' }, ms: { type: 'number' }, keep: { type: 'boolean' } },
              required: ['kind', 'x', 'y']
            }
          },
          final: { type: 'boolean', description: L('core.browser.captchaFinal') }
        }
      }
    },
    {
      name: BROWSER_DOWNLOADS,
      description: L('core.browser.listsTheFilesYourBrowser'),
      inputSchema: { type: 'object', properties: {} }
    },
    {
      name: BROWSER_ATTACH,
      description: L('core.browser.postsInTheChatAFileYourBrowser'),
      inputSchema: {
        type: 'object',
        properties: { file: { type: 'string', description: L('core.browser.fileNameEGInvoiceNovember') }, title: { type: 'string', description: L('core.browser.shortTitleForTheCardInThe') } },
        required: ['file']
      }
    },
    {
      name: LOGIN,
      description: L('core.browser.fillsInTheCofresLoginFor'),
      inputSchema: {
        type: 'object',
        properties: {
          username: { type: 'string', description: L('core.browser.numberOfTheUsernameOrEmail') },
          password: { type: 'string', description: L('core.browser.numberOfThePasswordField') }
        }
      }
    }
  ]
}

export const BROWSER_TOOL_NAMES = new Set(['browser_open', BROWSER_CLICK, 'browser_type', 'browser_key', 'browser_scroll', 'browser_back', 'browser_read', 'browser_screenshot', 'browser_wait', CAPTCHA, BROWSER_DOWNLOADS, BROWSER_ATTACH, LOGIN])
// The ones that only go somewhere, look or wait: a job that does nothing else isn't moving (jobs.ts).
export const BROWSER_LOOKS: ReadonlySet<string> = new Set(['browser_open', 'browser_scroll', 'browser_back', 'browser_read', 'browser_screenshot', 'browser_wait', BROWSER_DOWNLOADS])

// ---------- pure helpers (tested on their own) ----------

export const norm = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/["'“”‘’«»]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

// "o botão Buscar" → "buscar": how agents name things, down to the text on the page.
export function bareTarget(target: string): string {
  let t = norm(target)
  for (let i = 0; i < 3; i++)
    t = t
      .replace(/^(clique|clicar|clica|aperte|apertar|em|no|na|o|a|os|as|um|uma|click|press|on|the|an)\s+/, '')
      .replace(/^(botao|link|campo|aba|opcao|item|menu|lista|caixa|icone|elemento|button|field|tab|option|list|box|icon|element)\s+((de|do|da|of|the)\s+)?/, '')
  return t.trim()
}

// What buys, pays, publishes, sends, schedules, saves or deletes, by the words on it.
const RISKY =
  /\b(compr(ar|e|a)|finalizar (compra|pedido)|checkout|buy|purchase|pag(ar|ue)|pay|publi(car|que|sh)|postar|poste|post|enviar|envie|send|submit|confirm(ar|e)?|agend(ar|e)|schedule|salvar|save|coment(ar|e)|comment|responder|reply|exclu(ir|a)|apag(ar|ue)|delet(ar|e)|remov(er|a|e)|reserv(ar|e)|book|transferir|transfer|doar|donate|inscrever|subscribe|seguir|follow|repost(ar|e)?|retweet(ar)?|tweet(ar)?|curt(ir|a)|like|compartilh(ar|e)|share)\b/

export const risky = (...texts: string[]): boolean => texts.some((t) => RISKY.test(norm(t)))

const SEARCH = /\b(busc|pesquis|procur|search|find|filtr|go\b|ir\b)/
// What Enter in a field would do, when that could publish, send or delete: in a text area or an
// editable block (a comment, a message, where Enter often sends), or in a form that sends with a
// risky button, or with a nameless one unless the field is a search. A search box goes on.
export function enterSends(f: Pick<BrowserElement, 'label' | 'multiline' | 'submits'>): boolean {
  if (f.multiline) return true
  if (f.submits === undefined) return false
  return f.submits ? risky(f.submits) : !SEARCH.test(norm(f.label))
}

// Enter or Space on the focused element, when it could publish, send or delete: a field where Enter
// sends (enterSends), or a button or link with a risky name or none at all. Toggles, tabs and
// options only change what's on the page.
export function keyActs(key: string, el: BrowserElement | undefined): boolean {
  if (!el || (key !== 'enter' && key !== 'space')) return false
  if (el.role === 'campo') return key === 'enter' && enterSends(el)
  if (['checkbox', 'radio', 'chave', 'opção', 'aba', 'lista', 'controle'].includes(el.role)) return false
  return !el.label || risky(el.label)
}

// The element named by number, by its exact text, or by the only text that contains it.
export function findByText(target: string, elements: BrowserElement[]): BrowserElement | undefined {
  const num = /^#?\s*(\d+)$/.exec(target.trim()) ?? /^#\s*(\d+)\b/.exec(target.trim()) // "#9" or "#9 botão Buscar"
  if (num) return elements.find((e) => e.ref === Number(num[1]))
  const t = bareTarget(target)
  if (!t) return undefined
  const one = (list: BrowserElement[]): BrowserElement | undefined => {
    if (list.length === 1) return list[0]
    const seen = list.filter((e) => e.inView)
    return seen.length === 1 ? seen[0] : undefined
  }
  // What the page says is a control comes before what only looks like one.
  const inOrder = (list: BrowserElement[]): BrowserElement | undefined => {
    const real = list.filter((e) => !e.loose)
    return one(real.length ? real : list)
  }
  const exact = elements.filter((e) => norm(e.label) === t)
  if (exact.length) return inOrder(exact)
  if (t.length < 3) return undefined
  return inOrder(elements.filter((e) => e.inView && norm(e.label).includes(t)))
}

const line = (e: BrowserElement): string =>
  `#${e.ref} ${e.role}${e.label ? ` "${e.label}"` : L('core.browser.noName')}${e.value !== undefined ? ` = "${e.value}"` : ''}${e.checked ? ' ✓' : ''}${e.disabled ? L('core.browser.disabled') : ''}`

// The page as the agent gets it after each action: where it is and what's on screen.
export function describePage(p: BrowserReply, opts: { all?: boolean; max?: number; me?: string } = {}): string {
  const els = p.elements ?? []
  const shown = opts.all ? els : els.filter((e) => e.inView)
  const max = opts.max ?? (opts.all ? 300 : 80)
  // Over the limit, what only looks like a control goes first.
  const real = shown.length > max ? shown.filter((e) => !e.loose).slice(0, max) : shown
  const room = new Set(shown.length > max ? [...real, ...shown.filter((e) => e.loose).slice(0, max - real.length)] : shown)
  const rest = els.length - Math.min(shown.length, max)
  const pct = p.scrollH && p.h && p.scrollH > p.h + 50 ? Math.round((((p.scrollY ?? 0) + p.h) / p.scrollH) * 100) : undefined
  const where = pct === undefined ? '' : L('core.browser.scrolledPctOfThePage', { pct })
  // What it landed on, above the elements: a challenge or a refusal reads as a page full of nothing,
  // and an agent that isn't told so clicks it again (shared/wall.ts).
  const wall = readWall(p.signs, p)
  // A captcha there is a tool for: what to call, in place of a wall's advice to wait or to ask.
  const captcha = p.captcha ? [L('core.browser.captchaOnThisPage', { name: CAPTCHA_NAMES[p.captcha.vendor], tool: CAPTCHA })] : []
  const head = [`${L('core.browser.page')}: ${p.title || L('core.browser.noTitle')}`, p.url, ...(wall && !(p.captcha && wall.kind === 'challenge') ? [wallNote(wall, opts.me, { headful: p.headful })] : []), ...captcha]
  const body = [
    shown.length ? `${opts.all ? L('core.browser.elements') : `${L('core.browser.onScreen')}${where}`}:\n${shown.filter((e) => room.has(e)).map(line).join('\n')}` : L('core.browser.nothingClickableOnScreen'),
    rest > 0
      ? L('core.browser.restElementsOffScreenNavegador', { rest, hasAll: !!opts.all })
      : ''
  ].filter(Boolean)
  return [...head, '', ...body].join('\n').trim()
}

const failed = (e: unknown): string => L('core.browser.browserFailedMessage', { message: e instanceof Error ? e.message : String(e) })

const sameUrl = (a: string, b: string): boolean => a.split('#')[0] === b.split('#')[0]
// What only looks, or deals with the captcha: an approved click that waits for one still stands after it.
const LEAVES_THE_FORM = new Set([CAPTCHA, 'browser_read', 'browser_screenshot', 'browser_scroll', 'browser_wait', BROWSER_DOWNLOADS])
// What the page's fields hold, to tell whether a form is still the one that was approved.
const formOf = (p: BrowserReply): string => JSON.stringify((p.elements ?? []).filter((e) => e.value !== undefined || e.checked !== undefined).map((e) => [e.label, e.value, e.checked]))

const labels = (): Record<string, string> => ({
  browser_open: L('core.browser.opened'),
  [BROWSER_CLICK]: L('core.browser.clicked'),
  browser_type: L('core.browser.typed'),
  browser_key: L('core.browser.pressed'),
  browser_scroll: L('core.browser.scrolled'),
  browser_back: L('core.browser.wentBack'),
  browser_read: L('core.browser.readThePage'),
  browser_screenshot: L('core.browser.lookedAtTheScreen'),
  browser_wait: L('core.browser.waited'),
  [CAPTCHA]: L('core.browser.answeredTheCaptcha'),
  [BROWSER_DOWNLOADS]: L('core.browser.checkedTheDownloads'),
  [BROWSER_ATTACH]: L('core.browser.postedInTheChat'),
  [LOGIN]: L('core.browser.filledInTheSavedLogin')
})

// What it's doing right now, for the live view.
const doing = (): Record<string, string> => ({
  browser_open: L('core.browser.opening'),
  [BROWSER_CLICK]: L('core.browser.clicking'),
  browser_type: L('core.browser.typingIn'),
  browser_key: L('core.browser.pressing'),
  browser_scroll: L('core.browser.scrolling'),
  browser_back: L('core.browser.goingBack'),
  browser_read: L('core.browser.readingThePage'),
  browser_screenshot: L('core.browser.lookingAtTheScreen'),
  browser_wait: L('core.browser.waiting'),
  [CAPTCHA]: L('core.browser.answeringTheCaptcha'),
  [BROWSER_DOWNLOADS]: L('core.browser.checkingTheDownloads'),
  [BROWSER_ATTACH]: L('core.browser.postingInTheChat'),
  [LOGIN]: L('core.browser.fillingInTheSavedLogin')
})

function scrollLabel(direction: string): string {
  switch (direction) {
    case 'left': return L('core.browser.left')
    case 'right': return L('core.browser.right')
    case 'up': return L('core.browser.up')
    default: return L('core.browser.down')
  }
}

// One line for the step in the chat. What's typed never shows: it may be private.
export function browserStep(name: string, args: Record<string, unknown>): { label: string; detail: string } {
  const s = (k: string): string => String(args[k] ?? '')
  const detail =
    name === 'browser_open'
      ? s('url')
      : name === 'browser_key'
        ? s('key')
        : name === 'browser_scroll'
          ? scrollLabel(s('direction'))
          : name === 'browser_wait'
            ? `${s('seconds')} s`
            : name === BROWSER_ATTACH
              ? s('file')
              : name === BROWSER_DOWNLOADS || name === LOGIN || name === CAPTCHA
                ? ''
                : s('target') || (name === BROWSER_CLICK && args['x'] !== undefined ? L('core.browser.pointOnTheScreen') : '')
  return { label: labels()[name] ?? name, detail: detail.length > 140 ? `${detail.slice(0, 140)}…` : detail }
}

// ---------- the browser of each agent ----------

export interface BrowserOutcome {
  result: CallToolResult
  artifact?: Artifact
  title?: string // of the page a picture was taken of
  // A click, or a site's captchas, that waits for me. granted: allowed for good before (captchaRule).
  // shot: the screen as it was, kept only if there is a card to show it on.
  approval?: { args: Record<string, unknown>; why: string; detail: string; granted?: boolean; shot?: () => Artifact | undefined }
  detail?: string // what it clicked or typed in, by name, for the step in the chat
}

export interface BotCheck {
  kind: (typeof BOT_CHECKS)[number]
  vendor: CaptchaVendor
  result: (typeof BOT_CHECK_RESULTS)[number] // passed by itself or in a window; by ticking the box; by its puzzle; or not
  window: boolean // drawn in a real window
  exit: BrowserExit // the way it went out to the internet
}

// A captcha being answered, in one lane on one site.
interface Solving {
  site: string
  tries: number // answers it refused
  rounds: number // answers handed in
  calls: number
  size?: { w: number; h: number } // of the picture the agent has
  until: number
}

export interface BrowserDeps {
  host: BrowserHost
  db: Db
  dataDir: string
  emit: (e: CoreEvent) => void
  me: () => string
  jev?: { key(): Promise<string | undefined>; on(): boolean; target?(): ClassifierConfig | undefined; fetch?: typeof fetch } // finds what to click, when chosen
  // The user handed the browser back; the runner resumes a pending ask_user. `person`: whose profile it was
  // (several people), so only a question asked in their own conversation with the agent goes on.
  onHandback?: (agentId: string, person?: string) => void
  // Which profile a piece of work uses (laneOf, unless a test brings its own).
  laneFor?: (agentId: string, person?: string) => string
  // The Cofre's site logins (vault.ts): which sites this agent has one for in work for that person, and
  // the login itself for browser_login (each use goes in the Cofre's log). `own`: whose own logins count,
  // when that isn't whoever the work is for (several people: the profile's person, or no one's in the team's).
  logins?: {
    loginSites(agentId: string, personId?: string): string[]
    loginFor(agentId: string, origin: string, use: { conversationId?: string; messageId?: string; personId?: string }, own?: { person: string | undefined }): Promise<{ username: string; password: string } | undefined>
  }
  // The other ways out to the internet (core/exits.ts): the person's own computer for every site while it is
  // there, and a proxy for every one or for those that refuse the rest.
  exits?: {
    server: boolean // Tucano runs on a server, whose address is a data center's
    home(lane: string): string | undefined // the computer lending its internet to whoever the lane works for, by name
    proxy(): { when: ProxyWhen; label: string } | undefined
    opened?(lane: string, site: string): void // a page opens through that computer: its person reads which
  }
  // A bot check met and what came of it, for the usage numbers: never the site.
  onCheck?: (e: BotCheck) => void
  // Keeps a lane's browser open though idle: a form filled in waits there for a yes. 0: no more.
  stay?(lane: string, ms: number): void
  wallWaitMs?: number // how long a check that passes by itself is waited for (tests shorten it)
  downloadWaitMs?: number // how long an action waits for a download under way to finish (tests shorten it)
}

// personId: whose work it is. profile: whose profile it uses (several people: the person it is for, in their
// own DM with the agent); unset: the team's, or the only one.
type Ctx = { conversationId: string; messageId: string; personId?: string; profile?: string }
type Spot = { ref: number; el: BrowserElement; via: string } | { x: number; y: number; via: string }

const LOG = 14
const LIVE_MS = 20_000 // frames stream at full speed while it works, and a little after
const USED_MS = 60_000 // a site it is signed in to is marked as used at most this often
const CAPTCHA_TRIES = 3 // wrong answers; then it's the person's
const CAPTCHA_ROUNDS = 16 // and answers in all: a site that doubts the browser goes on asking after right ones, 8 and more
const CAPTCHA_CALLS = 48
const SOLVING_MS = 10 * 60_000 // a site met again later starts over
const STAY_MS = 2 * 3_600_000 // a page with a click waiting for approval is kept as it is this long
const HELD_MS = 10 * 60_000 // an approved click waits this long for its captcha
const ALLOWED_MS = 30 * 60_000 // what one "allow" covers: this piece of work, not the site for good
const WALL_WAIT_MS = 6000 // most checks that run by themselves are done by then
const EXIT_MS = 7 * 86_400_000 // how long a site that needed the proxy goes straight there: sites change their minds
const EXIT_SITES = 'browserExitSites' // the meta that keeps them, by lane and site
const DOWNLOAD_WAIT_MS = 20_000 // a bill a click started: most are whole in a second or two
// What an action may start a download with.
const ACTS = new Set(['browser_open', BROWSER_CLICK, 'browser_type', 'browser_key', 'browser_back', 'browser_wait', LOGIN])

const kb = (bytes: number): string => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)
// What a person's computer can open (tunnel.ts): a public site, on a website's ports.
const throughHome = (url: string): boolean => {
  try {
    const u = new URL(url)
    return !inside(u.hostname.replace(/^\[|\]$/g, '')) && (!u.port || PORTS.includes(Number(u.port)))
  } catch {
    return false
  }
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export class Browser {
  // All by lane: one profile of one agent.
  private views = new Map<string, BrowserView>()
  private liveUntil = new Map<string, number>()
  private frames = new Map<string, { next?: string; timer?: ReturnType<typeof setTimeout> }>()
  private solving = new Map<string, Solving>()
  private vendorOf = new Map<string, CaptchaVendor>() // of the captcha a lane is on
  // The last click or key a lane asked approval for with no captcha in the way, and what the form held. `yes`: it was
  // approved, but a captcha solved before it had expired by then: it is made once that is solved again, until when.
  private held = new Map<string, { args: string; form: string; yes?: number }>()
  private allowed = new Map<string, { site: string; until: number }>() // the captchas this lane may answer now, once asked
  // The last picture of the screen each lane's agent got: what a click by point is measured on. Gone once it acts.
  private looked = new Map<string, { url: string; w: number; h: number; scrollY: number }>()
  private waited = new Map<string, { site: string; until: number }>() // a check already waited for
  private turned = new Map<string, number>() // a site already tried another way in a lane, and until when that stands
  private usedAt = new Map<string, number>() // when a site of a lane was last marked as used

  constructor(private deps: BrowserDeps) {}

  list(): BrowserView[] {
    return [...this.views.values()]
  }

  view(lane: string): BrowserView | undefined {
    return this.views.get(lane)
  }

  // Which profile of the agent: that person's, or the team's (the only one, alone).
  lane(agentId: string, person?: string): string {
    return (this.deps.laneFor ?? laneOf(this.deps.db))(agentId, person)
  }

  // Whose profile a lane is: no one's when it is the team's (or the only one). A lane no one here answers
  // for is still someone's: it reaches nobody rather than everybody.
  whose(lane: string): string | undefined {
    const agentId = laneAgent(lane)
    if (this.lane(agentId) === lane) return undefined
    return this.deps.db.people({ removed: true }).find((p) => this.lane(agentId, p.id) === lane)?.id ?? laneSuffix(lane)
  }

  // Every profile an agent may have: the team's and one per person, those who left too.
  lanes(agentId: string): string[] {
    if (!this.deps.db.teamMode()) return [this.lane(agentId)]
    const people = this.deps.db.people({ removed: true }).flatMap((p) => [laneKey(agentId, p.id), this.lane(agentId, p.id)])
    const open = [...this.views.keys()].filter((l) => laneAgent(l) === agentId)
    return [...new Set([agentId, laneKey(agentId, TEAM_LANE), this.lane(agentId), ...people, ...open])]
  }

  private blank(lane: string): BrowserView {
    const person = this.whose(lane)
    return { agentId: laneAgent(lane), lane, ...(person ? { person } : {}), url: '', title: '', shown: false, log: [], at: 0 }
  }

  // The first invite made the only profile its person's own (BROWSER_OWNER): what is open says so from now on.
  retag(): void {
    for (const [lane, v] of this.views) {
      const { person: _was, ...rest } = v
      const person = this.whose(lane)
      this.views.set(lane, { ...rest, ...(person ? { person } : {}) })
    }
  }

  private update(lane: string, patch: Partial<BrowserView>, log?: { label: string; detail: string }): void {
    const prev = this.views.get(lane) ?? this.blank(lane)
    const next: BrowserView = { ...prev, ...patch, at: Date.now() }
    if (log) next.log = [...prev.log, { ...log, at: Date.now() }].slice(-LOG)
    this.views.set(lane, next)
    this.deps.emit({ type: 'browser', view: next })
  }

  private seen(lane: string, r: BrowserReply, log?: { label: string; detail: string }): void {
    this.update(
      lane,
      {
        url: r.url,
        title: r.title,
        ...(r.frame ? { frame: `data:image/jpeg;base64,${r.frame}` } : {}),
        ...(r.shown !== undefined ? { shown: r.shown } : {}),
        exit: this.exitShown(lane, r.exit),
        ...(r.point ? { cursor: { ...r.point, at: Date.now() } } : {})
      },
      log
    )
    this.landed(lane, r.url)
  }

  // ---------- the way out to the internet ----------

  private exitShown(lane: string, way: BrowserExit | undefined): BrowserView['exit'] {
    if (!way || way === 'direct') return undefined
    return { way, name: (way === 'home' ? this.deps.exits?.home(lane) : this.deps.exits?.proxy()?.label) ?? '' }
  }

  private way(lane: string): BrowserExit {
    return this.views.get(lane)?.exit?.way ?? 'direct'
  }

  // The way every site goes unless it needs another: the person's own computer whenever it is there (they turned
  // that on for this), and the server's address only while it isn't.
  private usualWay(lane: string): BrowserExit {
    if (this.deps.exits?.proxy()?.when === 'always') return 'proxy'
    return this.deps.exits?.home(lane) !== undefined ? 'home' : 'direct'
  }

  // The way left to try from the one the lane is on: the person's computer (one that came since the page opened),
  // then their proxy. Direct: none.
  private otherWay(lane: string): BrowserExit {
    const way = this.way(lane)
    if (way === 'direct' && this.deps.exits?.home(lane) !== undefined) return 'home'
    return way !== 'proxy' && this.deps.exits?.proxy() ? 'proxy' : 'direct'
  }

  private exitSites(): Record<string, number> {
    try {
      return JSON.parse(this.deps.db.meta(EXIT_SITES) || '{}') as Record<string, number>
    } catch {
      return {}
    }
  }

  // Whether that site needed the proxy in this lane: it goes straight there from now on, or stops.
  private needsExit(lane: string, site: string, needs: boolean): void {
    const all = this.exitSites()
    const key = `${lane} ${site}`
    if (!site || (!needs && !(key in all))) return
    if (needs) all[key] = Date.now() + EXIT_MS
    else delete all[key]
    this.deps.db.setMeta(EXIT_SITES, JSON.stringify(Object.fromEntries(Object.entries(all).filter(([, until]) => until > Date.now()).slice(-500))))
  }

  private wayTo(lane: string, url: string): BrowserExit {
    if (!this.deps.exits) return 'direct'
    if (this.deps.exits.proxy() && (this.exitSites()[`${lane} ${siteOf(url) ?? ''}`] ?? 0) > Date.now()) return 'proxy'
    const way = this.usualWay(lane)
    return way === 'home' && !throughHome(url) ? 'direct' : way
  }

  private async turn(lane: string, way: BrowserExit, url?: string): Promise<BrowserReply> {
    const r = await this.deps.host(lane, 'exit', { way, ...(url ? { url } : {}) })
    const exit = this.exitShown(lane, r.exit)
    if (url && exit?.way === 'home') this.deps.exits?.opened?.(lane, siteOf(url) ?? '')
    this.update(lane, { exit }, exit && exit.way !== this.way(lane) ? { label: L('core.browser.goingOutThrough', { name: exit.name }), detail: '' } : undefined)
    return r
  }

  // Opens an address the way that site needs. A person's computer that can't reach it is no reason to fail.
  private async open(lane: string, url: string): Promise<BrowserReply> {
    const way = this.wayTo(lane, url)
    if (way !== this.way(lane)) await this.turn(lane, way)
    if (this.way(lane) === 'home') this.deps.exits?.opened?.(lane, siteOf(url) ?? '')
    try {
      return await this.deps.host(lane, 'open', { url })
    } catch (e) {
      if (!/ERR_(TUNNEL|PROXY)_CONNECTION/.test(String(e))) throw e
      const now = this.way(lane)
      if (now === 'proxy') throw new Error(L('core.browser.proxyDidntConnect', { name: this.deps.exits?.proxy()?.label ?? '' }))
      if (now !== 'home') throw e
      await this.turn(lane, 'direct')
      return this.deps.host(lane, 'open', { url })
    }
  }

  private live(lane: string, ms = LIVE_MS): void {
    this.liveUntil.set(lane, Date.now() + ms)
  }

  // A frame of the screen, streamed by Chrome while the page changes. Only while
  // it works or I drive: says Chrome may send the next one right away.
  frame(lane: string, jpeg: string): boolean {
    const view = this.views.get(lane)
    if (!view?.url || !(view.shown || view.doing || (this.liveUntil.get(lane) ?? 0) > Date.now())) return false
    const f = this.frames.get(lane) ?? {}
    this.frames.set(lane, f)
    f.next = jpeg
    if (!f.timer)
      f.timer = setTimeout(() => {
        f.timer = undefined
        const now = this.views.get(lane)
        // Only the picture goes out: the rest of the view is the same, and the page redraws just the screen.
        if (f.next && now?.url) {
          const frame = `data:image/jpeg;base64,${f.next}`
          this.views.set(lane, { ...now, frame })
          this.deps.emit({ type: 'browser_frame', agentId: now.agentId, lane, ...(now.person ? { person: now.person } : {}), frame, ...(now.conversationId ? { conversationId: now.conversationId } : {}) })
        }
        f.next = undefined
      }, 100)
    return true
  }

  // Who drives a lane taken over: its person, when it is one person's; else whoever the app is of.
  private driver(lane: string): string {
    const person = this.views.get(lane)?.person ?? this.whose(lane)
    return (person && person !== this.deps.db.ownerId() && this.deps.db.people({ removed: true }).find((p) => p.id === person)?.name) || this.deps.me()
  }

  // From the main process: I opened the window ("Assumir") or closed it.
  setShown(lane: string, shown: boolean): void {
    if (this.views.get(lane)?.shown === shown) return
    this.live(lane)
    this.solving.delete(lane) // the person was on it: what is left there is a new one
    this.held.delete(lane)
    const who = this.driver(lane)
    this.update(lane, { shown }, { label: shown ? L('core.browser.whoTookOver', { who }) : L('core.browser.whoHandedBack', { who }), detail: '' })
    if (!shown) {
      void this.deps.host(lane, 'frame').then(
        (r) => {
          this.seen(lane, r)
          // Taken over to sign in, more often than not: where it was left is where it is signed in.
          this.signedIn(lane, r.url)
        },
        () => {}
      )
      this.deps.onHandback?.(laneAgent(lane), this.views.get(lane)?.person)
    }
  }

  // The sites with a saved login, for its prompt: never the logins themselves.
  loginSites(agentId: string, personId?: string): string[] {
    return this.deps.logins?.loginSites(agentId, personId) ?? []
  }

  private downloads(lane: string): string {
    return downloadsFolder(this.deps.dataDir, lane)
  }

  // ---------- where a profile is signed in ----------

  // A site this profile signed in to: listed for its person (the team's, for the admins) until signed out.
  private signedIn(lane: string, url: string): void {
    const site = siteOf(url)
    if (!site) return
    const person = this.views.get(lane)?.person ?? this.whose(lane)
    this.deps.db.addBrowserSite(laneAgent(lane), person ?? '', site)
    this.deps.emit({ type: 'browser_sessions', ...(person ? { for: person } : {}) })
  }

  // The profile is on a site it is signed in to: when it was last used, kept to the minute.
  private landed(lane: string, url: string): void {
    const site = siteOf(url)
    if (!site) return
    const key = `${lane} ${site}`
    const now = Date.now()
    if (now - (this.usedAt.get(key) ?? 0) < USED_MS) return
    if (this.usedAt.size > 500) this.usedAt.clear()
    this.usedAt.set(key, now)
    this.deps.db.touchBrowserSite(laneAgent(lane), this.views.get(lane)?.person ?? '', site, now)
  }

  // Signs a profile out of one site: its cookies and what it stored there go, the rest of the profile stays.
  async forget(agentId: string, site: string, opts: { profile?: string } = {}): Promise<void> {
    const lane = this.lane(agentId, opts.profile)
    const r = await this.deps.host(lane, 'forget', { site })
    const person = this.whose(lane)
    this.deps.db.removeBrowserSites({ agentId, personId: person ?? '', site })
    this.usedAt.delete(`${lane} ${site}`)
    this.needsExit(lane, site, false)
    // A page of that site it had open is gone from the screen too.
    if (onSite(this.views.get(lane)?.url ?? '', site)) this.update(lane, { url: r.url, title: r.title, frame: undefined })
    this.deps.emit({ type: 'browser_sessions', ...(person ? { for: person } : {}) })
  }

  // One profile, whole: its logins and history, what it downloaded and where it was signed in.
  private async wipe(lane: string, quiet = false): Promise<void> {
    await this.deps.host(lane, 'clear')
    rmSync(this.downloads(lane), { recursive: true, force: true }) // what it downloaded goes with its history
    const person = this.views.get(lane)?.person ?? this.whose(lane)
    const had = this.views.delete(lane)
    for (const key of Object.keys(this.exitSites())) if (key.startsWith(`${lane} `)) this.needsExit(lane, key.slice(lane.length + 1), false)
    this.liveUntil.delete(lane)
    const agentId = laneAgent(lane)
    const gone = this.deps.db.removeBrowserSites({ agentId, personId: person ?? '' })
    if (had || !quiet) this.deps.emit({ type: 'browser', view: { agentId, lane, ...(person ? { person } : {}), url: '', title: '', shown: false, log: [], at: Date.now() } })
    if (gone || !quiet) this.deps.emit({ type: 'browser_sessions', ...(person ? { for: person } : {}) })
  }

  // `profile`: whose profile of the agent (several people); unset: the team's, or the only one.
  async action(agent: Agent, action: 'show' | 'hide' | 'clear', opts: { profile?: string } = {}): Promise<void> {
    const lane = this.lane(agent.id, opts.profile)
    if (action === 'clear') return this.wipe(lane)
    const r = await this.deps.host(lane, action, { title: L('core.browser.nameSBrowserCloseTheWindow', { name: agent.name }) })
    this.seen(lane, r)
  }

  // Signing out of everything: one person's profile of each of these agents (or the team's of each). Only a
  // profile that had something open or listed says so to its pages.
  async clearAll(agentIds: string[], opts: { profile?: string } = {}): Promise<void> {
    for (const id of agentIds) await this.wipe(this.lane(id, opts.profile), true)
  }

  // Every profile of the agent stops (turned off, archived): what each is signed in to stays.
  async close(agentId: string): Promise<void> {
    for (const lane of this.lanes(agentId)) await this.deps.host(lane, 'close').catch(() => {})
  }

  // The agent is deleted: every profile it had goes, each person's and the team's.
  async clearAgent(agentId: string): Promise<void> {
    const failed: unknown[] = []
    for (const lane of this.lanes(agentId)) await this.wipe(lane, lane !== this.lane(agentId)).catch((e: unknown) => failed.push(e))
    this.deps.db.removeBrowserSites({ agentId })
    if (failed.length) throw failed[0]
  }

  // A person left: their own profile of every agent goes at once, with what they downloaded there.
  // Returns the lanes that went.
  async forgetPerson(personId: string): Promise<string[]> {
    const gone: string[] = []
    for (const agent of this.deps.db.agents()) {
      const lane = this.lane(agent.id, personId)
      if (lane === this.lane(agent.id)) continue // not one person's: the team's, or the only one
      await this.wipe(lane, true).catch(() => {})
      gone.push(lane)
    }
    this.deps.db.removeBrowserSites({ personId })
    return gone
  }

  // Where the target is: by number or text, else Jev among the elements, else Jev on the screen.
  private async locate(target: string, page: BrowserReply): Promise<Spot | { error: string }> {
    const els = page.elements ?? []
    const hit = findByText(target, els)
    if (hit) return { ref: hit.ref, el: hit, via: 'text' }
    if (/^#?\s*\d+$/.test(target.trim())) return { error: L('core.browser.theresNoElementTargetInThe', { target: target.trim() }) }

    const classifier = this.deps.jev?.on() ? (this.deps.jev.target?.() ?? JEV_CLASSIFIER) : undefined
    const key = classifier ? await this.deps.jev!.key() : undefined
    let why = ''
    if (key !== undefined && classifier) { // '': a gateway of the person's own that takes no key
      const ordered = [...els.filter((e) => e.inView), ...els.filter((e) => !e.inView)].slice(0, 300)
      const j = await jevElement({ key, target, classifier, page, elements: ordered, fetch: this.deps.jev?.fetch })
      if ('ref' in j && j.p >= 0.4) return { ref: j.ref, el: els.find((e) => e.ref === j.ref)!, via: 'jev' }
      why = 'error' in j ? j.error : L('core.browser.notSure')
      if (page.frame && page.w && page.h) {
        const b = await jevBox({ key, target, classifier, jpeg: page.frame, fetch: this.deps.jev?.fetch })
        if ('x' in b && b.confidence >= 0.5) return { x: b.x * page.w, y: b.y * page.h, via: 'jev-tela' }
      }
    }
    const words = bareTarget(target).split(' ').filter((w) => w.length > 2)
    const near = els.filter((e) => words.some((w) => norm(e.label).includes(w))).slice(0, 15)
    return {
      error: L('core.browser.iCouldntFindTargetForSure', { target, hasWhy: !!why, why, hasNearCount: !!near.length, near: near.length ? near.map(line).join('\n') : undefined })
    }
  }

  // The page with its elements and, for Jev on the screen, a fresh frame.
  private async page(lane: string, withFrame: boolean): Promise<BrowserReply> {
    const snap = await this.deps.host(lane, 'snapshot')
    if (!withFrame) return snap
    const f = await this.deps.host(lane, 'frame')
    return { ...snap, frame: f.frame }
  }

  // After an action: the screen for the panel, and the page for the agent.
  private async after(lane: string, r: BrowserReply, log: { label: string; detail: string }, asked?: string): Promise<CallToolResult> {
    this.looked.delete(lane)
    this.seen(lane, r, log)
    const refused = (p: BrowserReply): boolean => windowGetsPast(readWall(p.signs, p))
    let page = await this.deps.host(lane, 'snapshot')
    if (refused(page)) {
      // On a server the address is what most sites refuse, and a home's opens them with no window at all (measured
      // 2026-12-28 on 24 sites): the person's own computer goes first, and a window after it.
      if (this.otherWay(lane) === 'home') page = await this.anotherWay(lane, page, asked)
      if (refused(page)) page = await this.pageAfterWall(lane)
      if (refused(page) && this.otherWay(lane) === 'proxy') page = await this.anotherWay(lane, page, asked)
      if (this.way(lane) === 'proxy' && this.usualWay(lane) !== 'proxy') {
        const none = refused(page) && !page.captcha
        this.needsExit(lane, siteOf(asked ?? page.url) ?? '', !none)
        if (none) await this.turn(lane, this.usualWay(lane)) // no use there: the next site doesn't go that way
      }
    }
    const still = refused(page) && !page.captcha
    return textResult([describePage(page, { me: this.deps.me() }), still ? this.exitNote(lane) : ''].filter(Boolean).join('\n\n'))
  }

  // What is left to doubt is the address the browser comes from: the page opens again through the person's own
  // internet, or their proxy, once per site. When that is what it took, the site goes straight that way from then on.
  private async anotherWay(lane: string, page: BrowserReply, asked?: string): Promise<BrowserReply> {
    const site = siteOf(asked ?? page.url) ?? ''
    const way = this.otherWay(lane)
    const key = `${lane} ${site} ${way}`
    const from = this.way(lane)
    if (!site || way === 'direct' || (this.turned.get(key) ?? 0) > Date.now()) return page
    this.turned.set(key, Date.now() + SOLVING_MS)
    await this.turn(lane, way, asked ?? page.url)
    if (this.way(lane) === from) return page
    const now = await this.passing(lane, await this.deps.host(lane, 'snapshot'))
    const was = readWall(page.signs, page)?.kind === 'blocked' ? 'blocked' : 'challenge'
    const stuck = windowGetsPast(readWall(now.signs, now))
    // Still stopped at home, a window is next, and says how it went.
    if (!stuck || way === 'proxy') this.deps.onCheck?.({ kind: was, vendor: 'other', result: stuck ? 'stuck' : 'passed', window: !!now.headful, exit: way })
    const f = await this.deps.host(lane, 'frame').catch(() => undefined)
    if (f) this.seen(lane, f)
    return now
  }

  // What the agent tells the person when a site refuses the address, and nothing here gets around it.
  private exitNote(lane: string): string {
    if (!this.deps.exits?.server) return ''
    if (this.deps.exits.home(lane) !== undefined || this.deps.exits.proxy()) return L('core.browser.refusedThatWayToo')
    return L('core.browser.lendYourInternet', { who: this.driver(lane) })
  }

  // Many checks run by themselves and let the page through: a few seconds here, instead of a turn of the agent's.
  // Not one with a box or a puzzle, which waits for someone.
  private async passing(lane: string, page: BrowserReply): Promise<BrowserReply> {
    const end = Date.now() + (this.deps.wallWaitMs ?? WALL_WAIT_MS)
    const running = (p: BrowserReply): boolean => !p.captcha && readWall(p.signs, p)?.kind === 'challenge'
    while (running(page) && Date.now() < end) {
      await sleep(400)
      page = await this.deps.host(lane, 'snapshot').catch(() => page)
    }
    return page
  }

  // The page as the agent gets it, with the one wall a window gets past tried first: a bot check or a
  // refusal (shared/wall.ts) is what a real browser passes and a headless one doesn't, so the lane
  // goes to a real window once per site and the page is read again. If that didn't work, the page is
  // the wall with the note that says a window didn't help — instead of the looping.
  private async pageAfterWall(lane: string): Promise<BrowserReply> {
    const snap = await this.deps.host(lane, 'snapshot')
    const wall = readWall(snap.signs, snap)
    if (!wall || !windowGetsPast(wall)) return snap
    let page = snap
    if (!snap.headful) {
      const w = await this.deps.host(lane, 'headful').catch(() => undefined)
      if (w?.headful) page = await this.deps.host(lane, 'snapshot').catch(() => snap)
    }
    const site = siteOf(snap.url) ?? ''
    const before = this.waited.get(lane)
    if (before?.site === site && before.until > Date.now()) return page
    this.waited.set(lane, { site, until: Date.now() + SOLVING_MS })
    page = await this.passing(lane, page)
    const still = windowGetsPast(readWall(page.signs, page))
    // One that shows a captcha is told once that is over (captcha below).
    if (!page.captcha) this.deps.onCheck?.({ kind: wall.kind as 'challenge' | 'blocked', vendor: 'other', result: still ? 'stuck' : 'passed', window: !!page.headful, exit: this.way(lane) })
    return page
  }

  // ---------- captchas ----------

  // Lets this lane answer that site's captchas for this piece of work: what the person said yes to, or the
  // agent's own level lets through (runs.ts). For good is a rule of the agent's (captchaRule), as any "always".
  allowCaptcha(agent: Agent, site: string, opts: { profile?: string } = {}): void {
    this.allowed.set(this.lane(agent.id, opts.profile), { site, until: Date.now() + ALLOWED_MS })
  }

  // The captcha on the page: it is waited for, its box is ticked once, and a puzzle that is left goes to the
  // agent as a picture, if it may answer that site's. Only `moves` on that picture come back, and they land on
  // the captcha or nowhere (chrome-captcha.ts).
  private async captcha(id: string, agent: Agent, args: Record<string, unknown>, step: { label: string; detail: string }, ctx: Ctx): Promise<BrowserOutcome> {
    const now = Date.now()
    const here = siteOf(this.views.get(id)?.url ?? '') ?? ''
    let s = this.solving.get(id)
    if (!s || s.site !== here || s.until < now) s = undefined
    const may = (site: string): boolean => {
      const a = this.allowed.get(id)
      return !!a && a.site === site && a.until > now
    }
    let moves: CaptchaMove[] | undefined
    if (args['moves'] !== undefined) {
      if (!s?.size || !may(here)) return { result: textResult(L('core.browser.captchaLookFirst', { tool: CAPTCHA }), true) }
      if (this.spent(s)) return this.giveUp(id, s)
      moves = readMoves(args['moves'], s.size)
      if (!moves) return { result: textResult(L('core.browser.captchaMovesWrong', { w: s.size.w, h: s.size.h }), true) }
    } else if (s && this.spent(s)) return this.giveUp(id, s)
    let r = await this.deps.host(id, 'captcha', moves ? { moves, final: args['final'] === true } : { tick: true })
    // Answered too slowly, the puzzle closes and leaves its box to tick again: that is no refusal.
    const closed = !!moves && !!s && r.captcha?.part === 'checkbox'
    if (closed) {
      r = await this.deps.host(id, 'captcha', { tick: true })
    }
    this.seen(id, r, step)
    const site = siteOf(r.url) ?? ''
    if (!s || s.site !== site) this.solving.set(id, (s = { site, tries: 0, rounds: 0, calls: 0, until: now + SOLVING_MS }))
    if (moves) {
      s.calls++
      if ((closed || args['final'] === true) && r.captcha) {
        s.rounds++
        // One that doesn't say counts as refused, except hCaptcha's, whose right answers bring a second page.
        if (!closed && (r.captchaWrong ?? r.captcha.vendor !== 'hcaptcha')) s.tries++
      }
    }
    let left = r.captcha
    const said = (result: BotCheck['result'], vendor: CaptchaVendor): void => this.deps.onCheck?.({ kind: 'captcha', vendor, result, window: !!r.headful, exit: this.way(id) })
    const vendor = r.captchaWas ?? (moves ? this.vendorOf.get(id) : undefined)
    let page: BrowserReply | undefined
    if (!left) {
      // A page that is only the check takes the answer and thinks about it: it passed once the page behind it is here.
      // Nor when it is still blank, on its way in.
      const checking = (p: BrowserReply): boolean => !p.captcha && ['challenge', 'empty'].includes(readWall(p.signs, p)?.kind ?? '')
      page = await this.deps.host(id, 'snapshot')
      for (const end = Date.now() + (this.deps.wallWaitMs ?? WALL_WAIT_MS) * 2; vendor && checking(page) && Date.now() < end; ) {
        await sleep(500)
        page = await this.deps.host(id, 'snapshot').catch(() => page!)
      }
      if (vendor && readWall(page.signs, page)?.kind === 'challenge') return this.boxStays(id, s, vendor, site, !!r.headful)
    }
    if (!left) {
      this.solving.delete(id)
      this.vendorOf.delete(id)
      if (vendor) said(moves ? 'solved' : 'ticked', vendor)
      const held = this.held.get(id)
      if (vendor && held?.yes) {
        this.held.delete(id)
        if (held.yes > now && held.form === formOf(page!)) {
          const t0 = Date.now()
          const done = await this.approvedNow(id, JSON.parse(held.args) as Record<string, unknown>)
          const file = done.ok ? await this.downloaded(id, t0) : undefined
          return { result: textResult([L('core.browser.captchaPassedAndClicked', { ok: done.ok }), done.text, file].filter(Boolean).join('\n'), !done.ok), detail: site }
        }
      }
      return { result: textResult(`${vendor ? L('core.browser.captchaPassed') : L('core.browser.noCaptchaHere', { driver: this.driver(id) })}\n${describePage(page!, { me: this.deps.me() })}`), detail: site }
    }
    this.vendorOf.set(id, left.vendor)
    if (left.part === 'checkbox' && !r.headful && !r.shown) {
      const w = await this.boxInWindow(id)
      if (w) {
        this.seen(id, w.r)
        if (!w.r.captcha) {
          this.solving.delete(id)
          this.vendorOf.delete(id)
          this.deps.onCheck?.({ kind: 'captcha', vendor: left.vendor, result: w.ticked ? 'ticked' : 'passed', window: true, exit: this.way(id) })
          // A new page: what was filled in is gone, and so is what the person had approved to press on it.
          return { result: textResult(`${L('core.browser.captchaPassedInWindow')}\n${describePage(await this.deps.host(id, 'snapshot'), { me: this.deps.me() })}`), detail: site }
        }
        r = w.r
        left = w.r.captcha
      }
    }
    if (left.part === 'checkbox') return this.boxStays(id, s, left.vendor, site, !!r.headful)
    if (!may(site)) return this.askCaptcha(agent, ctx, r, left, site)
    if (this.spent(s)) return this.giveUp(id, s)
    if (!r.picture) return { result: textResult(L('core.browser.iCouldntSeeTheScreen'), true) }
    s.size = { w: r.picture.w, h: r.picture.h }
    return {
      result: {
        content: [
          { type: 'image', data: r.picture.data, mimeType: 'image/jpeg' },
          { type: 'text', text: L('core.browser.captchaPuzzle', { name: CAPTCHA_NAMES[left.vendor], site, driver: this.driver(id), w: s.size.w, h: s.size.h, tries: CAPTCHA_TRIES - s.tries, state: r.captchaWrong ? 'wrong' : s.calls > 0 ? 'next' : 'first' }) }
        ]
      },
      detail: site
    }
  }

  // A box that wouldn't take a browser with no window: the page opens again in a real one, where many sites show no
  // box at all, and one that shows is ticked there. Once per site, as for any wall. Nothing: there is no window to be had.
  private async boxInWindow(id: string): Promise<{ r: BrowserReply; ticked: boolean } | undefined> {
    const w = await this.deps.host(id, 'headful').catch(() => undefined)
    if (!w?.headful) return undefined
    let page = await this.deps.host(id, 'snapshot')
    // A site shows its box only once it has looked at the browser.
    for (const end = Date.now() + (this.deps.wallWaitMs ?? WALL_WAIT_MS); !page.captcha && Date.now() < end; ) {
      await sleep(400)
      page = await this.deps.host(id, 'snapshot').catch(() => page)
    }
    return { r: page.captcha ? await this.deps.host(id, 'captcha', { tick: true }) : await this.deps.host(id, 'frame'), ticked: !!page.captcha }
  }

  private boxStays(id: string, s: Solving, vendor: CaptchaVendor, site: string, window: boolean): BrowserOutcome {
    s.tries++
    this.deps.onCheck?.({ kind: 'captcha', vendor, result: 'stuck', window, exit: this.way(id) })
    return { result: textResult(L('core.browser.captchaBoxStays', { name: CAPTCHA_NAMES[vendor], driver: this.driver(id) })), detail: site }
  }

  private spent(s: Solving): boolean {
    return s.tries >= CAPTCHA_TRIES || s.rounds >= CAPTCHA_ROUNDS || s.calls >= CAPTCHA_CALLS
  }

  private giveUp(id: string, s: Solving): BrowserOutcome {
    const vendor = this.vendorOf.get(id)
    if (vendor) this.deps.onCheck?.({ kind: 'captcha', vendor, result: 'stuck', window: false, exit: this.way(id) })
    this.vendorOf.delete(id)
    this.needsExit(id, s.site, false)
    return { result: textResult(L('core.browser.captchaGaveUp', { site: s.site, driver: this.driver(id) }), true), detail: s.site }
  }

  private askCaptcha(agent: Agent, ctx: Ctx, page: BrowserReply, seen: CaptchaSeen, site: string): BrowserOutcome {
    const detail = L('core.browser.solveTheCaptchaOf', { site })
    return {
      result: textResult(''),
      detail: site,
      approval: {
        args: { url: page.url, target: L('core.browser.captchaOfSite', { site }), captcha: site, vendor: seen.vendor },
        why: L('core.browser.captchaWhy'),
        detail,
        granted: !!agent.autoApprove?.includes(captchaRule(site)),
        shot: () => (page.frame ? this.keep(agent.id, ctx, Buffer.from(page.frame, 'base64'), L('core.browser.beforeDetail', { detail }), page.url) : undefined)
      }
    }
  }

  async call(agent: Agent, name: string, args: Record<string, unknown>, ctx: Ctx): Promise<BrowserOutcome> {
    const t0 = Date.now()
    // The profile of whoever this work is for, in their own conversation with the agent; anywhere else, the team's.
    const lane = this.lane(agent.id, ctx.profile)
    if (!LEAVES_THE_FORM.has(name)) {
      this.held.delete(lane)
      this.deps.stay?.(lane, 0)
    }
    const out = await this.act(lane, agent, name, args, ctx)
    if (!ACTS.has(name) || out.approval) return out
    const said = await this.downloaded(lane, t0)
    return said ? { ...out, result: { ...out.result, content: [...out.result.content, { type: 'text', text: said }] } } : out
  }

  // What an action downloaded: it waits for a download under way to finish, then says what landed
  // and what was refused, so the agent knows the file is there without asking.
  private async downloaded(lane: string, since: number): Promise<string | undefined> {
    const folder = this.downloads(lane)
    const until = Date.now() + (this.deps.downloadWaitMs ?? DOWNLOAD_WAIT_MS)
    while (pendingDownloads(folder) > 0 && Date.now() < until) await sleep(300)
    const notes = downloadsSince(folder, since)
    const still = pendingDownloads(folder)
    if (!notes.length && !still) return undefined
    const lines = notes.map((n) =>
      n.refused
        ? L('core.browser.downloadRefusedNameKbIsOver', { name: n.name, kb: kb(n.size), kb2: kb(MAX_FILE_BYTES) })
        : L('core.browser.downloadedNameKbToPostIt', { name: n.name, kb: kb(n.size), attach: BROWSER_ATTACH })
    )
    if (still) lines.push(L('core.browser.stillDownloadingStillFile', { still, downloads: BROWSER_DOWNLOADS }))
    return lines.join('\n')
  }

  private async act(id: string, agent: Agent, name: string, args: Record<string, unknown>, ctx: Ctx): Promise<BrowserOutcome> {
    const step = browserStep(name, args)
    const driving = this.views.get(id)?.shown && !['browser_read', 'browser_screenshot', 'browser_wait', BROWSER_DOWNLOADS, BROWSER_ATTACH].includes(name)
    if (driving)
      return {
        result: textResult(
          L('core.browser.driverIsUsingYourBrowser', { driver: this.driver(id) }),
          true
        )
      }
    // Whose conversation it works for now: only who sees that one sees the page (people.ts).
    this.update(id, { doing: { label: doing()[name] ?? step.label, detail: step.detail }, conversationId: ctx.conversationId })
    try {
      switch (name) {
        case 'browser_open': {
          let url = String(args['url'] ?? '').trim()
          if (url && !/^[a-z]+:/i.test(url)) url = `https://${url}`
          if (!/^https?:\/\//i.test(url)) return { result: textResult(L('core.browser.onlyHttpAndHttpsAddresses'), true) }
          return { result: await this.after(id, await this.open(id, url), { ...step, detail: url }, url) }
        }
        case BROWSER_CLICK: {
          const target = String(args['target'] ?? '').trim()
          const point = args['x'] !== undefined && args['y'] !== undefined ? { x: Number(args['x']), y: Number(args['y']) } : undefined
          if (!target && !point) return { result: textResult(L('core.browser.missingTheTarget'), true) }
          const page = await this.page(id, !!target && !!this.deps.jev?.on())
          const spot = target ? await this.locate(target, page) : { error: '' }
          if ('error' in spot) return point ? await this.clickPoint(id, agent, ctx, args, page, point, step) : { result: textResult(spot.error, true) }
          // Judged by the page's own words only, never by how the agent named it: an element with
          // no name, or a spot found only on the screen, can't be told safe, so it asks.
          const label = 'el' in spot ? spot.el.label : ''
          const named = label || L('core.browser.targetNoNameOnThePage', { target })
          this.update(id, { doing: { label: L('core.browser.clicking'), detail: named } })
          if (!label || risky(label, ('el' in spot && spot.el.says) || '')) {
            const callArgs: Record<string, unknown> = { url: page.url, target: label, ...('el' in spot && spot.el.loose ? { loose: true } : {}), ...('x' in spot && page.w && page.h ? { x: spot.x / page.w, y: spot.y / page.h } : {}), ...('el' in spot && !label ? { ref: spot.ref } : {}) }
            return this.ask(id, agent.id, ctx, page, args, callArgs, L('core.browser.clickNamed', { named }), L('core.browser.thisClickNamedNeedsApproval', { named }))
          }
          const r = await this.deps.host(id, 'click', 'el' in spot ? { ref: spot.ref } : { x: spot.x, y: spot.y })
          return { result: await this.after(id, r, { ...step, detail: label || target }), detail: label || target }
        }
        case 'browser_type': {
          const target = String(args['target'] ?? '').trim()
          if (!target) return { result: textResult(L('core.browser.missingTheTarget'), true) }
          const page = await this.page(id, false)
          const fields = (page.elements ?? []).filter((e) => e.role === 'campo' || e.role === 'lista' || /textbox|searchbox|combobox/.test(e.role))
          const spot = await this.locate(target, { ...page, elements: fields.length ? fields : page.elements })
          if ('error' in spot) return { result: textResult(spot.error, true) }
          if (!('el' in spot)) return { result: textResult(L('core.browser.iFoundTheSpotOnlyInTheImage'), true) }
          this.update(id, { doing: { label: L('core.browser.typingIn'), detail: spot.el.label || target } })
          // Enter where it sends: the text goes in now, and the Enter waits for an approval.
          const sends = args['enter'] === true && enterSends(spot.el)
          const r = await this.deps.host(id, 'type', { ref: spot.ref, text: String(args['text'] ?? ''), enter: args['enter'] === true && !sends })
          if (sends) {
            this.seen(id, r, { ...step, detail: spot.el.label || target })
            const field = spot.el.label || L('core.browser.field')
            return this.ask(id, agent.id, ctx, { ...page, frame: undefined }, args, { url: page.url, key: 'enter', target: spot.el.label, ref: spot.ref }, L('core.browser.pressEnterInField', { field }), L('core.browser.iTypedInFieldPressingEnter', { field }))
          }
          return { result: await this.after(id, r, { ...step, detail: spot.el.label || target }), detail: spot.el.label || target }
        }
        case 'browser_key': {
          const key = String(args['key'] ?? '').toLowerCase().replace(/[^a-z]/g, '')
          if (!KEYS.includes(key)) return { result: textResult(L('core.browser.unknownKeyUseOneOfTheseKeys', { keys: KEYS.join(', ') }), true) }
          if (key === 'enter' || key === 'space') {
            const page = await this.page(id, false)
            const focused = (page.elements ?? []).find((e) => e.focused)
            if (keyActs(key, focused)) {
              const what = focused!.label || L('core.browser.elementWithNoName')
              const k = key === 'enter' ? 'Enter' : L('core.browser.space')
              return this.ask(id, agent.id, ctx, page, args, { url: page.url, key, target: focused!.label, ref: focused!.ref }, L('core.browser.pressKOnWhat', { k, what }), L('core.browser.pressingKOnWhatNeedsApproval', { k, what }))
            }
          }
          return { result: await this.after(id, await this.deps.host(id, 'key', { key }), step) }
        }
        case 'browser_scroll': {
          const direction = args['direction']
          const delta = direction === 'left' || direction === 'up' ? -650 : 650
          const wheel = direction === 'left' || direction === 'right' ? { dx: delta, dy: 0 } : { dy: delta }
          return { result: await this.after(id, await this.deps.host(id, 'scroll', wheel), step) }
        }
        case 'browser_back':
          return { result: await this.after(id, await this.deps.host(id, 'back'), step) }
        case 'browser_wait': {
          const s = Math.min(20, Math.max(1, Number(args['seconds']) || 3))
          await new Promise((r) => setTimeout(r, s * 1000))
          return { result: await this.after(id, await this.deps.host(id, 'frame'), step) }
        }
        case 'browser_read': {
          const [t, snap] = [await this.deps.host(id, 'text'), await this.deps.host(id, 'snapshot')]
          if (!t.url || t.url === 'about:blank') return { result: textResult(L('core.browser.browserHasntOpenedAnyPage'), true) }
          this.seen(id, t, step)
          const text = (t.text ?? '').length > 30_000 ? `${t.text!.slice(0, 30_000)}\n${L('core.browser.textCut')}` : t.text || L('core.browser.pageHasNoText')
          return {
            result: textResult(
              L('core.browser.describepagePageTextText', { describePage: describePage(snap, { all: true, me: this.deps.me() }), text })
            )
          }
        }
        case 'browser_screenshot': {
          const r = await this.deps.host(id, 'frame', { toPoint: true })
          if (!r.frame) return { result: textResult(L('core.browser.iCouldntSeeTheScreen'), true) }
          this.seen(id, r, step)
          if (r.w && r.h) this.looked.set(id, { url: r.url, w: r.w, h: r.h, scrollY: r.scrollY ?? 0 })
          const artifact = args['show'] === true ? this.keep(agent.id, ctx, Buffer.from(r.frame, 'base64'), r.title || r.url, r.url) : undefined
          return {
            result: { content: [{ type: 'image', data: r.frame, mimeType: 'image/jpeg' }, { type: 'text', text: [L('core.browser.screenOfUrl', { url: r.url, hasArtifact: !!artifact }), r.w && r.h ? L('core.browser.pointAtThePicture', { w: r.w, h: r.h, tool: BROWSER_CLICK }) : ''].filter(Boolean).join(' ') }] },
            artifact,
            ...(r.title ? { title: r.title } : {})
          }
        }
        case CAPTCHA:
          return await this.captcha(id, agent, args, step, ctx)
        case BROWSER_DOWNLOADS: {
          const folder = this.downloads(id)
          const files = listDownloads(folder).slice(0, 30)
          const still = pendingDownloads(folder)
          const when = (at: number): string => new Date(at).toLocaleString(L('core.browser.enUs'), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
          const list = files.map((f) => `- ${f.name} · ${kb(f.size)} · ${when(f.at)}${f.url ? ` · ${f.url}` : ''}`).join('\n')
          const refused = downloadsSince(folder, Date.now() - 3_600_000).filter((n) => n.refused)
          return {
            result: textResult(
              [
                files.length ? `${L('core.browser.downloaded')}:\n${list}` : L('core.browser.nothingDownloadedYet'),
                still ? L('core.browser.stillDownloadingStillFile2', { still }) : '',
                refused.length ? L('core.browser.refusedInTheLastHourOver', { kb: kb(MAX_FILE_BYTES), refused: refused.map((n) => n.name).join(', ') }) : ''
              ]
                .filter(Boolean)
                .join('\n')
            )
          }
        }
        case BROWSER_ATTACH: {
          const name = String(args['file'] ?? '').trim()
          const file = downloaded(this.downloads(id), name)
          if ('error' in file)
            return {
              result: textResult(
                file.error === 'too-big'
                  ? L('core.browser.nameIsOverTheKbLimit', { name, kb: kb(MAX_FILE_BYTES) })
                  : L('core.browser.iCouldntFindNameAmongYour', { name, downloads: BROWSER_DOWNLOADS }),
                true
              )
            }
          const title = (typeof args['title'] === 'string' && args['title'].trim().slice(0, 120)) || name
          const artifact = this.keepFile(id, agent.id, ctx, file.path, name, title)
          if ('error' in artifact) return { result: textResult(artifact.error, true) }
          this.update(id, {}, { label: labels()[BROWSER_ATTACH]!, detail: name })
          return { result: textResult(L('core.browser.showedNameInTheChat', { name })), artifact, detail: name }
        }
        case LOGIN:
          return await this.login(id, agent.id, args, step, ctx)
        default:
          return { result: textResult(L('core.browser.unknownToolName', { name }), true) }
      }
    } catch (e) {
      return { result: textResult(failed(e), true) }
    } finally {
      this.live(id)
      this.update(id, { doing: undefined })
    }
  }

  // A click on a point of the last picture: for what the page shows and the list can't have (a map, a drawing, a
  // frame). Judged by the words of the page right under it, never by the agent's: where there are none, it asks.
  private async clickPoint(id: string, agent: Agent, ctx: Ctx, args: Record<string, unknown>, page: BrowserReply, at: { x: number; y: number }, step: { label: string; detail: string }): Promise<BrowserOutcome> {
    const saw = this.looked.get(id)
    if (!saw || !sameUrl(saw.url, page.url) || saw.w !== page.w || saw.h !== page.h || saw.scrollY !== (page.scrollY ?? 0)) return { result: textResult(L('core.browser.pointLookFirst', { tool: 'browser_screenshot' }), true) }
    if (!(at.x >= 0 && at.y >= 0 && at.x < saw.w && at.y < saw.h)) return { result: textResult(L('core.browser.pointOutside', { w: saw.w, h: saw.h }), true) }
    const box = page.captcha?.box
    // A captcha has a tool of its own, with its own permission.
    if (box && at.x >= box.x && at.y >= box.y && at.x <= box.x + box.w && at.y <= box.y + box.h) return { result: textResult(L('core.browser.captchaOnThisPage', { name: CAPTCHA_NAMES[page.captcha!.vendor], tool: CAPTCHA }), true) }
    const { under } = await this.deps.host(id, 'at', at)
    const label = under?.label ?? ''
    const named = label || L('core.browser.pointWithNoName')
    this.update(id, { doing: { label: L('core.browser.clicking'), detail: named } })
    if (!under || !label || risky(label, under.says)) {
      const callArgs = { url: page.url, target: label, x: at.x / saw.w, y: at.y / saw.h, scrollY: saw.scrollY, ...(under ? { mark: under.mark } : {}) }
      return this.ask(id, agent.id, ctx, page, args, callArgs, L('core.browser.clickNamed', { named }), L('core.browser.thisClickNamedNeedsApproval', { named }))
    }
    return { result: await this.after(id, await this.deps.host(id, 'click', at), { ...step, detail: label }), detail: label }
  }

  // The saved login of the page's exact origin, typed by the app into the fields the agent named by
  // number. The agent never gets the password: not in what it's told, not in the step, not on the
  // page (a field holding it reads as dots, see SECRETS in shared/page.ts).
  // With several people, a person's own logins are typed only into their own profile: in the team's, only the team's.
  private async login(id: string, agentId: string, args: Record<string, unknown>, step: { label: string; detail: string }, ctx: Ctx): Promise<BrowserOutcome> {
    const page = await this.page(id, false)
    const origin = pageOrigin(page.url)
    const own = this.deps.db.teamMode() ? ctx.profile : ctx.personId
    const sites = this.loginSites(agentId, own)
    if (!origin || !sites.includes(origin)) {
      const saved = sites.length ? L('core.browser.theresALoginInTheCofreOnly', { sites: sites.join(', ') }) : L('core.browser.noLoginInTheCofreWasGiven')
      // In the team's profile no one is asked to sign in with an account of their own: the others would find it open.
      const teams = this.deps.db.teamMode() && !ctx.profile
      return {
        result: textResult(
          teams
            ? L('core.browser.theresNoLoginInTheCofreFor', { origin, hasOrigin: origin != null, saved, continueInDm: CONTINUE_IN_DM })
            : L('core.browser.theresNoLoginInTheCofreFor2', { origin, hasOrigin: origin != null, saved, driver: this.driver(id) }),
          true
        )
      }
    }
    const num = (k: string): number | undefined => {
      const m = /^#?\s*(\d+)$/.exec(String(args[k] ?? '').trim())
      return m ? Number(m[1]) : undefined
    }
    const user = num('username')
    const pass = num('password')
    if (user === undefined && pass === undefined) return { result: textResult(L('core.browser.giveTheNumberOfTheUsername'), true) }
    const els = page.elements ?? []
    for (const ref of [user, pass]) if (ref !== undefined && !els.some((e) => e.ref === ref)) return { result: textResult(L('core.browser.theresNoElementRefOnThePage', { ref }), true) }
    const login = await this.deps.logins?.loginFor(agentId, origin, { conversationId: ctx.conversationId, messageId: ctx.messageId, ...(ctx.personId ? { personId: ctx.personId } : {}) }, { person: own })
    if (!login) return { result: textResult(L('core.browser.loginForOriginDidntOpenAsk', { origin, me: this.deps.me() }), true) }
    this.update(id, { doing: { label: doing()[LOGIN]!, detail: origin } })
    let r: BrowserReply | undefined
    if (user !== undefined) r = await this.deps.host(id, 'fill', { ref: user, text: login.username, origin, password: false })
    if (pass !== undefined) {
      r = await this.deps.host(id, 'fill', { ref: pass, text: login.password, origin, password: true })
      this.signedIn(id, page.url) // the password went in: this profile is signed in there, until someone signs it out
    }
    return { result: await this.after(id, r!, { ...step, detail: origin }), detail: origin }
  }

  // An action that waits for me: the screen as it is now, kept with the request.
  private async ask(id: string, agentId: string, ctx: Ctx, page: BrowserReply, args: Record<string, unknown>, callArgs: Record<string, unknown>, detail: string, said: string): Promise<BrowserOutcome> {
    const shot = page.frame ? { frame: page.frame } : await this.deps.host(id, 'frame')
    const as = await this.deps.host(id, 'snapshot')
    this.deps.stay?.(id, STAY_MS)
    if (!as.captcha) this.held.set(id, { args: JSON.stringify(callArgs), form: formOf(as) })
    const artifact = shot.frame ? this.keep(agentId, ctx, Buffer.from(shot.frame, 'base64'), L('core.browser.beforeDetail', { detail }), page.url) : undefined
    const why = typeof args['reason'] === 'string' ? args['reason'].trim() : ''
    return { result: textResult(said), artifact, approval: { args: callArgs, why: why || `${detail} ${L('core.browser.on')} ${page.title || page.url}`, detail } }
  }

  // An approved click or key: only on the same page, on the element with that text (or the same spot),
  // and in the profile it was asked in (`profile`: the person's whose approval it was, when it was theirs alone).
  // `later`: not made yet, and it will be by itself once the captcha that expired meanwhile is solved.
  async approved(agent: Agent, args: Record<string, unknown>, opts: { profile?: string } = {}): Promise<{ ok: boolean; text: string; later?: boolean }> {
    // A site's captchas: allowed from here, and the agent goes on (it needs to see the puzzle as it is then).
    if (typeof args['captcha'] === 'string') {
      this.allowCaptcha(agent, args['captcha'], opts)
      return { ok: true, text: L('core.browser.captchaAllowed', { site: args['captcha'], tool: CAPTCHA }) }
    }
    const t0 = Date.now()
    const lane = this.lane(agent.id, opts.profile)
    this.deps.stay?.(lane, 0)
    const waits = await this.waitsForCaptcha(lane, args)
    if (waits === 'yes') return { ok: true, later: true, text: L('core.browser.captchaExpiredMeanwhile', { tool: CAPTCHA }) }
    this.held.delete(lane)
    if (waits === 'changed') return { ok: false, text: L('core.browser.formChangedMeanwhile') }
    const done = await this.approvedNow(lane, args)
    const said = done.ok ? await this.downloaded(lane, t0) : undefined
    return said ? { ...done, text: `${done.text}\n${said}` } : done
  }

  // A solved captcha is good for some 2 minutes, and a person may take longer to approve what comes after it.
  // Clicked like that the form is refused, and asking again would only start the same over.
  private async waitsForCaptcha(lane: string, args: Record<string, unknown>): Promise<'yes' | 'no' | 'changed'> {
    const held = this.held.get(lane)
    if (held?.args !== JSON.stringify(args)) return 'no'
    const now = await this.deps.host(lane, 'snapshot').catch(() => undefined)
    if (!now?.captcha || !sameUrl(now.url, String(args['url'] ?? ''))) return 'no'
    if (held.form !== formOf(now)) return 'changed' // it loaded again, or was written over: not what was approved
    held.yes = Date.now() + HELD_MS
    // The person let it solve this site's before: that is still the same piece of work.
    const may = this.allowed.get(lane)
    if (may && may.site === siteOf(now.url)) may.until = Date.now() + ALLOWED_MS
    return 'yes'
  }

  private async approvedNow(lane: string, args: Record<string, unknown>): Promise<{ ok: boolean; text: string }> {
    const url = String(args['url'] ?? '')
    const target = String(args['target'] ?? '')
    this.update(lane, { doing: { label: L('core.browser.clicking'), detail: target } })
    try {
      const snap = await this.deps.host(lane, 'snapshot')
      if (!sameUrl(snap.url, url)) return { ok: false, text: L('core.browser.pageChangedSinceTheRequest', { url: snap.url }) }
      let r: BrowserReply
      const key = typeof args['key'] === 'string' ? args['key'] : undefined
      if (typeof args['x'] === 'number' && typeof args['y'] === 'number' && snap.w && snap.h) {
        const at = { x: args['x'] * snap.w, y: args['y'] * snap.h }
        // What was under the point is still there, in the same place: the approval was for that.
        if (typeof args['mark'] === 'string') {
          const under = args['scrollY'] === (snap.scrollY ?? 0) ? (await this.deps.host(lane, 'at', at)).under : undefined
          if (under?.mark !== args['mark'] || norm(under.label) !== norm(target)) return { ok: false, text: L('core.browser.pointMoved', { tool: 'browser_screenshot' }) }
        }
        r = await this.deps.host(lane, 'click', at)
      } else {
        // An element with no name is the same one only at the same number, still with no name.
        const same = target ? (snap.elements ?? []).filter((e) => norm(e.label) === norm(target) && !!e.loose === !!args['loose']) : (snap.elements ?? []).filter((e) => e.ref === args['ref'] && !e.label && !!e.loose === !!args['loose'])
        const el = same.find((e) => e.ref === args['ref']) ?? same.find((e) => e.inView) ?? same[0]
        if (!el) return { ok: false, text: L('core.browser.refIsNoLongerOnThePageNothing', { target, hasTarget: !!target, ref: !target ? String(args['ref']) : undefined }) }
        // A key on a field: back in the field, then the key. On a button, Enter or Space is its click.
        r = await this.deps.host(lane, 'click', { ref: el.ref })
        if (key && el.role === 'campo') r = await this.deps.host(lane, 'key', { key })
      }
      return { ok: true, text: await this.after(lane, r, { label: L('core.browser.clickedApproved'), detail: target }).then((x) => (x.content[0] as { text: string }).text) }
    } catch (e) {
      return { ok: false, text: failed(e) }
    } finally {
      this.live(lane)
      this.update(lane, { doing: undefined })
    }
  }

  // A downloaded file, copied into the artifact store as it is now: the card in the chat opens that copy.
  // Read without following a link, in case one took the file's place since it was checked.
  private keepFile(lane: string, agentId: string, ctx: Ctx, path: string, name: string, title: string): Artifact | { error: string } {
    let data: Buffer
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      const s = fstatSync(fd)
      if (!s.isFile() || s.size > MAX_FILE_BYTES) return { error: L('core.browser.nameIsOverTheKbLimit', { name, kb: kb(MAX_FILE_BYTES) }) }
      data = readFileSync(fd)
    } finally {
      closeSync(fd)
    }
    const id = randomUUID()
    const dir = join(this.deps.dataDir, 'artifacts', id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, name), data)
    const url = listDownloads(this.downloads(lane)).find((f) => f.name === name)?.url
    const artifact: Artifact = { id, agentId, conversationId: ctx.conversationId, messageId: ctx.messageId, kind: artifactKind(name), name, title, source: url ?? name, size: data.length, createdAt: Date.now() }
    this.deps.db.saveArtifact(artifact)
    this.deps.emit({ type: 'artifact', artifact })
    return artifact
  }

  private keep(agentId: string, ctx: Ctx, jpeg: Buffer, title: string, source: string): Artifact {
    const id = randomUUID()
    const name = `tela-${new Date().toISOString().replace(/[:.]/g, '-')}.jpg`
    const dir = join(this.deps.dataDir, 'artifacts', id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, name), jpeg)
    const artifact: Artifact = { id, agentId, conversationId: ctx.conversationId, messageId: ctx.messageId, kind: 'image', name, title, source, size: jpeg.length, createdAt: Date.now() }
    this.deps.db.saveArtifact(artifact)
    this.deps.emit({ type: 'artifact', artifact })
    return artifact
  }
}
