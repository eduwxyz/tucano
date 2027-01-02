import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { peopleFor } from '../src/core/access-policy'
import { Db } from '../src/core/db'
import { People } from '../src/core/people'
import { Accounts, accountNavigation, ownerEmail, Tickets } from '../src/server/account'

const origin = 'https://team.example.org'
const email = 'bia@example.org'
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const ST = 'the-state-this-server-made-for-one-browser'
const ticket = (changes = {}): string => {
  const iat = Math.floor(Date.now() / 1000)
  const data = Buffer.from(JSON.stringify({ v: 1, email, aud: origin, st: ST, iat, exp: iat + 120, jti: randomBytes(16).toString('base64url'), ...changes })).toString('base64url')
  return data + '.' + sign(null, Buffer.from(data), privateKey).toString('base64url')
}
beforeEach(() => {
  vi.stubEnv('TUCANO_ACCOUNT_KEY', publicKey.export({ format: 'jwk' }).x!)
  vi.stubEnv('TUCANO_ACCOUNT', 'on')
  vi.stubEnv('TUCANO_ACCOUNT_SITE', 'https://accounts.example.org')
})
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers() })

describe('account tickets', () => {
  it('accepts a signed ticket just once, including a new signature with the same jti', () => {
    const tickets = new Tickets()
    const jti = randomBytes(16).toString('base64url')
    const good = ticket({ jti })
    expect(tickets.take(good, origin, ST)).toBe(email)
    expect(tickets.take(good, origin, ST)).toBeUndefined()
    expect(tickets.take(ticket({ jti, name: 'Bia' }), origin, ST)).toBeUndefined()
  })

  it('refuses a wrong audience, expired or future time, bad signature and malformed input', () => {
    const now = Math.floor(Date.now() / 1000)
    const tickets = new Tickets()
    const [data] = ticket().split('.')
    for (const bad of [ticket({ aud: 'https://other.example.org' }), ticket({ iat: now - 120, exp: now }), ticket({ iat: now + 61, exp: now + 181 }), ticket({ email: 'bia' }), ticket({ v: 2 }), ticket({ jti: '' }), data + '.' + randomBytes(64).toString('base64url'), '', 'bad.data', ticket() + '.extra']) {
      expect(tickets.take(bad, origin, ST, now)).toBeUndefined()
    }
  })

  it('is good only for the sign-in it was asked for', () => {
    const tickets = new Tickets()
    // Another browser's sign-in, one with no state in it (an older site), and no state here: refused, and not spent.
    const good = ticket()
    expect(tickets.take(good, origin, 'another-browsers-state')).toBeUndefined()
    expect(tickets.take(ticket({ st: undefined }), origin, ST)).toBeUndefined()
    expect(tickets.take(good, origin, '')).toBeUndefined()
    expect(tickets.take(good, origin, ST)).toBe(email)
  })
})

function request(cookie = ''): IncomingMessage {
  const req = new IncomingMessage(new Socket())
  req.method = 'GET'
  req.headers = { cookie, accept: 'text/html', 'user-agent': 'Firefox/130' }
  return req
}

it('redirects only HTML navigations, leaving clients, links and offline servers alone', () => {
  const req = request()
  const redirects = (path: string): boolean => accountNavigation(req, new URL(path, origin))
  expect(redirects('/')).toBe(true)
  expect(redirects('/index.html')).toBe(true)
  for (const path of ['/rpc', '/events', '/?token=', '/?invite=code', '/?code=x']) expect(redirects(path)).toBe(false)
  req.method = 'POST'
  expect(redirects('/')).toBe(false)
  req.method = 'GET'
  req.headers.accept = 'application/json'
  expect(redirects('/')).toBe(false)
  req.headers.accept = 'text/html'
  vi.stubEnv('TUCANO_ACCOUNT', 'off')
  expect(redirects('/')).toBe(false)
  vi.stubEnv('TUCANO_ACCOUNT', '')
  expect(redirects('/')).toBe(false) // a server someone runs on their own: off unless asked for
})

