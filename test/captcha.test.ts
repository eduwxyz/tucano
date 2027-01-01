import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { Browser, browserTools, CAPTCHA, describePage, type BotCheck, type BrowserHost } from '../src/core/browser'
import { picture, tick, type CaptchaTab } from '../src/core/chrome-captcha'
import { Db } from '../src/core/db'
import { VirtualDisplay, xauthority } from '../src/core/display'
import { callTool, fakeEngine } from '../src/core/engines/fake'
import type { Engine } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { Runner } from '../src/core/runs'
import { alwaysRules, captchaRule, kindOfRule } from '../src/shared/always'
import { captchaFirst, captchaSized, frameCaptcha, readMoves } from '../src/shared/captcha'
import type { Agent, BrowserElement, BrowserReply, Settings } from '../src/shared/types'
import { readWall, type PageSigns } from '../src/shared/wall'

describe('what a captcha is', () => {
  it('goes by the address of the frame, and only by its vendor’s own', () => {
    expect(frameCaptcha('https://www.google.com/recaptcha/api2/anchor?ar=1&k=x&size=normal')).toEqual({ vendor: 'recaptcha', part: 'checkbox' })
    expect(frameCaptcha('https://www.google.com/recaptcha/enterprise/bframe?k=x')).toEqual({ vendor: 'recaptcha', part: 'puzzle' })
    expect(frameCaptcha('https://www.google.com/recaptcha/api2/anchor?size=invisible')).toBeUndefined()
    expect(frameCaptcha('https://newassets.hcaptcha.com/captcha/v1/a/static/hcaptcha.html#frame=checkbox&id=0')).toEqual({ vendor: 'hcaptcha', part: 'checkbox' })
    expect(frameCaptcha('https://newassets.hcaptcha.com/captcha/v1/a/static/hcaptcha.html#frame=challenge&id=0')).toEqual({ vendor: 'hcaptcha', part: 'puzzle' })
    expect(frameCaptcha('https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/turnstile/f/av0')).toEqual({ vendor: 'turnstile', part: 'checkbox' })
    for (const other of ['https://hcaptcha.com.evil.example/#frame=challenge', 'https://evilhcaptcha.com/#frame=challenge', 'http://challenges.cloudflare.com/x', 'https://www.google.com/maps', 'about:blank', ''])
      expect(frameCaptcha(other), other).toBeUndefined()
  })

  it('has the size of one, and the puzzle comes before the box that opened it', () => {
    const box = { x: 0, y: 0, w: 300, h: 65 }
    expect(captchaSized('checkbox', box)).toBe(true)
    expect(captchaSized('checkbox', { ...box, w: 1, h: 1 })).toBe(false)
    expect(captchaSized('puzzle', { ...box, w: 1280, h: 800 })).toBe(false)
    expect(captchaFirst([{ vendor: 'hcaptcha', part: 'checkbox', box }, { vendor: 'hcaptcha', part: 'puzzle', box }])?.part).toBe('puzzle')
  })

  it('takes moves inside the picture, all of them or none', () => {
    const size = { w: 400, h: 580 }
    expect(readMoves([{ kind: 'click', x: 10, y: 20 }, { kind: 'drag', x: 5, y: 500, x2: 200 }], size)).toEqual([
      { kind: 'click', x: 10, y: 20 },
      { kind: 'drag', x: 5, y: 500, x2: 200, y2: 500 }
    ])
    expect(readMoves([{ kind: 'hold', x: 1, y: 1, ms: 99_999 }], size)).toEqual([{ kind: 'hold', x: 1, y: 1, ms: 15_000 }])
    for (const bad of [[], 'click', [{ kind: 'click', x: 401, y: 1 }], [{ kind: 'click', x: 1, y: 1 }, { kind: 'drag', x: 1, y: 1 }], [{ kind: 'click', x: 'a', y: 1 }], [null]]) expect(readMoves(bad, size)).toBeUndefined()
  })

  it('knows Cloudflare’s page in another language', () => {
    const signs: PageSigns = { chars: 260, more: false, words: 'nopecha.com ellenőrzés folyamatban', links: 2, fields: 0, buttons: 0, password: 0, frames: [], marks: ['cloudflare-challenge'] }
    expect(readWall(signs, { url: 'https://nopecha.com/demo/cloudflare', title: 'Egy pillanat…' })?.kind).toBe('challenge')
    expect(readWall({ ...signs, marks: [], words: 'não é possível acessar a página (erro 403 ) por favor, tente' }, { url: 'https://www.magazineluiza.com.br/' })?.kind).toBe('blocked')
  })
})

