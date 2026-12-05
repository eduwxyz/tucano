// The agents' browser profiles as the real core answers each person over its API (fake engines): which
// profile an action lands in, who may take one over or clear it, what each one reads of where the browsers
// are signed in, signing out, and what the first invite, a person leaving and an agent's deletion do.
// The main process is played here: it keeps a page per profile and answers the core as Electron's would.
// One core for the whole file: the describes run in order and build on each other.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { onSite } from '../src/shared/lane'
import type { Agent, BrowserSessions, BrowserView, Person } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

vi.setConfig({ testTimeout: process.platform === 'win32' ? 60_000 : 30_000 })
const POLL = { timeout: 10_000 } // what runs in the background (a profile cleared, a site listed) gets time on a loaded machine

let core: TestCore
let ana: Client // the owner
let bia: Client // a member
let carla: Client // an admin
let anaId: string
let biaId: string
let carlaId: string
let lia: Agent
let theo: Agent
const crashes: unknown[] = []
const onCrash = (e: unknown): void => void crashes.push(e)
type Snap = { you: string; agents: Agent[]; browsers: BrowserView[] }
const err = async (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: Error) => e.message)
const snap = (who: Client): Promise<Snap> => who.call<Snap>('snapshot')
const sessions = (who: Client): Promise<BrowserSessions> => who.call<BrowserSessions>('browserSessions')
const sitesOf = (list: { agentId: string; site: string }[] | undefined): string[] => (list ?? []).map((s) => `${s.agentId === lia.id ? 'lia' : s.agentId === theo.id ? 'theo' : s.agentId}/${s.site}`).sort()

// The main process, played: one page per profile, and what the core asked of each.
const pages = new Map<string, string>()
const asked: { lane: string; op: string; args?: Record<string, unknown> }[] = []
const ops = (op: string): string[] => asked.filter((a) => a.op === op).map((a) => a.lane)
const lane = (agent: Agent, suffix?: string): string => (suffix ? `${agent.id}~${suffix}` : agent.id)
let unanswered = 0
// Everything the core asked of the main process was answered, and what those answers set off too.
async function quiet(): Promise<void> {
  for (let calm = 0; calm < 2; calm = unanswered ? 0 : calm + 1) await new Promise((r) => setTimeout(r, 15))
}
// A clean record of what is asked from here on.
async function fresh(): Promise<void> {
  await quiet()
  asked.length = 0
}
function playMain(): void {
  core.onMain((m) => {
    if (m['type'] !== 'browser') return
    const [at, op, args] = [String(m['agentId']), String(m['op']), m['args'] as Record<string, unknown> | undefined]
    asked.push({ lane: at, op, ...(args ? { args } : {}) })
    unanswered++
    setImmediate(() => {
      if (op === 'clear' || op === 'close') pages.delete(at)
      if (op === 'forget' && onSite(pages.get(at) ?? '', String(args?.['site']))) pages.set(at, 'about:blank')
      // As Electron does: the window says it was shown or hidden before the call that did it answers.
      if (op === 'show' || op === 'hide') core.tell({ type: 'browser-shown', agentId: at, shown: op === 'show' })
      core.tell({ type: 'browser-result', id: m['id'], data: { url: pages.get(at) ?? '', title: '', ...(op === 'show' || op === 'hide' ? { shown: op === 'show' } : {}) } })
      unanswered--
    })
  })
}
// What the database holds, read from its file.
function stored(): { owner: string | undefined; sites: string[] } {
  const raw = new DatabaseSync(join(core.dataDir, 'tucano.db'), { readOnly: true })
  try {
    return {
      owner: (raw.prepare("SELECT value FROM meta WHERE key = 'browserOwner'").get() as { value: string } | undefined)?.value,
      sites: (raw.prepare('SELECT agent_id AS a, person_id AS p, site FROM browser_sites ORDER BY agent_id, person_id, site').all() as { a: string; p: string; site: string }[]).map((r) => `${r.a === lia.id ? 'lia' : r.a === theo.id ? 'theo' : r.a}/${r.p === anaId ? 'ana' : r.p === biaId ? 'bia' : r.p === carlaId ? 'carla' : r.p || 'time'}/${r.site}`).sort()
    }
  } finally {
    raw.close()
  }
}
async function join_(role: 'member' | 'admin', name: string): Promise<{ id: string; client: Client }> {
  const { code } = await ana.call<{ code: string }>('createInvite', { role })
  const r = await core.ask<{ data: { person?: Person } }>({ type: 'join', code, name }, 'join-result')
  return { id: r.data.person!.id, client: core.connect(r.data.person!.id) }
}
// Takes a profile over, leaves it on a page, and hands it back: how a person signs in somewhere.
async function signsIn(who: Client, agent: Agent, whose: 'mine' | 'team', at: string, url: string): Promise<void> {
  await quiet()
  const before = stored().sites.length
  await who.call('browserAction', { agentId: agent.id, action: 'show', whose })
  await quiet()
  expect(asked.at(-1)).toEqual({ lane: at, op: 'show', args: expect.anything() })
  pages.set(at, url)
  await who.call('browserAction', { agentId: agent.id, action: 'hide', whose })
  await expect.poll(() => stored().sites.length, POLL).toBe(before + 1)
  await quiet()
}

