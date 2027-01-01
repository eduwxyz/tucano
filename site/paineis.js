// The panels the app shows with no update (docs/panels.md): the list every app reads, the answers, and what the page
// where they are written (tucano.sh/paineis/, src/panels-page) calls. The format and its checks are the app's own
// (src/shared/panels.ts), so nothing gets on the air that an app would refuse.
//   GET  /api/paineis                      → { panels }: the live ones, the same for everyone: who each is for is decided in the app
//   POST /api/paineis/resposta             { panel, step, value: [..], install, version, os, lang }, or { panel, step, email, lang }
//   signed in, and only the emails in LOJA_ADMINS (404 for anyone else):
//   GET  /api/paineis/todos                → { panels }: with their state and how many answered
//   GET  /api/paineis/respostas?id=        → { results, emails }
//   POST /api/paineis/salvar               { panel }   a new one starts as a draft; one on the air changes at once
//   POST /api/paineis/estado               { id, state: live | ended }
//   POST /api/paineis/apagar               { id }      a draft only
// Tables: supabase/migrations/0008_paineis.sql.
import { MAX_PANELS, PANEL_ID, readPanel } from '../src/shared/panels.ts'
import { allowed, body, clip, db, json, q, rows, signedIn, update } from './conta.js'

const LIST = 'https://tucano.sh/api/paineis'
const LIST_SECONDS = 60
const DOC_BODY = 2_000_000 // a panel with a few pictures in it
const ANSWER_BODY = 16 * 1024
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/
const VERSION = /^\d+\.\d+\.\d+$/
const one = (v, of) => (of.includes(v) ? v : null)

async function list(request, env, ctx) {
  if (request.method !== 'GET') return json(405, { error: 'GET' })
  const cache = typeof caches !== 'undefined' ? caches.default : null
  const hit = cache && (await cache.match(new Request(LIST)))
  if (hit) return hit
  const live = await rows(env, `panels?state=eq.live&select=doc&order=live_at.desc&limit=${MAX_PANELS}`)
  const r = json(200, { panels: (live || []).map((p) => p.doc) }, { 'cache-control': `public, max-age=${LIST_SECONDS}` })
  if (cache) ctx?.waitUntil?.(cache.put(new Request(LIST), r.clone()))
  return r
}
const forget = async () => {
  if (typeof caches !== 'undefined') await caches.default.delete(new Request(LIST))
}

// What an answer to this step may be. The rest is refused, never saved.
function valueOf(step, given) {
  const v = (Array.isArray(given) ? given : []).slice(0, 6).map((x) => clip(x, 2000)).filter(Boolean)
  if (!v.length) return null
  const { ask, buttons = [] } = step
  if (v.length === 1 && buttons.some((b) => v[0] === `go:${b.do === 'open' ? 'link' : b.to}` && (b.do === 'open' || b.do === 'screen'))) return v
  if (ask?.kind === 'choice' || ask?.kind === 'many') return v.every((x) => ask.options.some((o) => o.id === x)) && (ask.kind === 'many' || v.length === 1) ? [...new Set(v)] : null
  if (ask?.kind === 'rating') return v.length === 1 && /^[1-5]$/.test(v[0]) ? v : null
  if (ask?.kind === 'text') return v.length === 1 ? v : null
  return null
}

async function answer(request, env) {
  if (request.method !== 'POST') return json(405, { error: 'POST' })
  if (!(await allowed(env.SURVEY_LIMIT, request))) return json(429, { error: 'too many' })
  const got = await body(request, ANSWER_BODY)
  if (got.status) return json(got.status, { error: 'body' })
  const a = got.value
  if (typeof a?.panel !== 'string' || !PANEL_ID.test(a.panel)) return json(400, { error: 'panel' })
  const found = (await rows(env, `panels?id=eq.${a.panel}&select=doc,state`))?.[0]
  if (!found || found.state === 'draft') return json(404, { error: 'panel' })
  const step = found.doc.steps?.find((s) => s.id === a.step)
  if (!step) return json(400, { error: 'step' })
  const lang = a.lang === 'en' ? 'en' : 'pt'
  const upsert = (table, keys, row) => db(env, `${table}?on_conflict=${keys}`, { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(row) })
  if (step.ask?.kind === 'email' && a.email !== undefined) {
    const email = clip(a.email, 254).toLowerCase()
    if (!EMAIL.test(email)) return json(400, { error: 'email' })
    await upsert('panel_emails', 'panel_id,email', { panel_id: a.panel, email, lang })
    return json(200, { ok: true })
  }
  const value = valueOf(step, a.value)
  const install = typeof a.install === 'string' && UUID.test(a.install.toLowerCase()) ? a.install.toLowerCase() : null
  if (!value || !install) return json(400, { error: 'value' })
  await upsert('panel_answers', 'panel_id,install_id,step', { panel_id: a.panel, install_id: install, step: step.id, value, app_version: VERSION.test(a.version || '') ? a.version : null, os: one(a.os, ['mac', 'windows', 'linux']), lang })
  return json(200, { ok: true })
}