describe('the screen in memory', () => {
  it('has a password of its own, in the format X reads', () => {
    const file = xauthority(Buffer.alloc(16, 7))
    expect(file.subarray(0, 6)).toEqual(Buffer.from([255, 255, 0, 0, 0, 0]))
    expect(file.subarray(6, 26).toString('latin1')).toBe('\0\x12MIT-MAGIC-COOKIE-1')
    expect(file.subarray(26)).toEqual(Buffer.concat([Buffer.from([0, 16]), Buffer.alloc(16, 7)]))
  })

  it('is no screen where the program is missing or won’t start', async () => {
    expect(new VirtualDisplay(10, 10, undefined).can).toBe(process.platform === 'linux' && new VirtualDisplay(10, 10).can)
    const broken = new VirtualDisplay(10, 10, join(tmpdir(), 'no-xvfb-here'))
    expect(await broken.env()).toBeUndefined()
    expect(broken.can).toBe(false)
  })
})

const lia: Agent = { id: 'lia-0001', name: 'Lia', handle: 'lia', role: '', color: 'rose', instructions: '', modelId: 'opus', effort: 'high', limit: 1_000_000, used: 0, grants: {}, memory: 'read', computer: false, browser: true, archived: false }
const SITE = 'loja.example'
const box = { x: 0, y: 0, w: 400, h: 580 }
const ctx = { conversationId: 'c1', messageId: 'm1' }
const said = (r: { content: unknown[] }): string => (r.content as { type: string; text?: string }[]).filter((c) => c.type === 'text').map((c) => c.text).join('\n')
const pictures = (r: { content: unknown[] }): number => (r.content as { type: string }[]).filter((c) => c.type === 'image').length

// A site whose box opens a puzzle, which the click at 100,100 answers.
// `window`: there is a real window to be had, and what the site shows in it.
function fakeSite(o: { opens?: 'puzzle' | 'nothing' | 'box'; window?: 'none' | 'box' | 'puzzle' } = {}): { host: BrowserHost; ops: { op: string; args?: Record<string, unknown> }[]; state: { captcha: 'box' | 'puzzle' | 'none' } } {
  const state = { captcha: 'box' as 'box' | 'puzzle' | 'none' }
  const ops: { op: string; args?: Record<string, unknown> }[] = []
  let headful = false
  const host: BrowserHost = async (_lane, op, args) => {
    ops.push({ op, args })
    const seen = (): Partial<BrowserReply> => (state.captcha === 'none' ? {} : { captcha: { vendor: 'recaptcha', part: state.captcha === 'box' ? 'checkbox' : 'puzzle', box } })
    const here: BrowserReply = { url: `https://www.${SITE}/entrar`, title: 'Entrar', frame: 'anBlZw==', w: 1280, h: 800, shown: false, ...(headful ? { headful } : {}) }
    if (op === 'headful') {
      if (!o.window || headful) return { ...here, headful }
      headful = true
      state.captcha = o.window
      return { ...here, headful }
    }
    if (op !== 'captcha') return { ...here, ...(op === 'snapshot' ? { elements: [], ...seen() } : {}) }
    const was = state.captcha === 'none' ? {} : { captchaWas: 'recaptcha' as const }
    if (args?.['tick'] && state.captcha === 'box') state.captcha = o.opens === 'nothing' ? 'none' : o.opens === 'box' ? 'box' : 'puzzle'
    const moves = args?.['moves'] as { x: number; y: number }[] | undefined
    if (moves?.some((m) => m.x === 100 && m.y === 100)) state.captcha = 'none'
    return { ...here, ...was, ...seen(), ...(state.captcha === 'puzzle' ? { picture: { data: 'anBlZw==', w: 690, h: 1000 } } : {}) }
  }
  return { host, ops, state }
}