it('one address can hold only so many sign-ins waiting: someone else still gets in', () => {
  let ip = '203.0.113.9'
  const accounts = new Accounts(origin, () => 'Team', async () => undefined, () => ip)
  const open = (): number => {
    const res = new ServerResponse(request())
    const head = vi.spyOn(res, 'writeHead')
    accounts.start(request(), res, 'pt', { type: 'entrar' })
    return head.mock.calls[0]?.[0] as number
  }
  for (let i = 0; i < 20; i++) expect(open()).toBe(302)
  expect(open()).toBe(503)
  ip = '198.51.100.4'
  expect(open()).toBe(302)
})

function setup() {
  const db = new Db(':memory:')
  const people = new People(db)
  const accounts = new Accounts(origin, () => 'Team', async <T>(msg: Record<string, unknown>) => {
    switch (msg.type) {
      case 'person-by-email': return db.personByEmail(String(msg.email)) as T
      case 'device-key': return people.deviceKey(msg.person, msg.label) as T
      case 'join': return people.join(msg.code, msg.name, Date.now(), msg) as T
      case 'link-email': return people.linkEmail(msg.person, msg.email, false, msg.device as string | undefined) as T
      default: throw new Error(String(msg.type))
    }
  })
  function start(purpose: Parameters<Accounts['start']>[3] = { type: 'entrar' }) {
    const req = request()
    const res = new ServerResponse(req)
    accounts.start(req, res, 'pt', purpose)
    const url = new URL(String(res.getHeader('location')))
    const state = url.searchParams.get('estado')!
    expect(url.origin + url.pathname).toBe('https://accounts.example.org/entrar/')
    expect(url.searchParams.get('volta')).toBe(origin + '/conta/volta')
    expect(res.getHeader('set-cookie')).toBe(`tucano_estado=${state}; HttpOnly; SameSite=Lax; Path=/conta; Max-Age=900; Secure`)
    async function finish(address: string, person?: string, cookie = state, more: { st?: string } = {}, device?: string) {
      const req = request('tucano_estado=' + cookie)
      const res = new ServerResponse(req)
      const end = vi.spyOn(res, 'end')
      await accounts.finish(req, res, new URL('/conta/volta?estado=' + state + '&bilhete=' + ticket({ email: address, st: state, ...more }), origin), person, device)
      return { status: res.statusCode, cookies: String(res.getHeader('set-cookie')), cache: res.getHeader('cache-control'), body: String(end.mock.calls[0]?.[0]) }
    }
    return { url, finish, accounts }
  }
  return { db, people, start }
}

it('uses the configured owner email once, with explicit changes from the CLI file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tucano-email-'))
  const { db, people } = setup()
  vi.stubEnv('TUCANO_OWNER_EMAIL', 'Bia@Example.org')
  const initial = ownerEmail(dir)!
  expect(initial).toEqual({ email, replace: false })
  people.linkEmail(db.ownerId(), initial.email, initial.replace)
  people.linkEmail(db.ownerId(), 'other@example.org')
  expect(db.owner().email).toBe(email)
  ownerEmail(dir, 'New@Example.org')
  const cli = ownerEmail(dir)!
  people.linkEmail(db.ownerId(), cli.email, cli.replace)
  expect(db.owner().email).toBe('new@example.org')
})