beforeAll(async () => {
  process.on('unhandledRejection', onCrash)
  process.on('uncaughtException', onCrash)
  core = await bootCore({ server: true })
  playMain()
  ana = core.connect()
  await ana.call('setMyName', { name: 'Ana' })
  const first = await snap(ana)
  anaId = first.you
  lia = first.agents.find((a) => a.handle === 'lia')!
  theo = first.agents.find((a) => a.handle === 'theo')!
  for (const a of [lia, theo]) await ana.call('saveAgent', { agent: { ...a, browser: true }, channelIds: [] })
}, 30_000)
afterAll(async () => {
  process.off('unhandledRejection', onCrash)
  process.off('uncaughtException', onCrash)
  try { rmSync(core.dataDir, { recursive: true, force: true }) } catch {} // Windows: still open
  expect(crashes).toEqual([])
})

describe('A. a workspace of one', () => {
  it('has one profile per agent, under the agent’s id, whatever is asked', async () => {
    await signsIn(ana, lia, 'team', lane(lia), 'https://www.banco.example/extrato')
    await ana.call('browserAction', { agentId: lia.id, action: 'show', whose: 'mine' })
    await quiet()
    await ana.call('browserAction', { agentId: lia.id, action: 'hide', whose: 'mine' })
    await quiet()
    expect(ops('show')).toHaveLength(2)
    expect(ops('hide')).toHaveLength(2)
    expect(new Set(asked.map((a) => a.lane))).toEqual(new Set([lia.id]))
    expect(stored()).toEqual({ owner: undefined, sites: ['lia/time/banco.example'] })
    // Everything is the one person's to read: no team beside it.
    const mine = await sessions(ana)
    expect(sitesOf(mine.mine)).toEqual(['lia/banco.example'])
    expect(mine.mine[0]!.since).toBeGreaterThan(0)
    expect(mine).not.toHaveProperty('team')
    expect(mine).not.toHaveProperty('teamCount')
    const view = (await snap(ana)).browsers.find((v) => v.agentId === lia.id)!
    expect(view).toMatchObject({ lane: lia.id, url: 'https://www.banco.example/extrato' })
    expect(view).not.toHaveProperty('person')
  })

  it('the first invite leaves each profile, and where it is signed in, to the person who was alone', async () => {
    await ana.call('createInvite', { role: 'member' })
    expect(stored()).toEqual({ owner: anaId, sites: ['lia/ana/banco.example'] })
    const mine = await sessions(ana)
    expect(sitesOf(mine.mine)).toEqual(['lia/banco.example'])
    expect(mine.team).toEqual([]) // the team's profile starts empty
    expect((await snap(ana)).browsers.find((v) => v.lane === lia.id)).toMatchObject({ person: anaId, url: 'https://www.banco.example/extrato' })
  })
})

