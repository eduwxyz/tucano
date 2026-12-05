// An agent's browser with several people: a profile per person and one for the team (shared/lane.ts), so
// what one person signed in to is never open for whoever asks that agent next. The real Browser, Vault,
// People and database; only the page is fake, and it keeps one page per profile, as the hosts do.
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { cookieOfSite, laneAgent, laneKey, onSite, siteOf, siteOrigins } from '../src/shared/lane'
import type { CoreEvent, Snapshot } from '../src/shared/rpc'
import type { Agent, BrowserElement, BrowserReply, BrowserView, Person } from '../src/shared/types'
import { Browser, BROWSER_OWNER, laneOf, type BrowserHost } from '../src/core/browser'
import { systemPrompt } from '../src/core/context'
import { Db, MIGRATIONS } from '../src/core/db'
import { downloadsFolder, land, partialFolder } from '../src/core/downloads'
import { People } from '../src/core/people'
import { plainCipher, Secrets } from '../src/core/secrets'
import { Vault } from '../src/core/vault'

const PASSWORD = 'luz-S3nha!secreta'
const lia = (extra: Partial<Agent> = {}): Agent => ({
  id: 'a1', name: 'Lia', handle: 'lia', role: 'Contas', color: 'rose', instructions: '', modelId: 'opus', effort: 'high',
  limit: 1_000_000, used: 0, grants: {}, memory: 'read', computer: false, browser: true, archived: false, ...extra
})
const el = (ref: number, role: string, label: string, extra: Partial<BrowserElement> = {}): BrowserElement => ({ ref, role, label, inView: true, ...extra })
const ELEMENTS = [el(1, 'campo', 'Email'), el(2, 'campo', 'Senha'), el(3, 'botão', 'Entrar'), el(4, 'botão', 'Publicar')]
const text = (r: { content: unknown[] }): string => (r.content.filter((c) => (c as { type: string }).type === 'text') as { text: string }[]).map((c) => c.text).join('\n')
const tick = (ms = 20): Promise<void> => new Promise((r) => setTimeout(r, ms))

// One page per profile, as Chrome keeps one per folder: what a call does to one never shows in another.
type Call = { lane: string; op: string; args?: Record<string, unknown> }
function fakeHost(): { host: BrowserHost; calls: Call[]; pages: Map<string, { url: string; title: string; shown: boolean }> } {
  const pages = new Map<string, { url: string; title: string; shown: boolean }>()
  const calls: Call[] = []
  const host: BrowserHost = async (lane, op, args) => {
    calls.push({ lane, op, ...(args ? { args } : {}) })
    if (op === 'clear' || op === 'close') {
      pages.delete(lane)
      return { url: '', title: '' }
    }
    const p = pages.get(lane) ?? { url: '', title: '', shown: false }
    pages.set(lane, p)
    if (op === 'open') Object.assign(p, { url: String(args?.['url']), title: 'Página' })
    if (op === 'forget' && onSite(p.url, String(args?.['site']))) Object.assign(p, { url: 'about:blank', title: '' })
    const here: BrowserReply = { url: p.url, title: p.title, frame: Buffer.from('jpeg').toString('base64'), w: 1280, h: 800, shown: p.shown }
    return op === 'snapshot' ? { ...here, frame: undefined, elements: ELEMENTS } : here
  }
  return { host, calls, pages }
}
const lanesOf = (calls: Call[], op: string): string[] => calls.filter((c) => c.op === op).map((c) => c.lane)

// A Tucano with three people that never said whose its agents' browsers were (a team from before): the
// profile it had is the team's, and each person's starts empty.
function team(): { db: Db; dataDir: string; owner: string } {
  const dataDir = mkdtempSync(join(tmpdir(), 'tucano-lanes-'))
  const db = new Db(join(dataDir, 'test.db'))
  db.addPerson({ id: 'ana', name: 'Ana', role: 'member', about: '' })
  db.addPerson({ id: 'bia', name: 'Bia', role: 'admin', about: '' })
  db.saveAgent(lia())
  db.createConversation({ id: 'dm-ana', kind: 'dm', name: 'a1', members: ['a1'], owner: 'ana' })
  db.createConversation({ id: 'dm-bia', kind: 'dm', name: 'a1', members: ['a1'], owner: 'bia' })
  db.createConversation({ id: 'geral', kind: 'channel', name: 'geral', members: ['a1'] })
  return { db, dataDir, owner: db.ownerId() }
}
// How a reply reaches the browser: for a person in their own DM (their profile), or in a channel (the team's).
const inDm = (person: string) => ({ conversationId: `dm-${person}`, messageId: 'm1', personId: person, profile: person })
const inChannel = (person: string) => ({ conversationId: 'geral', messageId: 'm1', personId: person })