it('requires the right state, signs a known email in once and offers another account for an unknown email', async () => {
  const { db, people, start } = setup()
  people.linkEmail(db.ownerId(), email)
  const flow = start()
  expect((await flow.finish(email, undefined, 'wrong')).status).toBe(403)
  const result = await flow.finish(email)
  expect(result.status).toBe(302)
  expect(people.authenticate(/tucano=(p_[\w-]+)/.exec(result.cookies)?.[1])?.id).toBe(db.ownerId())
  expect((await flow.finish(email)).status).toBe(403)
  const unknown = await start().finish('other@example.org')
  expect(unknown.body).toContain('Esse e-mail não está no time Team')
  expect(unknown.body).toContain('trocar=1')
  // The address it shows arrives as it was written: a proxy in front (Cloudflare's email protection) leaves the page alone.
  expect(unknown.body).toContain('other@example.org')
  expect(unknown.cache).toBe('no-store, no-transform')
})

it('binds the invite, keeps the form, and shares emails only with admins and the person', async () => {
  const { db, people, start } = setup()
  const owner = db.owner()
  expect(() => people.createInvite(owner, { role: 'member', email: 'bad' })).toThrow()
  const { code } = people.createInvite(owner, { role: 'member', email: email.toUpperCase() })
  expect(people.inviteInfo(code, {}).email).toBe(email)
  expect(people.join(code, 'Bia')).toHaveProperty('error')
  expect(people.join(code, 'Bia', Date.now(), { email: 'other@example.org' })).toHaveProperty('error')
  const purpose = { type: 'convite' as const, name: 'Bia', about: 'Design', email, code }
  const { url, finish } = start(purpose)
  expect(url.searchParams.get('email')).toBe(email)
  expect(url.searchParams.get('fixo')).toBe('1')
  expect((await finish('other@example.org')).status).toBe(403)
  expect((await start(purpose).finish(email)).status).toBe(302)
  const person = db.personByEmail(email)!
  expect(person).toMatchObject({ name: 'Bia', about: 'Design', email })
  expect(() => people.createInvite(owner, { role: 'member', email })).toThrow()
  expect(peopleFor(person, [person])[0]?.email).toBe(email)
  expect(peopleFor({ id: 'admin', role: 'admin' }, [person])[0]?.email).toBe(email)
  expect(peopleFor({ id: 'other', role: 'member' }, [person])[0]).not.toHaveProperty('email')
})

it('links only the same signed-in person, refuses a taken address and keeps old invites working', async () => {
  const { db, people, start } = setup()
  const { code } = people.createInvite(db.owner(), { role: 'member' })
  const joined = people.join(code, 'Bia')
  if ('error' in joined) throw new Error(joined.error)
  const person = joined.person.id
  const flow = () => start({ type: 'vincular', person })
  expect((await flow().finish(email)).status).toBe(403)
  expect((await flow().finish(email, db.ownerId())).status).toBe(403)
  people.linkEmail(db.ownerId(), 'taken@example.org')
  expect((await flow().finish('taken@example.org', person)).status).toBe(403)
  expect(db.person(person)?.email).toBeUndefined()
  expect((await flow().finish(email, person)).status).toBe(302)
  expect(db.person(person)?.email).toBe(email)
})

it('a late or foreign way back offers to start again, never sends the browser round by itself', async () => {
  const { db, people, start } = setup()
  people.linkEmail(db.ownerId(), email)
  const flow = start()
  const late = await flow.finish(email, undefined, 'another-browser')
  expect(late.status).toBe(403)
  expect(late.body).toContain('Tentar de novo')
  expect(late.body).toContain('href="/"')
})

it("the invite's form may go on to the account's sign-in (a form's redirect counts for form-action)", async () => {
  const { htmlPage } = await import('../src/server/pair-http')
  const csp = (formTo?: string): string => {
    const res = new ServerResponse(request())
    const head = vi.spyOn(res, 'writeHead')
    htmlPage(res, '<p>x</p>', 200, formTo)
    return String((head.mock.calls[0]?.[1] as Record<string, string>)['content-security-policy'])
  }
  expect(csp('https://accounts.example.org')).toContain("form-action 'self' https://accounts.example.org;")
  expect(csp()).toContain("form-action 'self';")
})