describe('an agent on a captcha', () => {
  let db: Db
  let dir: string
  let checks: BotCheck[]
  const browserOf = (host: BrowserHost): Browser => new Browser({ host, db, dataDir: dir, emit: () => {}, me: () => 'Edu', wallWaitMs: 0, onCheck: (e) => checks.push(e) })
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ad-captcha-'))
    db = new Db(join(dir, 'test.db'))
    db.saveAgent(lia)
    checks = []
  })

  it('is told of it on the page, by the tool that deals with it', () => {
    expect(describePage({ url: 'https://x.example', title: 'X', captcha: { vendor: 'hcaptcha', part: 'checkbox', box } })).toContain(CAPTCHA)
    expect(browserTools().find((t) => t.name === CAPTCHA)).toBeTruthy()
  })

  it('that only wants its box ticked passes with no question', async () => {
    const site = fakeSite({ opens: 'nothing' })
    const out = await browserOf(site.host).call(lia, CAPTCHA, {}, ctx)
    expect(out.approval).toBeUndefined()
    expect(out.result.isError).toBeFalsy()
    expect(checks).toEqual([{ kind: 'captcha', vendor: 'recaptcha', result: 'ticked', window: false, exit: 'direct' }])
  })

  it('with a puzzle asks first, and shows none of it until allowed; then answers it', async () => {
    const site = fakeSite()
    const b = browserOf(site.host)
    const asked = await b.call(lia, CAPTCHA, {}, ctx)
    expect(asked.approval).toMatchObject({ args: { captcha: SITE, vendor: 'recaptcha' }, granted: false })
    expect(pictures(asked.result)).toBe(0)
    // Not yet allowed: moves go nowhere.
    expect((await b.call(lia, CAPTCHA, { moves: [{ kind: 'click', x: 100, y: 100 }] }, ctx)).result.isError).toBe(true)
    expect(site.ops.some((o) => o.args?.['moves'])).toBe(false)

    expect((await b.approved(lia, asked.approval!.args)).ok).toBe(true)
    const shown = await b.call(lia, CAPTCHA, {}, ctx)
    expect(pictures(shown.result)).toBe(1)
    expect(said(shown.result)).toContain('690')
    expect((await b.call(lia, CAPTCHA, { moves: [{ kind: 'click', x: 700, y: 1 }] }, ctx)).result.isError).toBe(true) // off the picture
    const done = await b.call(lia, CAPTCHA, { moves: [{ kind: 'click', x: 100, y: 100 }], final: true }, ctx)
    expect(done.result.isError).toBeFalsy()
    expect(site.state.captcha).toBe('none')
    expect(checks.at(-1)).toMatchObject({ result: 'solved' })
  })

  it('goes to a real window when the box won’t take a browser with none, and says the page is a new one', async () => {
    const site = fakeSite({ opens: 'box', window: 'none' })
    const done = await browserOf(site.host).call(lia, CAPTCHA, {}, ctx)
    expect(said(done.result)).toContain('página nova')
    expect(site.ops.filter((o) => o.op === 'headful')).toHaveLength(1)
    expect(checks).toEqual([{ kind: 'captcha', vendor: 'recaptcha', result: 'passed', window: true, exit: 'direct' }])
  })

  it('says it stays when the window doesn’t help either, and goes on with a puzzle that opens there', async () => {
    const stuck = fakeSite({ opens: 'box', window: 'box' })
    expect(said((await browserOf(stuck.host).call(lia, CAPTCHA, {}, ctx)).result)).toContain('não passou')
    expect(checks).toEqual([{ kind: 'captcha', vendor: 'recaptcha', result: 'stuck', window: true, exit: 'direct' }])
    const puzzle = fakeSite({ opens: 'box', window: 'puzzle' })
    expect((await browserOf(puzzle.host).call(lia, CAPTCHA, {}, ctx)).approval).toMatchObject({ args: { captcha: SITE } })
  })

  it('stops after three answers that don’t pass, and leaves it to the person', async () => {
    const site = fakeSite()
    const b = browserOf(site.host)
    b.allowCaptcha(lia, SITE)
    await b.call(lia, CAPTCHA, {}, ctx)
    const wrong = { moves: [{ kind: 'click', x: 5, y: 5 }], final: true }
    expect(pictures((await b.call(lia, CAPTCHA, wrong, ctx)).result)).toBe(1)
    expect(pictures((await b.call(lia, CAPTCHA, wrong, ctx)).result)).toBe(1)
    const over = await b.call(lia, CAPTCHA, wrong, ctx)
    expect(over.result.isError).toBe(true)
    expect(said(over.result)).toContain('ask_user')
    const n = site.ops.length
    expect((await b.call(lia, CAPTCHA, {}, ctx)).result.isError).toBe(true)
    expect(site.ops).toHaveLength(n) // nothing more was tried on the page
    // I took it over and gave it back: what is there now is a new one.
    b.setShown('lia-0001', true)
    b.setShown('lia-0001', false)
    expect(pictures((await b.call(lia, CAPTCHA, {}, ctx)).result)).toBe(1)
  })

  it('that goes on asking after right answers is answered on, well past eight, and not for ever', async () => {
    const site = fakeSite()
    const b = browserOf((lane, op, args) => site.host(lane, op, args).then((r) => (op === 'captcha' && args?.['moves'] ? { ...r, captchaWrong: false } : r)))
    b.allowCaptcha(lia, SITE)
    await b.call(lia, CAPTCHA, {}, ctx)
    const right = { moves: [{ kind: 'click', x: 5, y: 5 }], final: true }
    for (let i = 0; i < 15; i++) expect(pictures((await b.call(lia, CAPTCHA, right, ctx)).result), `answer ${i + 1}`).toBe(1)
    expect((await b.call(lia, CAPTCHA, right, ctx)).result.isError).toBe(true)
  })

  it('whose puzzle closed for taking too long has its box ticked again, and that is no wrong answer', async () => {
    const site = fakeSite()
    const b = browserOf((lane, op, args) => {
      if (op === 'captcha' && args?.['moves']) site.state.captcha = 'box'
      return site.host(lane, op, args)
    })
    b.allowCaptcha(lia, SITE)
    await b.call(lia, CAPTCHA, {}, ctx)
    for (let i = 0; i < 4; i++) {
      const r = (await b.call(lia, CAPTCHA, { moves: [{ kind: 'click', x: 5, y: 5 }], final: true }, ctx)).result
      expect(pictures(r)).toBe(1)
      expect(said(r)).toMatch(/3 (respostas erradas|wrong answers)/)
    }
  })

  it('says so when ticking the box doesn’t convince the site', async () => {
    const out = await browserOf(fakeSite({ opens: 'box' }).host).call(lia, CAPTCHA, {}, ctx)
    expect(out.approval).toBeUndefined()
    expect(checks).toEqual([{ kind: 'captcha', vendor: 'recaptcha', result: 'stuck', window: false, exit: 'direct' }])
  })

  describe('solved, that expires while the person decides on what comes after it', () => {
    const el = (o: Partial<BrowserElement>): BrowserElement => ({ ref: 1, role: 'campo', label: 'Nome', inView: true, ...o })
    // A form whose captcha passed, with its send button waiting for approval; by the time of the yes, it expired.
    const asked = async () => {
      const site = fakeSite()
      const form = { name: 'Ana', clicks: 0 }
      const b = browserOf(async (lane, op, args) => {
        if (op === 'click') form.clicks++
        const r = await site.host(lane, op, args)
        return op === 'snapshot' ? { ...r, elements: [el({ value: form.name }), el({ ref: 2, role: 'botão', label: 'Enviar' })] } : r
      })
      b.allowCaptcha(lia, SITE)
      await b.call(lia, CAPTCHA, {}, ctx)
      await b.call(lia, CAPTCHA, right, ctx)
      const send = await b.call(lia, 'browser_click', { target: 'Enviar' }, ctx)
      expect(send.approval).toBeTruthy()
      site.state.captcha = 'box'
      return { site, form, b, args: send.approval!.args }
    }
    const right = { moves: [{ kind: 'click', x: 100, y: 100 }], final: true }

    it('is solved again, and the app makes the approved click by itself, once, with no other question', async () => {
      const { b, form, args } = await asked()
      const yes = await b.approved(lia, args)
      expect(yes).toMatchObject({ ok: true, later: true })
      expect(yes.text).toContain(CAPTCHA)
      expect(form.clicks).toBe(0) // clicked now, the site would refuse it
      await b.call(lia, CAPTCHA, {}, ctx)
      const out = await b.call(lia, CAPTCHA, right, ctx)
      expect(out.approval).toBeUndefined()
      expect(out.result.isError).toBeFalsy()
      expect(form.clicks).toBe(1)
      expect((await b.call(lia, 'browser_click', { target: 'Enviar' }, ctx)).approval).toBeTruthy() // the next one asks
      expect(form.clicks).toBe(1)
    })

    it('counts for nothing once the agent does something else, the form says something else, or the person took over', async () => {
      const spoil = [
        async (x: Awaited<ReturnType<typeof asked>>) => void (await x.b.call(lia, 'browser_type', { target: 'Nome', text: 'Outra' }, ctx)),
        async (x: Awaited<ReturnType<typeof asked>>) => void (x.form.name = 'Outra'),
        async (x: Awaited<ReturnType<typeof asked>>) => (x.b.setShown('lia-0001', true), x.b.setShown('lia-0001', false))
      ]
      for (const change of spoil) {
        const x = await asked()
        await x.b.approved(lia, x.args)
        await change(x)
        x.b.allowCaptcha(lia, SITE)
        await x.b.call(lia, CAPTCHA, {}, ctx)
        await x.b.call(lia, CAPTCHA, right, ctx)
        expect(x.site.state.captcha).toBe('none')
        expect(x.form.clicks).toBe(0)
      }
    })

    it('with the form no longer as approved by then, nothing is clicked and it says so', async () => {
      const { b, form, args } = await asked()
      form.name = '' // the page loaded again
      const r = await b.approved(lia, args)
      expect(r.ok).toBe(false)
      expect(r.later).toBeUndefined()
      expect(form.clicks).toBe(0)
    })

    it('still good by then, the click is made right away', async () => {
      const { b, form, site, args } = await asked()
      site.state.captcha = 'none'
      expect(await b.approved(lia, args)).toMatchObject({ ok: true })
      expect(form.clicks).toBe(1)
    })
  })

  it('can be allowed for good, one site at a time, never in someone’s own profile', () => {
    const a = { connectorId: 'navegador', tool: CAPTCHA, args: { captcha: SITE }, highRisk: false }
    expect(alwaysRules(a)).toEqual([captchaRule(SITE)])
    expect(kindOfRule(captchaRule(SITE).slice('navegador:'.length))).toContain(SITE)
    expect(alwaysRules({ ...a, account: 'ana' })).toEqual([])
    expect(alwaysRules({ connectorId: 'navegador', tool: 'browser_click', args: { target: 'Publicar' }, highRisk: false })).toEqual([])
  })
})

