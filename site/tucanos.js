// "Your Tucanos" (tucano.sh/entrar/ opened by itself): one email, every Tucano we host that it is in.
//
//   GET /api/conta/tucanos  (signed in)  → { account, tucanos: [{ origin, name, role, people, up }], computers: [{ name, platform }] }
//
// tucano.sh keeps no team's list. It keeps where an email has signed in or bought (account_places), and asks each of
// those Tucanos, every time the list opens, whether the email is still in: POST <origin>/conta/participo with a ticket
// signed as the sign-in's are (makeTicket), good for two minutes, that Tucano and this question only. So whoever leaves
// a team stops seeing it at once, with nothing to keep in step. Only addresses we host are asked: the worker never
// fetches an address someone typed.
import { allowed, audOf, clip, db, json, makeTicket, pub, q, remove, rows, signedIn, update } from './conta.js'

// <name>.pro.tucano.sh. Not <port>-<name>.pro.tucano.sh: that is a page an agent serves, not a Tucano.
export const hosted = (origin) => /^https:\/\/(?!\d+-)[a-z0-9-]+\.pro\.tucano\.sh$/.test(origin || '')
// The state in the ticket's place: no sign-in ever has it (theirs are random and longer), so neither ticket passes for the other.
export const ASKS = 'participo'
const MAX = 20
const WAIT_MS = 4000
const slug = (origin) => new URL(origin).hostname.split('.')[0]
const ROLES = ['owner', 'admin', 'member']

// Where an email signs in (a ticket it asked for) or what it bought. Never in the way of either.
export async function addPlace(env, email, address) {
  const origin = audOf(address)
  if (!email || !hosted(origin)) return
  await db(env, 'account_places?on_conflict=email,origin', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ email: String(email).trim().toLowerCase(), origin }) })
    .catch((e) => console.error('conta lugar:', e instanceof Error ? e.message : e))
}

// What a Tucano says: { name, role, people }, false (not in it) or null (no answer: off, updating, or one from before this).
async function ask(env, email, origin) {
  try {
    const r = await fetch(origin + '/conta/participo', {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(WAIT_MS),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bilhete: await makeTicket(env, { email, aud: origin, st: ASKS }) }),
    })
    if (r.status !== 200) return null
    const out = await r.json()
    if (out?.member === false) return false
    if (out?.member !== true || !ROLES.includes(out.role)) return null
    const people = Number(out.people)
    return { name: clip(out.name, 60) || slug(origin), role: out.role, people: Number.isInteger(people) && people > 0 && people <= 10_000 ? people : 1 }
  } catch {
    return null
  }
}

export async function myTucanos(request, env) {
  if (request.method !== 'GET') return json(405, { error: 'GET' })
  const me = await signedIn(request, env)
  if (!me) return json(401, { error: 'sign in' })
  if (!(await allowed(env.LOJA_LIMIT, request, ':tucanos'))) return json(429, { error: 'wait' })
  const mine = `account_places?email=eq.${q(me.email)}`
  const [places, linked] = await Promise.all([
    rows(env, `${mine}&select=origin,name,role,people,created_at&order=created_at.asc&limit=${MAX}`),
    rows(env, `account_tucanos?account=eq.${me.id}&select=name,platform,last_seen_at&order=last_seen_at.desc`),
  ])
  const asked = await Promise.all((places || []).map(async (p) => {
    const at = `${mine}&origin=eq.${q(p.origin)}`
    const said = await ask(env, me.email, p.origin)
    if (said === false) return void (await remove(env, at).catch(() => {}))
    if (said) {
      await update(env, at, { ...said, answered_at: new Date().toISOString() }).catch(() => {})
      return { origin: p.origin, ...said, up: true }
    }
    // No answer: what it last said, if it ever did, and that it isn't answering now.
    return { origin: p.origin, name: p.name || slug(p.origin), role: p.role || null, people: p.people || null, up: false }
  }))
  return json(200, { account: pub(me), tucanos: asked.filter(Boolean), computers: (linked || []).filter((t) => t.platform !== 'server').map((t) => ({ name: t.name, platform: t.platform })) })
}