it('a team with no name yet: the sign-in shows the address, never the owner', async () => {
  const db = new Db(':memory:')
  const people = new People(db)
  const accounts = new Accounts(origin, () => '', async <T>(msg: Record<string, unknown>) => (msg.type === 'person-by-email' ? (db.personByEmail(String(msg.email)) as T) : undefined))
  const req = request()
  const res = new ServerResponse(req)
  accounts.start(req, res, 'pt', { type: 'entrar' })
  const url = new URL(String(res.getHeader('location')))
  expect(url.searchParams.has('nome')).toBe(false)
  const back = request('tucano_estado=' + url.searchParams.get('estado'))
  const out = new ServerResponse(back)
  const end = vi.spyOn(out, 'end')
  await accounts.finish(back, out, new URL('/conta/volta?estado=' + url.searchParams.get('estado') + '&bilhete=' + ticket({ email: 'nobody@example.org', st: url.searchParams.get('estado') }), origin))
  expect(String(end.mock.calls[0]?.[0])).toContain('não está no time team.example.org')
  expect(people).toBeTruthy()
})

it('"Pedir e-mail": whoever looks after someone writes the email they sign in with, never the owner\'s', () => {
  const { db, people } = setup()
  const owner = db.owner()
  people.linkEmail(owner.id, 'dono@example.org')
  const join = (role: 'admin' | 'member', name: string) => {
    const { code } = people.createInvite(owner, { role })
    const out = people.join(code, name) as { person: { id: string } }
    return db.person(out.person.id)!
  }
  const admin = join('admin', 'Rui')
  const bia = join('member', 'Bia')
  const caio = join('member', 'Caio')
  // An admin writes a member's; the person then signs in with it, as themself.
  expect(people.setPersonEmail(admin, bia.id, ' Bia@Example.org ').email).toBe(email)
  expect(db.personByEmail(email)?.id).toBe(bia.id)
  // Taken, not an email, the owner's, one's own, or a member asking: refused.
  expect(() => people.setPersonEmail(admin, caio.id, email)).toThrow()
  expect(() => people.setPersonEmail(admin, caio.id, 'caio')).toThrow()
  expect(() => people.setPersonEmail(admin, owner.id, 'x@example.org')).toThrow()
  expect(() => people.setPersonEmail(admin, admin.id, 'rui@example.org')).toThrow()
  expect(() => people.setPersonEmail(db.person(caio.id)!, bia.id, 'z@example.org')).toThrow()
  // Only the owner writes an admin's.
  expect(people.setPersonEmail(db.owner(), admin.id, 'rui@example.org').email).toBe('rui@example.org')
  expect(db.activity?.length ?? 0).toBeGreaterThanOrEqual(0)
})

// Someone in the team, with a device of theirs.
function team() {
  const made = setup()
  const { db, people } = made
  const join = (role: 'admin' | 'member', name: string) => {
    const { code } = people.createInvite(db.owner(), { role })
    const out = people.join(code, name) as { person: { id: string }; key: string }
    return { id: out.person.id, device: createHash('sha256').update(out.key).digest('base64url'), get: () => db.person(out.person.id)! }
  }
  return { ...made, admin: join('admin', 'Rui'), bia: join('member', 'Bia') }
}

it('a ticket from another sign-in, even a good one for this server, signs nobody in', async () => {
  const { db, people, start } = setup()
  people.linkEmail(db.ownerId(), email)
  // The owner's ticket, read off an address bar: in the attacker's own browser and sign-in it opens nothing.
  const theirs = start()
  expect((await theirs.finish(email, undefined, undefined, { st: 'the-owners-own-state-in-another-browser' })).status).toBe(403)
  expect((await start().finish(email)).status).toBe(302)
})