describe('the permission, through a reply', () => {
  const ready = { installed: true, loggedIn: true }
  const settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' } as Settings
  async function reply(agent: Partial<Agent>, run: (o: { db: Db; r: Runner; results: { content: { type: string; text?: string }[] }[] }) => Promise<void>, o: { host?: BrowserHost; turn?: (call: (tool: string, args: Record<string, unknown>) => Promise<{ content: { type: string; text?: string }[] }>, prompt: string) => Promise<void> } = {}): Promise<void> {
    const dataDir = mkdtempSync(join(tmpdir(), 'ad-captcha-run-'))
    const db = new Db(join(dataDir, 'test.db'))
    db.saveAgent({ ...lia, ...agent })
    db.createConversation({ id: 'c1', kind: 'channel', name: 'compras', members: [lia.id] })
    const browser = new Browser({ host: o.host ?? fakeSite().host, db, dataDir, emit: () => {}, me: () => 'Edu', wallWaitMs: 0 })
    const gateway = new Gateway()
    await gateway.start()
    const results: { content: { type: string; text?: string }[] }[] = []
    const claude: Engine = {
      id: 'claude',
      async *run(turn) {
        const call = async (tool: string, args: Record<string, unknown>) => (await callTool(turn.mcpUrl!, tool, { _stage: 'Entrar', ...args })) as (typeof results)[number]
        if (o.turn) await o.turn(call, turn.prompt)
        else {
          await call('browser_open', { url: `https://www.${SITE}/entrar` })
          results.push(await call(CAPTCHA, {}))
        }
        yield { type: 'done', text: 'ok', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
      }
    }
    const others = Object.fromEntries((['codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint', 'copilot', 'dsh'] as const).map((id) => [id, fakeEngine(id)]))
    const r = new Runner({ db, engines: { claude, ...others } as never, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'w-')), gateway, browser })
    await run({ db, r, results })
    await gateway.stop()
  }

  it('asked once, it goes on by itself; "always" keeps it for that site, and it isn’t asked again', async () => {
    await reply({}, async ({ db, r, results }) => {
      await r.send('c1', '@lia entra na loja')
      await r.idle()
      const [ap] = db.approvals()
      expect(ap).toMatchObject({ connectorId: 'navegador', tool: CAPTCHA, args: { captcha: SITE }, state: 'pending' })
      expect(db.message(ap!.messageId)!.run!.artifactIds).toHaveLength(1) // the card shows the screen
      expect(pictures(results[0]!)).toBe(0)
      await r.decide(ap!.id, 'approved', undefined, true)
      await r.idle()
      expect(db.agent(lia.id)!.autoApprove).toEqual([captchaRule(SITE)])
      expect(pictures(results.at(-1)!)).toBe(1)
      await r.send('c1', '@lia de novo')
      await r.idle()
      expect(db.approvals()).toHaveLength(1)
    })
  })

  it('a click approved after its captcha expired is made once, with one approval in all', async () => {
    const site = fakeSite()
    let clicks = 0
    const host: BrowserHost = async (lane, op, args) => {
      if (op === 'click') clicks++
      const r = await site.host(lane, op, args)
      return op === 'snapshot' ? { ...r, elements: [{ ref: 1, role: 'botão', label: 'Enviar', inView: true }] } : r
    }
    const solve = { moves: [{ kind: 'click', x: 100, y: 100 }], final: true }
    const told: string[] = []
    const turn = async (call: (tool: string, args: Record<string, unknown>) => Promise<unknown>, prompt: string): Promise<void> => {
      told.push(prompt)
      if (told.length === 1) {
        await call('browser_open', { url: `https://www.${SITE}/entrar` })
        await call(CAPTCHA, {}) // told it may: the puzzle comes with the next
      }
      await call(CAPTCHA, {})
      await call(CAPTCHA, solve)
      if (told.length === 1) await call('browser_click', { target: 'Enviar' })
    }
    await reply({ autoApprove: [captchaRule(SITE)] }, async ({ db, r }) => {
      await r.send('c1', '@lia envia o formulário')
      await r.idle()
      expect(db.approvals()).toHaveLength(1)
      expect(clicks).toBe(0)
      site.state.captcha = 'box' // it expired while the person was away
      await r.decide(db.approvals()[0]!.id, 'approved')
      await r.idle()
      expect(told).toHaveLength(2)
      expect(told[1]).toContain('venceu')
      expect(clicks).toBe(1)
      expect(db.approvals()).toHaveLength(1)
      expect(db.approvals()[0]!.result).toBeUndefined() // it was let through; the app hadn't clicked by then
    }, { host, turn })
  })

  it('refused, it doesn’t try', async () => {
    await reply({}, async ({ db, r, results }) => {
      await r.send('c1', '@lia entra na loja')
      await r.idle()
      await r.decide(db.approvals()[0]!.id, 'refused')
      await r.idle()
      expect(results.every((x) => pictures(x) === 0)).toBe(true)
      expect(db.agent(lia.id)!.autoApprove ?? []).toEqual([])
    })
  })

  it('with no guardrails it isn’t asked at all', async () => {
    await reply({ autonomy: 'free', outsideGuard: false }, async ({ db, r, results }) => {
      await r.send('c1', '@lia entra na loja')
      await r.idle()
      expect(db.approvals()).toEqual([])
      expect(pictures(results[0]!)).toBe(1)
      expect(db.message(db.messages().at(-1)!.id)!.run!.artifactIds ?? []).toEqual([]) // and no picture of a question nobody was asked
    })
  })
})