describe('a lane: one profile of one agent', () => {
  it('is the agent’s id, or the agent’s id with whose profile it is', () => {
    expect(laneKey('a1')).toBe('a1')
    expect(laneKey('a1', 'team')).toBe('a1~team')
    expect(laneKey('a1', 'ana')).toBe('a1~ana')
    for (const lane of ['a1', 'a1~team', 'a1~ana']) expect(laneAgent(lane)).toBe('a1')
    expect(laneAgent('.shot-12-34')).toBe('.shot-12-34')
  })

  it('knows a site by its host, and which cookies and pages are that site’s', () => {
    expect(siteOf('https://www.Banco.example/extrato?x=1')).toBe('banco.example')
    expect(siteOf('http://conta.luz.com.br:8443/')).toBe('conta.luz.com.br')
    for (const no of ['about:blank', 'file:///etc/passwd', 'chrome://settings', '', 'nada']) expect(siteOf(no), no).toBeUndefined()
    expect(onSite('https://conta.banco.example/a', 'banco.example')).toBe(true)
    expect(onSite('https://banco.example.evil.test/', 'banco.example')).toBe(false)
    // The site's own, a part of it, and the domain it is part of; never a stranger that ends the same.
    for (const d of ['banco.example', '.banco.example', 'login.banco.example', '.example']) expect(cookieOfSite(d, 'banco.example'), d).toBe(true)
    for (const d of ['outrobanco.example', 'banco.example.evil.test', 'evil-banco.example', '']) expect(cookieOfSite(d, 'banco.example'), d).toBe(false)
    expect(siteOrigins('banco.example')).toEqual(['https://banco.example', 'http://banco.example', 'https://www.banco.example', 'http://www.banco.example'])
  })

  it('alone, an agent has one profile, where it always was', () => {
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'tucano-lanes-')), 'test.db'))
    const lane = laneOf(db)
    expect(db.teamMode()).toBe(false)
    expect(lane('a1')).toBe('a1')
    expect(lane('a1', db.ownerId())).toBe('a1')
  })

  it('after the first invite, the profile it had is the person’s who was alone, and the team’s is a new one', () => {
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'tucano-lanes-')), 'test.db'))
    // What inherit() leaves (src/core/index.ts; test/personal-browser-core.test.ts runs the real one).
    db.setMeta('heritageAt', '1')
    db.setMeta(BROWSER_OWNER, db.ownerId())
    db.addPerson({ id: 'ana', name: 'Ana', role: 'member', about: '' })
    const lane = laneOf(db)
    expect(lane('a1', db.ownerId())).toBe('a1')
    expect(lane('a1')).toBe('a1~team')
    expect(lane('a1', 'ana')).toBe('a1~ana')
  })

  it('a database from before gains the list of sites, empty, and names no one as the profiles’ owner', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'tucano-lanes-')), 'before.db')
    const raw = new DatabaseSync(file)
    for (const m of MIGRATIONS.slice(0, -1)) raw.exec(m)
    raw.exec(`PRAGMA user_version = ${MIGRATIONS.length - 1}`)
    raw.exec("INSERT INTO people (id, name, role, about, created_at) VALUES ('p2', 'Bia', 'member', '', 1)")
    raw.close()
    const db = new Db(file)
    expect(db.people().length).toBeGreaterThan(1)
    expect(db.browserSites()).toEqual([])
    expect(db.meta(BROWSER_OWNER)).toBeUndefined()
    expect(laneOf(db)('a1')).toBe('a1')
    expect(laneOf(db)('a1', 'p2')).toBe('a1~p2')
  })

  it('in a team from before, the profile it shared is the team’s, and each person’s starts empty', () => {
    const { db, owner } = team()
    const lane = laneOf(db)
    expect(db.meta(BROWSER_OWNER)).toBeUndefined()
    expect(lane('a1')).toBe('a1')
    expect(lane('a1', 'ana')).toBe('a1~ana')
    expect(lane('a1', owner)).toBe(`a1~${owner}`)
  })
})

