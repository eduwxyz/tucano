import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'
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
const ticket = (changes = {}): string => {
  const iat = Math.floor(Date.now() / 1000)
  const data = Buffer.from(JSON.stringify({ v: 1, email, aud: origin, iat, exp: iat + 120, jti: randomBytes(16).toString('base64url'), ...changes })).toString('base64url')
  return data + '.' + sign(null, Buffer.from(data), privateKey).toString('base64url')
}
beforeEach(() => {
  vi.stubEnv('TUCANO_ACCOUNT_KEY', publicKey.export({ format: 'jwk' }).x!)
  vi.stubEnv('TUCANO_ACCOUNT', 'on')
  vi.stubEnv('TUCANO_ACCOUNT_SITE', 'https://accounts.example.org')
})
afterEach(() => { vi.unstubAllEnvs() })

describe('account tickets', () => {
  it('accepts a signed ticket just once, including a new signature with the same jti', () => {
    const tickets = new Tickets()
    const jti = randomBytes(16).toString('base64url')
    const good = ticket({ jti })
    expect(tickets.take(good, origin)).toBe(email)
    expect(tickets.take(good, origin)).toBeUndefined()
    expect(tickets.take(ticket({ jti, name: 'Bia' }), origin)).toBeUndefined()
  })

  it('refuses a wrong audience, expired or future time, bad signature and malformed input', () => {
    const now = Math.floor(Date.now() / 1000)
    const tickets = new Tickets()
    const [data] = ticket().split('.')
    for (const bad of [ticket({ aud: 'https://other.example.org' }), ticket({ iat: now - 120, exp: now }), ticket({ iat: now + 61, exp: now + 181 }), ticket({ email: 'bia' }), ticket({ v: 2 }), ticket({ jti: '' }), data + '.' + randomBytes(64).toString('base64url'), '', 'bad.data', ticket() + '.extra']) {
      expect(tickets.take(bad, origin, now)).toBeUndefined()
    }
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

function setup() {
  const db = new Db(':memory:')
  const people = new People(db)
  const accounts = new Accounts(origin, () => 'Team', async <T>(msg: Record<string, unknown>) => {
    switch (msg.type) {
      case 'person-by-email': return db.personByEmail(String(msg.email)) as T
      case 'device-key': return people.deviceKey(msg.person, msg.label) as T
      case 'join': return people.join(msg.code, msg.name, Date.now(), msg) as T
      case 'link-email': return people.linkEmail(msg.person, msg.email) as T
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
    async function finish(address: string, person?: string, cookie = state) {
      const req = request('tucano_estado=' + cookie)
      const res = new ServerResponse(req)
      const end = vi.spyOn(res, 'end')
      await accounts.finish(req, res, new URL('/conta/volta?estado=' + state + '&bilhete=' + ticket({ email: address }), origin), person)
      return { status: res.statusCode, cookies: String(res.getHeader('set-cookie')), body: String(end.mock.calls[0]?.[0]) }
    }
    return { url, finish }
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
  await accounts.finish(back, out, new URL('/conta/volta?estado=' + url.searchParams.get('estado') + '&bilhete=' + ticket({ email: 'nobody@example.org' }), origin))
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