// ---------- the page's ----------

async function all(_request, env) {
  const [panels, people] = await Promise.all([rows(env, 'panels?select=id,doc,state,live_at,updated_at&order=updated_at.desc'), rows(env, 'panel_people?select=panel_id,people,emails')])
  const of = new Map((people || []).map((p) => [p.panel_id, p]))
  return json(200, { panels: (panels || []).map((p) => ({ id: p.id, panel: p.doc, state: p.state, liveAt: p.live_at ?? null, people: of.get(p.id)?.people ?? 0, emails: of.get(p.id)?.emails ?? 0 })) })
}

async function results(request, env) {
  const id = new URL(request.url).searchParams.get('id') || ''
  if (!PANEL_ID.test(id)) return json(400, { error: 'id' })
  const [said, emails] = await Promise.all([rows(env, `panel_results?panel_id=eq.${id}&select=step,value,answers&order=answers.desc,last_at.desc&limit=1000`), rows(env, `panel_emails?panel_id=eq.${id}&select=email,lang,created_on&order=created_on.desc&limit=1000`)])
  return json(200, { results: said || [], emails: emails || [] })
}

async function save(request, env) {
  const got = await body(request, DOC_BODY)
  if (got.status) return json(got.status, { error: 'body' })
  const { panel, errors } = readPanel(got.value?.panel)
  if (!panel) return json(400, { error: 'panel', fields: errors })
  const before = (await rows(env, `panels?id=eq.${panel.id}&select=id,state`))?.[0]
  if (before && got.value.fresh === true) return json(409, { error: 'id' })
  const now = new Date().toISOString()
  if (before) await update(env, `panels?id=eq.${panel.id}`, { doc: panel, updated_at: now })
  else await db(env, 'panels', { method: 'POST', body: JSON.stringify({ id: panel.id, doc: panel, state: 'draft', updated_at: now }) })
  if (before?.state === 'live') await forget()
  return json(200, { ok: true, state: before?.state ?? 'draft' })
}

async function setState(request, env) {
  const b = (await body(request, 1024)).value
  const state = one(b?.state, ['live', 'ended'])
  if (!PANEL_ID.test(b?.id || '') || !state) return json(400, { error: 'id, state' })
  if (state === 'live') {
    const others = await rows(env, `panels?state=eq.live&id=neq.${b.id}&select=id`)
    if ((others || []).length >= MAX_PANELS) return json(409, { error: 'full' })
  }
  const now = new Date().toISOString()
  const done = await update(env, `panels?id=eq.${b.id}`, { state, updated_at: now, ...(state === 'live' ? { live_at: now } : {}) })
  if (!done?.length) return json(404, { error: 'id' })
  await forget()
  return json(200, { ok: true })
}

async function erase(request, env) {
  const b = (await body(request, 1024)).value
  if (!PANEL_ID.test(b?.id || '')) return json(400, { error: 'id' })
  await db(env, `panels?id=eq.${q(b.id)}&state=eq.draft`, { method: 'DELETE' })
  return json(200, { ok: true })
}

const OWNERS = { todos: ['GET', all], respostas: ['GET', results], salvar: ['POST', save], estado: ['POST', setState], apagar: ['POST', erase] }

export async function paineis(request, env, ctx) {
  const name = new URL(request.url).pathname.replace(/^\/api\/paineis\/?/, '')
  try {
    if (!name) return await list(request, env, ctx)
    if (name === 'resposta') return await answer(request, env)
    const route = Object.hasOwn(OWNERS, name) ? OWNERS[name] : null
    if (!route || !(await signedIn(request, env))?.admin) return json(404, { error: 'not found' })
    if (request.method !== route[0]) return json(405, { error: route[0] })
    return await route[1](request, env)
  } catch (e) {
    console.error('paineis:', e instanceof Error ? e.message : e)
    return name ? json(502, { error: 'save' }) : json(200, { panels: [] }) // the app shows nothing; no error to anyone
  }
}