describe('with several people', () => {
  let db: Db
  let dataDir: string
  let owner: string
  let events: CoreEvent[]
  let fake: ReturnType<typeof fakeHost>
  let vault: Vault
  let browser: Browser
  let back: { agentId: string; person?: string }[]

  beforeEach(() => {
    ;({ db, dataDir, owner } = team())
    events = []
    back = []
    fake = fakeHost()
    vault = new Vault({ db, secrets: new Secrets(db, plainCipher) })
    browser = new Browser({ host: fake.host, db, dataDir, emit: (e) => events.push(e), me: () => 'Edu', logins: vault, onHandback: (agentId, person) => void back.push({ agentId, ...(person ? { person } : {}) }), downloadWaitMs: 50 })
  })

  it('a reply works in the profile of whoever it is for in their own DM, and in the team’s anywhere else', async () => {
    await browser.call(lia(), 'navegador_abrir', { url: 'https://banco.example/ana' }, inDm('ana'))
    await browser.call(lia(), 'navegador_abrir', { url: 'https://banco.example/bia' }, inDm('bia'))
    await browser.call(lia(), 'navegador_abrir', { url: 'https://site.example/time' }, inChannel('ana'))
    expect(lanesOf(fake.calls, 'open')).toEqual(['a1~ana', 'a1~bia', 'a1'])
    // Every call of each reply went to its own profile: nothing of Ana's page was asked of another one.
    expect(new Set(fake.calls.slice(0, fake.calls.findIndex((c) => c.lane !== 'a1~ana')).map((c) => c.lane))).toEqual(new Set(['a1~ana']))
    expect(fake.pages.get('a1~ana')!.url).toBe('https://banco.example/ana')
    expect(fake.pages.get('a1~bia')!.url).toBe('https://banco.example/bia')
    expect(fake.pages.get('a1')!.url).toBe('https://site.example/time')
    // The view of each says which profile it is, and whose.
    expect(browser.view('a1~ana')).toMatchObject({ agentId: 'a1', lane: 'a1~ana', person: 'ana', url: 'https://banco.example/ana', conversationId: 'dm-ana' })
    expect(browser.view('a1~bia')).toMatchObject({ agentId: 'a1', lane: 'a1~bia', person: 'bia' })
    expect(browser.view('a1')).toMatchObject({ agentId: 'a1', lane: 'a1', url: 'https://site.example/time' })
    expect(browser.view('a1')).not.toHaveProperty('person')
    expect(browser.list()).toHaveLength(3)
  })

  it('an approved click runs in the profile it was asked in', async () => {
    await browser.call(lia(), 'navegador_abrir', { url: 'https://studio.example/video' }, inDm('ana'))
    const r = await browser.call(lia(), 'navegador_clicar', { alvo: 'Publicar' }, inDm('ana'))
    expect(r.approval?.args).toEqual({ url: 'https://studio.example/video', alvo: 'Publicar' })
    fake.calls.length = 0
    expect(await browser.approved(lia(), r.approval!.args, { profile: 'ana' })).toMatchObject({ ok: true })
    expect(fake.calls.filter((c) => c.op === 'click')).toEqual([{ lane: 'a1~ana', op: 'click', args: { ref: 4 } }])
    expect(new Set(fake.calls.map((c) => c.lane))).toEqual(new Set(['a1~ana']))
    // In the team's profile that page was never open: nothing is clicked there.
    fake.calls.length = 0
    expect(await browser.approved(lia(), r.approval!.args)).toMatchObject({ ok: false })
    expect(fake.calls.some((c) => c.op === 'click')).toBe(false)
  })

  it('a person’s own logins of the Cofre are typed only into their own profile; the team’s, into any', async () => {
    await vault.saveLogin({ id: 'ana', admin: false, team: true }, { site: 'https://conta.luz.com.br', username: 'ana@exemplo.com', password: PASSWORD, mine: true, agents: ['a1'] })
    await vault.saveLogin({ id: owner, admin: true, team: true }, { site: 'https://time.example', username: 'time@exemplo.com', password: 'senha-do-time', agents: ['a1'] })
    const fills = (): Call[] => fake.calls.filter((c) => c.op === 'fill')

    // In the channel Ana asked, but the profile is the team's: her login isn't one of its sites.
    await browser.call(lia(), 'navegador_abrir', { url: 'https://conta.luz.com.br/entrar' }, inChannel('ana'))
    const refused = await browser.call(lia(), 'navegador_login', { usuario: '#1', senha: '#2' }, inChannel('ana'))
    expect(refused.result.isError).toBe(true)
    expect(text(refused.result)).toContain('Não há login no Cofre pra https://conta.luz.com.br')
    expect(text(refused.result)).toContain('só pra: https://time.example.')
    // And it isn't told to have her sign in there: the way is their own conversation.
    expect(text(refused.result)).toContain('Este é o perfil do time')
    expect(text(refused.result)).not.toContain('assumir o navegador')
    expect(fills()).toEqual([])
    // Nor in someone else's profile.
    await browser.call(lia(), 'navegador_abrir', { url: 'https://conta.luz.com.br/entrar' }, inDm('bia'))
    expect((await browser.call(lia(), 'navegador_login', { usuario: '#1', senha: '#2' }, inDm('bia'))).result.isError).toBe(true)
    expect(fills()).toEqual([])
    // In her own DM it goes in, into her profile.
    await browser.call(lia(), 'navegador_abrir', { url: 'https://conta.luz.com.br/entrar' }, inDm('ana'))
    const ok = await browser.call(lia(), 'navegador_login', { usuario: '#1', senha: '#2' }, inDm('ana'))
    expect(ok.result.isError).toBeFalsy()
    expect(fills()).toEqual([
      { lane: 'a1~ana', op: 'fill', args: { ref: 1, text: 'ana@exemplo.com', origin: 'https://conta.luz.com.br', password: false } },
      { lane: 'a1~ana', op: 'fill', args: { ref: 2, text: PASSWORD, origin: 'https://conta.luz.com.br', password: true } }
    ])
    expect(JSON.stringify(ok.result)).not.toContain(PASSWORD)
    // The team's login works in the team's profile.
    fake.calls.length = 0
    await browser.call(lia(), 'navegador_abrir', { url: 'https://time.example/entrar' }, inChannel('ana'))
    expect((await browser.call(lia(), 'navegador_login', { usuario: '#1', senha: '#2' }, inChannel('ana'))).result.isError).toBeFalsy()
    expect(fills().map((c) => c.lane)).toEqual(['a1', 'a1'])
    // What the prompt lists goes by the same rule (the runner passes whose profile it is).
    expect(browser.loginSites('a1', 'ana')).toEqual(expect.arrayContaining(['https://conta.luz.com.br', 'https://time.example']))
    expect(browser.loginSites('a1', undefined)).toEqual(['https://time.example'])
  })

  it('what one profile downloaded is never listed or attached from another', async () => {
    const folder = downloadsFolder(dataDir, 'a1~ana')
    mkdirSync(partialFolder(folder), { recursive: true })
    writeFileSync(join(partialFolder(folder), 'guid-1'), 'extrato da Ana')
    land(folder, join(partialFolder(folder), 'guid-1'), 'extrato-ana.pdf', 'https://banco.example/extrato.pdf')

    expect(text((await browser.call(lia(), 'navegador_baixados', {}, inDm('ana'))).result)).toContain('extrato-ana.pdf')
    for (const other of [inDm('bia'), inChannel('ana'), inChannel('bia')]) {
      const listed = await browser.call(lia(), 'navegador_baixados', {}, other)
      expect(text(listed.result)).toBe('Nada baixado ainda.')
      const attached = await browser.call(lia(), 'navegador_anexar', { arquivo: 'extrato-ana.pdf' }, other)
      expect(attached.result.isError).toBe(true)
      expect(attached.artifact).toBeUndefined()
    }
    const mine = await browser.call(lia(), 'navegador_anexar', { arquivo: 'extrato-ana.pdf' }, inDm('ana'))
    expect(mine.artifact).toMatchObject({ agentId: 'a1', conversationId: 'dm-ana', name: 'extrato-ana.pdf' })
    expect(db.artifacts()).toHaveLength(1)
  })

  describe('who sees a profile', () => {
    const person = (id: string): Person => db.people().find((p) => p.id === id)!
    const got = (people: People, who: string, type: 'browser' | 'browser_frame'): CoreEvent[] => events.filter((e) => e.type === type).flatMap((e) => people.eventFor(e, person(who)) ?? [])

    it('a person’s own goes to them alone: for an admin and the owner it isn’t there at all', async () => {
      const people = new People(db)
      await browser.call(lia(), 'navegador_abrir', { url: 'https://banco.example/ana' }, inDm('ana'))
      expect(browser.frame('a1~ana', Buffer.from('tela').toString('base64'))).toBe(true)
      await tick(150)
      const frames = events.filter((e) => e.type === 'browser_frame')
      expect(frames).toMatchObject([{ agentId: 'a1', lane: 'a1~ana', person: 'ana', conversationId: 'dm-ana' }])
      expect(got(people, 'ana', 'browser').length).toBeGreaterThan(0)
      expect(got(people, 'ana', 'browser_frame')).toEqual(frames)
      for (const other of ['bia', owner]) {
        expect(got(people, other, 'browser'), other).toEqual([])
        expect(got(people, other, 'browser_frame'), other).toEqual([])
      }
      // The same when the page first loads: the snapshot carries only what is theirs.
      const base = { settings: { workspaceName: 'Edu' }, agents: [], messages: [], connectors: [], artifacts: [], routines: [], approvals: [], memories: [], computers: [], browsers: browser.list() } as unknown as Parameters<People['snapshotFor']>[1]
      const snap = (who: string): Snapshot['browsers'] => people.snapshotFor(person(who), base).browsers
      expect(snap('ana').map((v) => v.lane)).toEqual(['a1~ana'])
      expect(snap('bia')).toEqual([])
      expect(snap(owner)).toEqual([])
    })

    it('the team’s goes on as before: whoever sees the conversation it works for', async () => {
      const people = new People(db)
      await browser.call(lia(), 'navegador_abrir', { url: 'https://site.example/time' }, inChannel('ana'))
      for (const who of ['ana', 'bia', owner]) {
        const views = got(people, who, 'browser') as { view: BrowserView }[]
        expect(views.at(-1)!.view, who).toMatchObject({ lane: 'a1', url: 'https://site.example/time' })
      }
    })

    it('taking one over is said in its person’s name, and handing it back names whose it was', async () => {
      await browser.call(lia(), 'navegador_abrir', { url: 'https://banco.example/entrar' }, inDm('ana'))
      browser.setShown('a1~ana', true)
      expect(browser.view('a1~ana')!.log.at(-1)!.label).toBe('Ana assumiu')
      const waits = await browser.call(lia(), 'navegador_clicar', { alvo: 'Entrar' }, inDm('ana'))
      expect(text(waits.result)).toContain('Ana está usando o seu navegador')
      // The team's profile is free meanwhile.
      await browser.call(lia(), 'navegador_abrir', { url: 'https://site.example' }, inChannel('bia'))
      expect((await browser.call(lia(), 'navegador_clicar', { alvo: 'Entrar' }, inChannel('bia'))).result.isError).toBeFalsy()
      browser.setShown('a1~ana', false)
      browser.setShown('a1', true)
      browser.setShown('a1', false)
      expect(back).toEqual([{ agentId: 'a1', person: 'ana' }, { agentId: 'a1' }])
    })
  })

  describe('where a profile is signed in', () => {
    const sites = (): string[] => db.browserSites().map((r) => `${r.agentId}/${r.personId || 'time'}/${r.site}`)
    const told = (): (string | undefined)[] => events.flatMap((e) => (e.type === 'browser_sessions' ? [e.for] : []))

    it('a password filled in from the Cofre signs that profile in, and no other', async () => {
      await vault.saveLogin({ id: 'ana', admin: false, team: true }, { site: 'https://www.conta.luz.com.br', username: 'ana@exemplo.com', password: PASSWORD, mine: true, agents: ['a1'] })
      await browser.call(lia(), 'navegador_abrir', { url: 'https://www.conta.luz.com.br/entrar' }, inDm('ana'))
      // The username alone signs nothing in.
      await browser.call(lia(), 'navegador_login', { usuario: '#1' }, inDm('ana'))
      expect(sites()).toEqual([])
      await browser.call(lia(), 'navegador_login', { senha: '#2' }, inDm('ana'))
      expect(sites()).toEqual(['a1/ana/conta.luz.com.br'])
      expect(told()).toEqual(['ana'])
      expect(JSON.stringify(db.browserSites())).not.toContain(PASSWORD)
    })

    it('handing a profile back signs it in where it was left, whoever’s it is', async () => {
      await browser.call(lia(), 'navegador_abrir', { url: 'https://mail.example/caixa' }, inDm('ana'))
      browser.setShown('a1~ana', true)
      browser.setShown('a1~ana', false)
      await browser.call(lia(), 'navegador_abrir', { url: 'https://painel.example/' }, inChannel('bia'))
      browser.setShown('a1', true)
      browser.setShown('a1', false)
      await tick()
      expect(sites().sort()).toEqual(['a1/ana/mail.example', 'a1/time/painel.example'])
      expect(told()).toEqual(['ana', undefined])
      // A profile with no page open has nowhere to be signed in.
      browser.setShown('a1~bia', true)
      browser.setShown('a1~bia', false)
      await tick()
      expect(sites()).toHaveLength(2)
    })

    it('says when the profile was last on a site it is signed in to', async () => {
      db.addBrowserSite('a1', 'ana', 'mail.example', 1000)
      db.addBrowserSite('a1', '', 'mail.example', 1000)
      await browser.call(lia(), 'navegador_abrir', { url: 'https://mail.example/caixa' }, inDm('ana'))
      const [mine] = db.browserSites().filter((r) => r.personId === 'ana')
      expect(mine).toMatchObject({ site: 'mail.example', since: 1000 })
      expect(mine!.used).toBeGreaterThan(1000)
      // The team's profile wasn't there.
      expect(db.browserSites().find((r) => !r.personId)).toMatchObject({ since: 1000, used: 1000 })
    })

    it('signing out of one site forgets it in that profile alone, and the page it had open there goes', async () => {
      for (const who of ['ana', 'bia']) {
        await browser.call(lia(), 'navegador_abrir', { url: 'https://mail.example/caixa' }, inDm(who))
        db.addBrowserSite('a1', who, 'mail.example')
        db.addBrowserSite('a1', who, 'banco.example')
      }
      events.length = 0
      fake.calls.length = 0
      await browser.forget('a1', 'mail.example', { profile: 'ana' })
      expect(fake.calls).toEqual([{ lane: 'a1~ana', op: 'forget', args: { site: 'mail.example' } }])
      expect(sites().sort()).toEqual(['a1/ana/banco.example', 'a1/bia/banco.example', 'a1/bia/mail.example'])
      expect(browser.view('a1~ana')).toMatchObject({ url: 'about:blank' })
      expect(browser.view('a1~ana')!.frame).toBeUndefined()
      expect(browser.view('a1~bia')).toMatchObject({ url: 'https://mail.example/caixa' })
      expect(told()).toEqual(['ana'])
    })

    it('clearing a profile takes its logins, its downloads and its list, and leaves the others', async () => {
      for (const lane of ['a1~ana', 'a1~bia', 'a1']) mkdirSync(downloadsFolder(dataDir, lane), { recursive: true })
      db.addBrowserSite('a1', 'ana', 'mail.example')
      db.addBrowserSite('a1', 'bia', 'mail.example')
      db.addBrowserSite('a1', '', 'painel.example')
      await browser.call(lia(), 'navegador_abrir', { url: 'https://mail.example/' }, inDm('ana'))
      events.length = 0
      fake.calls.length = 0
      await browser.action(lia(), 'clear', { profile: 'ana' })
      expect(fake.calls).toEqual([{ lane: 'a1~ana', op: 'clear' }])
      expect(existsSync(downloadsFolder(dataDir, 'a1~ana'))).toBe(false)
      expect(existsSync(downloadsFolder(dataDir, 'a1~bia'))).toBe(true)
      expect(existsSync(downloadsFolder(dataDir, 'a1'))).toBe(true)
      expect(sites().sort()).toEqual(['a1/bia/mail.example', 'a1/time/painel.example'])
      expect(browser.view('a1~ana')).toBeUndefined()
      // Its person's page hears it is empty now; no one else hears anything.
      expect(events).toMatchObject([{ type: 'browser', view: { lane: 'a1~ana', person: 'ana', url: '' } }, { type: 'browser_sessions', for: 'ana' }])
      // The team's, from the agent's page.
      await browser.action(lia(), 'clear')
      expect(fake.calls.at(-1)).toEqual({ lane: 'a1', op: 'clear' })
      expect(sites()).toEqual(['a1/bia/mail.example'])
    })
  })

  describe('cleaning up', () => {
    beforeEach(() => {
      db.saveAgent(lia({ id: 'a2', name: 'Theo', handle: 'theo' }))
      for (const lane of ['a1~ana', 'a2~ana', 'a1~bia', 'a1']) mkdirSync(downloadsFolder(dataDir, lane), { recursive: true })
      db.addBrowserSite('a1', 'ana', 'mail.example')
      db.addBrowserSite('a2', 'ana', 'banco.example')
      db.addBrowserSite('a1', 'bia', 'mail.example')
      db.addBrowserSite('a1', '', 'painel.example')
    })

    it('a person who leaves takes their own profile of every agent, at once', async () => {
      db.removePerson('ana')
      expect(db.browserSites().some((r) => r.personId === 'ana')).toBe(false)
      expect((await browser.forgetPerson('ana')).sort()).toEqual(['a1~ana', 'a2~ana'])
      expect(fake.calls.map((c) => `${c.op} ${c.lane}`).sort()).toEqual(['clear a1~ana', 'clear a2~ana'])
      expect(existsSync(downloadsFolder(dataDir, 'a1~ana'))).toBe(false)
      expect(existsSync(downloadsFolder(dataDir, 'a2~ana'))).toBe(false)
      // Everyone else's stays, and so does the team's.
      expect(existsSync(downloadsFolder(dataDir, 'a1~bia'))).toBe(true)
      expect(existsSync(downloadsFolder(dataDir, 'a1'))).toBe(true)
      expect(db.browserSites().map((r) => r.personId).sort()).toEqual(['', 'bia'])
    })

    it('a deleted agent loses every profile it had: the team’s and each person’s, those who left too', async () => {
      db.removePerson('ana')
      await browser.clearAgent('a1')
      expect(new Set(lanesOf(fake.calls, 'clear'))).toEqual(new Set(['a1', 'a1~team', 'a1~ana', 'a1~bia', `a1~${owner}`]))
      for (const lane of ['a1~ana', 'a1~bia', 'a1']) expect(existsSync(downloadsFolder(dataDir, lane)), lane).toBe(false)
      expect(existsSync(downloadsFolder(dataDir, 'a2~ana'))).toBe(true)
      expect(db.browserSites().some((r) => r.agentId === 'a1')).toBe(false)
    })

    it('turning the browser off closes every profile that may be running, and forgets nothing', async () => {
      await browser.close('a1')
      expect(new Set(lanesOf(fake.calls, 'close'))).toEqual(new Set(['a1', 'a1~team', 'a1~ana', 'a1~bia', `a1~${owner}`]))
      expect(lanesOf(fake.calls, 'clear')).toEqual([])
      expect(db.browserSites()).toHaveLength(4)
    })
  })
})