it('too many sign-ins waiting: a new one is turned away, and the ones half way still finish', async () => {
  const { db, people, start } = setup()
  people.linkEmail(db.ownerId(), email)
  const first = start()
  for (let i = 0; i < 4999; i++) start()
  const req = request()
  const res = new ServerResponse(req)
  const head = vi.spyOn(res, 'writeHead')
  first.accounts.start(req, res, 'pt', { type: 'entrar' })
  expect(head.mock.calls[0]?.[0]).toBe(503)
  expect(res.getHeader('set-cookie')).toBeUndefined()
  expect((await first.finish(email)).status).toBe(302)
})

it('confirming one’s email asks the sign-in page to show the account first', () => {
  const { start, bia } = team()
  expect(start({ type: 'vincular', person: bia.id }).url.searchParams.get('confirmar')).toBe('1')
  expect(start().url.searchParams.has('confirmar')).toBe(false)
})

it('an email someone confirmed is theirs: nobody else writes another over it', async () => {
  const { db, people, start, admin, bia } = team()
  expect((await start({ type: 'vincular', person: bia.id }).finish(email, bia.id, undefined, {}, bia.device)).status).toBe(302)
  expect(bia.get()).toMatchObject({ email })
  expect(bia.get().emailBy).toBeUndefined()
  expect(() => people.setPersonEmail(admin.get(), bia.id, 'rui.outro@example.org')).toThrow(/Bia confirmou/)
  expect(() => people.setPersonEmail(db.owner(), bia.id, 'dono.outro@example.org')).toThrow(/Bia confirmou/)
  expect(db.personByEmail('rui.outro@example.org')).toBeUndefined()
  expect(bia.get().email).toBe(email)
})

it('an email written for someone waits for their yes, from a device they already had', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const { db, people, start, admin, bia } = team()
  vi.setSystemTime(Date.now() + 60_000)
  const written = Date.now()
  people.setPersonEmail(admin.get(), bia.id, 'rui.outro@example.org')
  expect(bia.get()).toMatchObject({ email: 'rui.outro@example.org', emailBy: admin.id, emailAt: written })
  // Only admins and Bia see who wrote it; a typo can still be fixed while she hasn't confirmed.
  expect(peopleFor({ id: 'other', role: 'member' }, [bia.get()])[0]).not.toHaveProperty('emailBy')
  expect(people.setPersonEmail(admin.get(), bia.id, 'rui.outro2@example.org').email).toBe('rui.outro2@example.org')
  // Whoever holds that address comes in as her, on a device from after it was written…
  vi.setSystemTime(Date.now() + 60_000)
  people.cameInByEmail(bia.id)
  const intruder = people.deviceKey(bia.id, 'browser')!
  const newDevice = createHash('sha256').update(intruder.key).digest('base64url')
  expect(bia.get().emailBy).toBe(admin.id) // …and it still waits: she had a device before
  // …which can't say it is hers, by the notice or by confirming it with the account.
  expect(() => people.answerMyEmail(bia.get(), true, newDevice)).toThrow(/aparelho que você já usava/)
  expect((await start({ type: 'vincular', person: bia.id }).finish('rui.outro2@example.org', bia.id, undefined, {}, newDevice)).status).toBe(403)
  expect(bia.get().emailBy).toBe(admin.id)
  // Her own device says no: the email goes, and so does what came in since.
  expect(people.answerMyEmail(bia.get(), false, bia.device)).toEqual({ removed: [newDevice] })
  expect(bia.get().email).toBeUndefined()
  expect(people.authenticate(intruder.key)).toBeUndefined()
  expect(db.keyCreatedAt(bia.id, bia.device)).toBeTypeOf('number')
  vi.useRealTimers()
})