describe('the picture of a reCAPTCHA', () => {
  // A tab whose captcha has a tile changing for its first few looks.
  const tab = (changing: number): { tab: CaptchaTab; did: string[] } => {
    const did: string[] = []
    let left = changing
    const cmd: CaptchaTab['cmd'] = async (method, params) => {
      if (method === 'Page.createIsolatedWorld') return { executionContextId: 1 }
      if (method === 'Runtime.evaluate') {
        const shows = String(params?.['expression']).includes('dynamic-selected') && left-- > 0
        did.push(shows ? 'changing' : 'whole')
        return { result: { value: shows } }
      }
      if (method === 'Page.captureScreenshot') return did.push('picture'), { data: 'A'.repeat(200_000) }
      return {}
    }
    return { did, tab: { cmd, send: cmd, run: async () => ({ w: 1280, h: 800, x: 0, y: 0 }) as never, context: async () => 1, press: async () => {}, drag: async () => {} } }
  }
  it('is taken once no tile is on its way to another photo', async () => {
    const t = tab(3)
    const r = await picture(t.tab, { vendor: 'recaptcha', part: 'puzzle', box: { x: 0, y: 0, w: 400, h: 580 }, frame: 'f' })
    expect(r.picture).toBeTruthy()
    expect(t.did.slice(0, 5)).toEqual(['changing', 'changing', 'changing', 'whole', 'picture'])
  })
})