describe('alone, nothing changes', () => {
  it('one profile, under the agent’s id, with no one’s name on it', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'tucano-lanes-'))
    const db = new Db(join(dataDir, 'test.db'))
    db.saveAgent(lia())
    const fake = fakeHost()
    const events: CoreEvent[] = []
    const vault = new Vault({ db, secrets: new Secrets(db, plainCipher) })
    const browser = new Browser({ host: fake.host, db, dataDir, emit: (e) => events.push(e), me: () => 'Edu', logins: vault })
    await vault.saveLogin({ id: db.ownerId(), admin: true, team: false }, { site: 'https://conta.luz.com.br', username: 'edu@exemplo.com', password: PASSWORD, agents: ['a1'] })
    // Whatever profile is named, there is only one; and the Cofre's logins go by who the work is for, as always.
    const ctx = { conversationId: 'c1', messageId: 'm1', personId: db.ownerId() }
    await browser.call(lia(), 'navegador_abrir', { url: 'https://conta.luz.com.br/entrar' }, ctx)
    expect((await browser.call(lia(), 'navegador_login', { usuario: '#1', senha: '#2' }, ctx)).result.isError).toBeFalsy()
    await browser.action(lia(), 'show', { profile: db.ownerId() })
    expect(new Set(fake.calls.map((c) => c.lane))).toEqual(new Set(['a1']))
    expect(browser.view('a1')).toMatchObject({ agentId: 'a1', lane: 'a1' })
    expect(browser.view('a1')).not.toHaveProperty('person')
    expect(db.browserSites()).toMatchObject([{ agentId: 'a1', personId: '', site: 'conta.luz.com.br' }])
    expect(browser.lanes('a1')).toEqual(['a1'])
    await browser.clearAgent('a1')
    expect(lanesOf(fake.calls, 'clear')).toEqual(['a1'])
    expect(db.browserSites()).toEqual([])
    expect(await browser.forgetPerson(db.ownerId())).toEqual([])
  })

  it('the first invite leaves what was open, and where it was signed in, to the person who was alone', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'tucano-lanes-'))
    const db = new Db(join(dataDir, 'test.db'))
    db.saveAgent(lia())
    db.createConversation({ id: 'geral', kind: 'channel', name: 'geral', members: ['a1'] })
    const fake = fakeHost()
    const events: CoreEvent[] = []
    const browser = new Browser({ host: fake.host, db, dataDir, emit: (e) => events.push(e), me: () => 'Edu' })
    const owner = db.ownerId()
    await browser.call(lia(), 'navegador_abrir', { url: 'https://banco.example/extrato' }, { conversationId: 'geral', messageId: 'm1', personId: owner })
    browser.setShown('a1', true)
    browser.setShown('a1', false)
    await tick()
    expect(db.browserSites()).toMatchObject([{ agentId: 'a1', personId: '', site: 'banco.example' }])
    // What inherit() does on the first invite (the real one runs in test/personal-browser-core.test.ts).
    db.setMeta('heritageAt', '1')
    db.setMeta(BROWSER_OWNER, owner)
    db.giveBrowserSites(owner)
    browser.retag()
    db.addPerson({ id: 'ana', name: 'Ana', role: 'admin', about: '' })
    expect(db.browserSites()).toMatchObject([{ agentId: 'a1', personId: owner, site: 'banco.example' }])
    expect(browser.view('a1')).toMatchObject({ lane: 'a1', person: owner, url: 'https://banco.example/extrato' })
    // Whoever joins never gets that page: not on opening the app, not as it changes.
    const people = new People(db)
    const ana = db.people().find((p) => p.id === 'ana')!
    const base = { settings: { workspaceName: 'Edu' }, agents: [], messages: [], connectors: [], artifacts: [], routines: [], approvals: [], memories: [], computers: [], browsers: browser.list() } as unknown as Parameters<People['snapshotFor']>[1]
    expect(people.snapshotFor(ana, base).browsers).toEqual([])
    expect(people.snapshotFor(db.owner(), base).browsers.map((v) => v.lane)).toEqual(['a1'])
    events.length = 0
    await browser.call(lia(), 'navegador_abrir', { url: 'https://banco.example/cartoes' }, { conversationId: 'geral', messageId: 'm2', personId: owner, profile: owner })
    expect(events.filter((e) => e.type === 'browser').every((e) => people.eventFor(e, ana) === undefined)).toBe(true)
    // In a channel the agent starts on the team's profile, which is empty.
    fake.calls.length = 0
    await browser.call(lia(), 'navegador_ler', {}, { conversationId: 'geral', messageId: 'm3', personId: 'ana' })
    expect(new Set(fake.calls.map((c) => c.lane))).toEqual(new Set(['a1~team']))
    expect(fake.pages.get('a1~team')!.url).toBe('')
  })
})