describe('B. with people', () => {
  it('(setup) Bia joins as a member and Carla as an admin', async () => {
    ;({ id: biaId, client: bia } = await join_('member', 'Bia'))
    ;({ id: carlaId, client: carla } = await join_('admin', 'Carla'))
  })

  it('what the first person had open reaches no one who joins, an admin included', async () => {
    for (const who of [bia, carla]) expect((await snap(who)).browsers).toEqual([])
    await fresh()
    await ana.call('browserAction', { agentId: lia.id, action: 'show', whose: 'mine' })
    await quiet()
    expect(ops('show')).toEqual([lia.id]) // hers is still the folder it always was
    await ana.call('browserAction', { agentId: lia.id, action: 'hide', whose: 'mine' })
    await quiet()
    expect(ana.events.filter((e) => e.type === 'browser').length).toBeGreaterThan(1)
    for (const who of [bia, carla]) {
      expect(who.events.filter((e) => e.type === 'browser' || e.type === 'browser_frame')).toEqual([])
      expect((await snap(who)).browsers).toEqual([])
    }
  })

  it('each person takes over their own profile of an agent; the team’s is the admins’', async () => {
    await fresh()
    // A member: her own, yes; the team's (asked for or left out), no.
    for (const action of ['show', 'hide', 'clear']) {
      expect(await err(bia.call('browserAction', { agentId: lia.id, action })), action).toMatch(/admin/i)
      expect(await err(bia.call('browserAction', { agentId: lia.id, action, whose: 'team' })), action).toMatch(/admin/i)
    }
    expect(await err(bia.call('browserSignOut', { agentId: lia.id, team: true }))).toMatch(/admin/i)
    expect(await err(bia.call('browserSignOut', { team: true }))).toMatch(/admin/i)
    await quiet()
    expect(asked).toEqual([])
    await bia.call('browserAction', { agentId: lia.id, action: 'show', whose: 'mine' })
    await quiet()
    await bia.call('browserAction', { agentId: lia.id, action: 'hide', whose: 'mine' })
    await quiet()
    expect(ops('show')).toEqual([lane(lia, biaId)])
    expect(ops('hide')).toEqual([lane(lia, biaId)])
    // An admin: the team's by default, and her own when she says so. Never someone else's: there is no way to name it.
    await fresh()
    await carla.call('browserAction', { agentId: lia.id, action: 'show' })
    await quiet()
    await carla.call('browserAction', { agentId: lia.id, action: 'hide', whose: 'team' })
    await quiet()
    await carla.call('browserAction', { agentId: lia.id, action: 'show', whose: 'mine' })
    await quiet()
    await carla.call('browserAction', { agentId: lia.id, action: 'hide', whose: 'mine' })
    await quiet()
    expect(ops('show')).toEqual([lane(lia, 'team'), lane(lia, carlaId)])
    // The owner's own is the profile from before; the team's is the new one for her too.
    await fresh()
    await ana.call('browserAction', { agentId: lia.id, action: 'show', whose: 'team' })
    await quiet()
    await ana.call('browserAction', { agentId: lia.id, action: 'hide', whose: 'team' })
    await quiet()
    expect(ops('show')).toEqual([lane(lia, 'team')])
    expect(ops('hide')).toEqual([lane(lia, 'team')])
    // The page can't say anything but mine or the team's.
    expect(await err(bia.call('browserAction', { agentId: lia.id, action: 'show', whose: anaId }))).toMatch(/Pedido inválido/)
  })

  it('a profile taken over shows to its person alone; the team’s, to everyone', async () => {
    const got = (who: Client, at: string): number => who.events.filter((e) => e.type === 'browser' && e.view.lane === at).length
    expect(got(bia, lane(lia, biaId))).toBeGreaterThan(0)
    expect(got(carla, lane(lia, carlaId))).toBeGreaterThan(0)
    for (const [who, others] of [[bia, [lane(lia, carlaId), lia.id]], [carla, [lane(lia, biaId), lia.id]], [ana, [lane(lia, biaId), lane(lia, carlaId)]]] as const) for (const at of others) expect(got(who, at), at).toBe(0)
    for (const who of [ana, bia, carla]) expect(got(who, lane(lia, 'team'))).toBeGreaterThan(0)
    expect((await snap(bia)).browsers.map((v) => v.lane).sort()).toEqual([lane(lia, biaId), lane(lia, 'team')].sort())
    expect((await snap(bia)).browsers.find((v) => v.lane === lane(lia, biaId))).toMatchObject({ person: biaId })
  })

  it('each one reads where their own profiles are signed in; the team’s, an admin, and anyone else how many', async () => {
    const told = (who: Client): number => who.events.filter((e) => e.type === 'browser_sessions').length
    const before = { bia: told(bia), carla: told(carla), ana: told(ana) }
    await signsIn(bia, lia, 'mine', lane(lia, biaId), 'https://mail.example/caixa')
    await signsIn(bia, theo, 'mine', lane(theo, biaId), 'https://loja.example/pedidos')
    // Only she hears her list changed.
    expect(told(bia)).toBe(before.bia + 2)
    expect(told(carla)).toBe(before.carla)
    expect(told(ana)).toBe(before.ana)
    await signsIn(carla, lia, 'team', lane(lia, 'team'), 'https://painel.example/')
    await signsIn(carla, theo, 'team', lane(theo, 'team'), 'https://painel.example/')
    for (const who of [ana, bia, carla]) expect(told(who)).toBeGreaterThan(who === bia ? before.bia + 2 : 0)
    expect(stored().sites).toEqual(['lia/ana/banco.example', 'lia/bia/mail.example', 'lia/time/painel.example', 'theo/bia/loja.example', 'theo/time/painel.example'].sort())

    const hers = await sessions(bia)
    expect(sitesOf(hers.mine)).toEqual(['lia/mail.example', 'theo/loja.example'])
    expect(hers).not.toHaveProperty('team')
    expect(hers.teamCount).toEqual({ sites: 2, agents: 2 })
    expect(JSON.stringify(hers)).not.toMatch(/painel|banco/)
    const admins = await sessions(carla)
    expect(sitesOf(admins.mine)).toEqual([])
    expect(sitesOf(admins.team)).toEqual(['lia/painel.example', 'theo/painel.example'])
    expect(JSON.stringify(admins)).not.toMatch(/mail\.example|loja|banco/)
    const owners = await sessions(ana)
    expect(sitesOf(owners.mine)).toEqual(['lia/banco.example'])
    expect(sitesOf(owners.team)).toEqual(['lia/painel.example', 'theo/painel.example'])
    expect(JSON.stringify(owners)).not.toMatch(/mail\.example|loja/)
  })

  it('an agent a person no longer sees is out of what they read and of what they may take over', async () => {
    await ana.call('setPersonAccess', { id: biaId, access: { mode: 'picked', sectors: [], agents: [theo.id], channels: [] } })
    await new Promise((r) => setTimeout(r, 400)) // her pages reconnect with the new view
    bia = core.connect(biaId)
    const hers = await sessions(bia)
    expect(sitesOf(hers.mine)).toEqual(['theo/loja.example'])
    expect(hers.teamCount).toEqual({ sites: 1, agents: 1 })
    expect(await err(bia.call('browserAction', { agentId: lia.id, action: 'show', whose: 'mine' }))).not.toBe('ok')
    expect(await err(bia.call('browserSignOut', { agentId: lia.id, site: 'mail.example' }))).not.toBe('ok')
    expect(stored().sites).toContain('lia/bia/mail.example')
    await ana.call('setPersonAccess', { id: biaId, access: { mode: 'all', sectors: [], agents: [], channels: [] } })
    await new Promise((r) => setTimeout(r, 400))
    bia = core.connect(biaId)
    expect(sitesOf((await sessions(bia)).mine)).toEqual(['lia/mail.example', 'theo/loja.example'])
  })

  it('signing out of a site forgets it in one’s own profile; no one signs out of someone else’s', async () => {
    await fresh()
    // Carla names the same agent and site: it is her own profile that is asked, where there is nothing of Bia's.
    await carla.call('browserSignOut', { agentId: lia.id, site: 'mail.example' })
    expect(asked).toEqual([{ lane: lane(lia, carlaId), op: 'forget', args: { site: 'mail.example' } }])
    expect(stored().sites).toContain('lia/bia/mail.example')
    expect(await err(bia.call('browserSignOut', { site: 'mail.example' }))).not.toBe('ok') // which agent's?
    expect(await err(bia.call('browserSignOut', { agentId: lia.id, site: 'não é um site' }))).not.toBe('ok')
    expect(await err(bia.call('browserSignOut', { agentId: 'zz-nope', site: 'mail.example' }))).not.toBe('ok')
    await fresh()
    pages.set(lane(lia, biaId), 'https://mail.example/caixa')
    await bia.call('browserSignOut', { agentId: lia.id, site: 'www.Mail.example' })
    expect(asked).toEqual([{ lane: lane(lia, biaId), op: 'forget', args: { site: 'mail.example' } }])
    expect(stored().sites).not.toContain('lia/bia/mail.example')
    expect(stored().sites).toContain('theo/bia/loja.example')
    expect(sitesOf((await sessions(bia)).mine)).toEqual(['theo/loja.example'])
  })

  it('an admin signs the team out: of one agent’s profile, or of them all', async () => {
    mkdirSync(join(core.dataDir, 'browser-downloads', lane(lia, 'team')), { recursive: true })
    await fresh()
    await carla.call('browserSignOut', { agentId: lia.id, team: true })
    expect(asked).toEqual([{ lane: lane(lia, 'team'), op: 'clear' }])
    expect(existsSync(join(core.dataDir, 'browser-downloads', lane(lia, 'team')))).toBe(false)
    expect(stored().sites).toEqual(['lia/ana/banco.example', 'theo/bia/loja.example', 'theo/time/painel.example'].sort())
    await carla.call('browserSignOut', { team: true })
    expect(ops('clear')).toEqual(expect.arrayContaining([lane(lia, 'team'), lane(theo, 'team')]))
    expect(asked.every((a) => a.lane.endsWith('~team'))).toBe(true)
    expect(stored().sites).toEqual(['lia/ana/banco.example', 'theo/bia/loja.example'])
    // The existing "clear" of the agent's page is the team's profile, and an admin's.
    await fresh()
    await ana.call('browserAction', { agentId: lia.id, action: 'clear' })
    await expect.poll(() => asked, POLL).toEqual([{ lane: lane(lia, 'team'), op: 'clear' }])
  })

  it('signing out of everything clears every profile of one’s own, and only those', async () => {
    await fresh()
    await ana.call('browserSignOut', {})
    expect(ops('clear').length).toBeGreaterThan(1)
    // The owner's own profile of each agent is the one from before the team: the bare id.
    expect(asked.every((a) => a.op === 'clear' && !a.lane.includes('~'))).toBe(true)
    expect(ops('clear')).toEqual(expect.arrayContaining([lia.id, theo.id]))
    expect(stored().sites).toEqual(['theo/bia/loja.example'])
  })

  it('a person who is removed loses their profile of every agent at once: logins, downloads and list', async () => {
    const folder = join(core.dataDir, 'browser-downloads', lane(theo, biaId))
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'pedido.pdf'), 'pedido da Bia')
    await fresh()
    await ana.call('removePerson', { id: biaId })
    expect(stored().sites).toEqual([])
    await expect.poll(() => ops('clear'), POLL).toEqual(expect.arrayContaining([lane(lia, biaId), lane(theo, biaId)]))
    await expect.poll(() => existsSync(folder), POLL).toBe(false)
    expect(asked.every((a) => a.op === 'clear' && a.lane.endsWith(`~${biaId}`))).toBe(true)
  })

  it('archiving an agent closes every profile it may have running; deleting it clears them all', async () => {
    await signsIn(carla, lia, 'mine', lane(lia, carlaId), 'https://mail.example/')
    await signsIn(carla, lia, 'team', lane(lia, 'team'), 'https://painel.example/')
    const all = [lia.id, lane(lia, 'team'), lane(lia, carlaId), lane(lia, biaId)] // the bare one, the team's, each person's, who left too
    await fresh()
    await ana.call('archiveAgent', { id: lia.id, archived: true })
    await expect.poll(() => ops('close'), POLL).toEqual(expect.arrayContaining(all))
    expect(ops('clear')).toEqual([])
    expect(stored().sites).toEqual(['lia/carla/mail.example', 'lia/time/painel.example'])
    await fresh()
    await ana.call('deleteAgent', { id: lia.id })
    await expect.poll(() => ops('clear'), POLL).toEqual(expect.arrayContaining(all))
    expect(stored().sites).toEqual([])
    expect(asked.every((a) => a.lane === lia.id || a.lane.startsWith(`${lia.id}~`))).toBe(true)
    for (const who of [ana, carla]) expect(sitesOf((await sessions(who)).mine)).toEqual([])
  })
})