// A login whose Turnstile goes away while it thinks, as the Olist's does: refused, it is back 2 s later.
function turnstile(o: { back: boolean; answers?: boolean }): { tab: CaptchaTab; presses: () => number } {
  let pressedAt = 0
  let presses = 0
  const away = (): boolean => !!pressedAt && Date.now() - pressedAt > 300 && !(o.back && Date.now() - pressedAt > 2000)
  const box = (): unknown => ({ x: 10, y: 10, w: 300, h: 65, seen: !away() })
  const tab: CaptchaTab = {
    cmd: async (method, params) => {
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'top', loaderId: 'one', url: 'https://erp.example/login' }, childFrames: [{ frame: { id: 'cf', url: 'https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/turnstile/f/av0' } }] } }
      if (method === 'DOM.getFrameOwner') return { backendNodeId: 1 }
      if (method === 'DOM.resolveNode') return { object: { objectId: 'o' } }
      if (method === 'Runtime.callFunctionOn') return { result: { value: String(params?.['functionDeclaration']).includes('points') ? true : box() } }
      return {}
    },
    send: async () => ({ targetInfos: [] }),
    run: async <T,>(code: string) => (code.includes('innerWidth, h: innerHeight })') && !code.includes('tokens') ? { w: 1280, h: 800 } : { passed: !!o.answers && away(), inPage: null, w: 1280, h: 800 }) as T,
    context: async () => 1,
    press: async () => void (presses++, (pressedAt = Date.now())),
    drag: async () => {}
  }
  return { tab, presses: () => presses }
}

describe('a Turnstile that goes away while it thinks', () => {
  it('has not passed when it comes back unticked', async () => {
    const t = turnstile({ back: true })
    const r = await tick(t.tab)
    expect(r.left).toMatchObject({ vendor: 'turnstile', part: 'checkbox' })
    expect(t.presses()).toBe(2)
  }, 30_000)

  it('has when it stays away, and at once when the page has its answer', async () => {
    expect((await tick(turnstile({ back: false }).tab)).left).toBeUndefined()
    const at = Date.now()
    const r = await tick(turnstile({ back: false, answers: true }).tab)
    expect(r).toMatchObject({ was: { vendor: 'turnstile' } })
    expect(r.left).toBeUndefined()
    expect(Date.now() - at).toBeLessThan(4500)
  }, 30_000)
})