describe('what the agent is told about its profile', () => {
  const settings = { workspaceName: 'Ana', context: '' }
  const conv = { id: 'c1', kind: 'channel' as const, name: 'geral', members: ['a1'], createdAt: 0 }
  const prompt = (browserProfile?: 'person' | 'team'): string => systemPrompt({ agent: lia(), settings, conversation: conv, peers: [], browser: true, ...(browserProfile ? { browserProfile } : {}) })

  it('in a person’s own conversation: the profile is theirs, and stays there', () => {
    const p = prompt('person')
    expect(p).toContain('Nesta conversa o seu navegador é o perfil de Ana')
    expect(p).toContain('os logins do Cofre que são de Ana funcionam')
    expect(p).toContain('Nos canais e nas outras conversas você usa o perfil do time, sem nada de Ana')
    expect(p).not.toContain('Só um admin pode assumir')
  })

  it('anywhere else: the team’s profile, never asking someone to sign in there, and the way to their own', () => {
    const p = prompt('team')
    expect(p).toContain('Aqui o seu navegador é o perfil do time: só os logins do time funcionam')
    expect(p).toContain('nunca peça pra entrar aqui')
    expect(p).toContain('seguir_na_dm')
    expect(p).toContain('Só um admin pode assumir o navegador do time')
    expect(p).not.toContain('perfil de Ana')
  })

  it('alone it is told nothing of profiles', () => {
    const p = prompt()
    expect(p).toContain('## Seu navegador')
    expect(p).not.toContain('perfil do time')
    expect(p).not.toContain('o perfil de Ana')
  })
})