it('writing it again does not turn a device that came in through it into one she had before', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const { people, start, admin, bia } = team()
  vi.setSystemTime(Date.now() + 60_000)
  const written = Date.now()
  people.setPersonEmail(admin.get(), bia.id, 'rui.outro@example.org')
  vi.setSystemTime(Date.now() + 60_000)
  people.cameInByEmail(bia.id)
  const intruder = people.deviceKey(bia.id, 'browser')!
  const newDevice = createHash('sha256').update(intruder.key).digest('base64url')
  // The same address saved again, then another one: still written at the first time.
  vi.setSystemTime(Date.now() + 60_000)
  people.setPersonEmail(admin.get(), bia.id, 'rui.outro@example.org')
  people.setPersonEmail(admin.get(), bia.id, 'rui.outro2@example.org')
  expect(bia.get().emailAt).toBe(written)
  expect(() => people.answerMyEmail(bia.get(), true, newDevice)).toThrow(/aparelho que você já usava/)
  expect((await start({ type: 'vincular', person: bia.id }).finish('rui.outro2@example.org', bia.id, undefined, {}, newDevice)).status).toBe(403)
  // Her no still signs that device out.
  expect(people.answerMyEmail(bia.get(), false, bia.device)).toEqual({ removed: [newDevice] })
  expect(people.authenticate(intruder.key)).toBeUndefined()
  vi.useRealTimers()
})

it('her yes makes it hers; with no device from before, coming in with it does', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const { db, people, admin, bia } = team()
  vi.setSystemTime(Date.now() + 60_000)
  people.setPersonEmail(admin.get(), bia.id, email)
  people.answerMyEmail(bia.get(), true, bia.device)
  expect(bia.get()).toMatchObject({ email })
  expect(bia.get().emailBy).toBeUndefined()
  // Caio lost every device: what was written for him is his when he comes in with it.
  const { code } = people.createInvite(db.owner(), { role: 'member' })
  const caio = (people.join(code, 'Caio') as { person: { id: string }; key: string })
  db.removePersonKeysSince(caio.person.id, 0)
  people.setPersonEmail(admin.get(), caio.person.id, 'caio@example.org')
  people.cameInByEmail(caio.person.id)
  expect(db.person(caio.person.id)).toMatchObject({ email: 'caio@example.org' })
  expect(db.person(caio.person.id)?.emailBy).toBeUndefined()
  vi.useRealTimers()
})

it('says whether an email is in this Tucano, only to a ticket made to ask that', async () => {
  const { db, people } = setup()
  people.linkEmail(db.ownerId(), email)
  let up = true
  const accounts = new Accounts(origin, () => 'Team', async <T>(msg: Record<string, unknown>) => {
    expect(msg.type).toBe('membership')
    const person = db.personByEmail(String(msg.email))
    return (up ? (person ? { name: 'Time da Ana', role: person.role, people: db.people().length } : null) : undefined) as T
  })
  const ask = async (body: string, method = 'POST') => {
    const req = request()
    req.method = method
    req.push(body)
    req.push(null)
    const res = new ServerResponse(req)
    const end = vi.spyOn(res, 'end')
    await accounts.member(req, res)
    return { status: res.statusCode, out: JSON.parse(String(end.mock.calls[0]?.[0])) }
  }
  const asking = (changes = {}) => JSON.stringify({ bilhete: ticket({ st: 'participo', ...changes }) })
  expect(await ask(asking())).toEqual({ status: 200, out: { member: true, name: 'Time da Ana', role: 'owner', people: 1 } })
  expect(await ask(asking({ email: 'other@example.org' }))).toEqual({ status: 200, out: { member: false } })
  // A sign-in's ticket, another Tucano's, a used one, and what isn't a ticket.
  const used = asking()
  await ask(used)
  for (const bad of [asking({ st: ST }), asking({ st: undefined }), asking({ aud: 'https://other.example.org' }), used, '{}', 'null', 'x', '{"bilhete":1}']) expect((await ask(bad)).status).toBe(403)
  expect((await ask('x'.repeat(5000))).status).toBe(413)
  expect((await ask('', 'GET')).status).toBe(405)
  // The core not answering is not a no.
  up = false
  expect((await ask(asking())).status).toBe(503)
})
