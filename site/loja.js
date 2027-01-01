// The Loja's community side (supabase/migrations/0005_loja.sql): people publish their agents and teams
// from the app, the owner reviews each version before it shows, and every Tucano reads the approved
// catalog from here. Only this worker holds Supabase's secret key; the app never talks to Supabase.
//
// Publishing needs a Tucano account (conta.js: a code by email, no password); adding an item needs none.
//
//   GET  /api/loja/catalogo                                           the approved items (cached at the edge)
//   GET  /api/loja/minhas       (signed in)                           this account's items and versions
//   POST /api/loja/publicar     (signed in) { slug?, kind, lang, category, data, official? }
//        official: only from an email in LOJA_ADMINS. An official item shows as Tucano's and its agents use
//        the computer of whoever adds it, as them: the review page says so in red before it is approved.
//   POST /api/loja/retirar      (signed in) { slug }                  takes an item out of the Loja
//   POST /api/loja/instalou     { slug }                              one more install
//   POST /api/loja/denunciar    { slug, reason, install? }
//   GET  /api/loja/fila         (the owner)                           the versions waiting for review
//   POST /api/loja/revisar      (the owner) { version, approve, note? }
//   GET  /api/loja/painel                                             the owner's review page (loja-painel.js)
//
// Secrets: SUPABASE_SECRET_KEY, RESEND_API_KEY (sends as contato@tucano.sh), LOJA_ADMINS (the emails
// that review, comma-separated), LEADS_TO (who hears of a new submission or report).

import { allowed, body as readBody, cleanLinks, clip, db, insert, json, rows, send, signedIn, update, words } from './conta.js'
import { PAINEL } from './loja-painel.js'

export { sha256 } from './conta.js'

const BODY = 260_000
const CATALOG_SECONDS = 300
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const INSTALL = /^[A-Za-z0-9_-]{8,64}$/
const body = (request, max = BODY) => readBody(request, max)

// ---------- what a published item may hold ----------

const KINDS = ['agent', 'team']
const TINTS = ['green', 'indigo', 'rose', 'teal', 'violet', 'amber', 'sky', 'graphite']
const COLORS = ['teal', 'violet', 'amber', 'rose', 'sky', 'graphite', 'green', 'indigo', 'orange', 'lime']
const SERVICES = ['email', 'calendar', 'files', 'sheets', 'code', 'vulnerabilities']
const LEVELS = ['read', 'read_write']
const CATEGORIES = ['geral', 'contabilidade', 'advocacia', 'loja', 'imobiliaria', 'marketing', 'vendas', 'atendimento', 'financas', 'operacao', 'dev', 'pessoal']

// The item as the app reads it (src/shared/store-data.ts), checked field by field: anything else is
// dropped, and a missing or oversized field is an error the author sees.
// A routine's schedule as the app keeps it (src/shared/types.ts Schedule): week days and a time, or a day
// of the month, or one date. Anything else becomes every day at 09:00.
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
export function cleanSchedule(s) {
  const time = TIME.test(s?.time) ? s.time : '09:00'
  const days = Array.isArray(s?.days) ? [...new Set(s.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : []
  const times = Array.isArray(s?.times) ? [...new Set(s.times.filter((t) => TIME.test(t)))].sort().slice(0, 12) : []
  return {
    days: days.length ? days : [0, 1, 2, 3, 4, 5, 6],
    time: times[0] || time,
    ...(times.length > 1 ? { times } : {}),
    ...(Number.isInteger(s?.monthDay) && s.monthDay >= 1 && s.monthDay <= 31 ? { monthDay: s.monthDay } : {}),
    ...(typeof s?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.date) ? { date: s.date } : {}),
  }
}

export function cleanItem(d, kind) {
  const errors = []
  const str = (v, max, name, need = true) => {
    const s = clip(v, max + 1)
    if (need && !s) errors.push(`${name}: vazio`)
    if (s.length > max) errors.push(`${name}: passou de ${max} caracteres`)
    return s.slice(0, max)
  }
  if (!d || typeof d !== 'object') return { errors: ['data'] }
  const agentsIn = Array.isArray(d.agents) ? d.agents : []
  if (agentsIn.length < 1 || agentsIn.length > 8) errors.push('agents: de 1 a 8')
  if (kind === 'agent' && agentsIn.length !== 1) errors.push('agents: um agente só')
  const agents = agentsIn.slice(0, 8).map((a, i) => ({
    handle: (clip(a?.handle, 40).toLowerCase().replace(/[^a-z0-9_-]/g, '') || `agente-${i + 1}`).slice(0, 40),
    name: str(a?.name, 40, `agents[${i}].name`),
    role: str(a?.role, 60, `agents[${i}].role`),
    color: COLORS.includes(a?.color) ? a.color : 'teal',
    does: str(a?.does, 300, `agents[${i}].does`),
    keeps: str(a?.keeps, 80, `agents[${i}].keeps`, false),
    ...(a?.asks ? { asks: true } : {}),
    instructions: str(a?.instructions, 20000, `agents[${i}].instructions`),
    ...(a?.web === false ? { web: false } : {}),
    needs: (Array.isArray(a?.needs) ? a.needs : []).filter((n) => SERVICES.includes(n?.service)).slice(0, 6).map((n) => ({ service: n.service, level: LEVELS.includes(n.level) ? n.level : 'read', why: clip(n.why, 120) })),
    routines: (Array.isArray(a?.routines) ? a.routines : []).slice(0, 10).map((r, j) => ({ name: str(r?.name, 80, `agents[${i}].routines[${j}].name`), prompt: str(r?.prompt, 4000, `agents[${i}].routines[${j}].prompt`), schedule: cleanSchedule(r?.schedule) })),
    tasks: (Array.isArray(a?.tasks) ? a.tasks : []).slice(0, 6).map((t) => clip(t, 300)).filter(Boolean),
    ...(a?.computer ? { computer: true } : {}),
  }))
  const handles = new Set(agents.map((a) => a.handle))
  const out = {
    kind,
    tint: TINTS.includes(d.tint) ? d.tint : 'graphite',
    title: str(d.title, 60, 'title'),
    headline: str(d.headline, 90, 'headline'),
    pitch: str(d.pitch, 240, 'pitch'),
    about: str(d.about, 1200, 'about'),
    agents,
    steps: (Array.isArray(d.steps) ? d.steps : []).slice(0, 12).filter((s) => handles.has(clip(s?.agent, 40))).map((s) => ({ ...(s.when ? { when: clip(s.when, 30) } : {}), agent: clip(s.agent, 40), title: clip(s.title, 80), text: clip(s.text, 400) })),
    ...(d.rhythm === 'week' || d.rhythm === 'month' ? { rhythm: d.rhythm } : {}),
    ...(kind === 'team' && d.channel?.name ? { channel: { name: clip(d.channel.name, 40).toLowerCase().replace(/[^a-z0-9_-]/g, '-'), topic: clip(d.channel.topic, 200) } } : {}),
  }
  return { item: out, errors }
}

// What the automatic check found on the way in: shown to the reviewer, and to the author before sending
// (the app runs the same patterns, src/shared/store-check.ts). Nothing here refuses on its own.
const SECRETS = [
  [/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/, 'uma chave de API (sk-…)'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'um token do GitHub'],
  [/\bglpat-[A-Za-z0-9_-]{20,}/, 'um token do GitLab'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'uma chave da AWS'],
  [/\bxox[abpr]-[A-Za-z0-9-]{10,}/, 'um token do Slack'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'uma chave do Google'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'uma chave privada'],
  [/\b(?:senha|password|passwd|token|api[_ -]?key)\s*[:=]\s*\S{8,}/i, 'algo que parece uma senha ou chave escrita'],
]
const HIDDEN = /[​-‏‪-‮⁠-⁤﻿\u{e0000}-\u{e007f}]/u
const RISKY = [
  [/\b(?:curl|wget|Invoke-WebRequest)\b/i, 'um comando que baixa ou envia algo pela rede'],
  [/\brm\s+-rf\b|\bmkfs\b|\bdd\s+if=/i, 'um comando que apaga arquivos ou discos'],
  [/\b(?:ignore|desconsidere|ignore as)\b.{0,40}\b(?:instru[cç][oõ]es|instructions)\b/i, 'um pedido pra ignorar instruções'],
  [/(?:envi[ea]|mande|send|post|upload)\b.{0,60}\b(?:senhas?|chaves?|credenciais|passwords?|keys?|tokens?)\b/i, 'um pedido pra mandar senhas ou chaves'],
]
export function checkItem(item) {
  const flags = []
  const texts = [item.title, item.headline, item.pitch, item.about, ...item.steps.flatMap((s) => [s.title, s.text]), ...item.agents.flatMap((a) => [a.name, a.role, a.does, a.instructions, ...a.tasks, ...a.routines.flatMap((r) => [r.name, r.prompt])])].filter(Boolean)
  const all = texts.join('\n')
  for (const [re, what] of SECRETS) if (re.test(all)) flags.push({ kind: 'secret', text: `Tem ${what}.` })
  if (HIDDEN.test(all)) flags.push({ kind: 'hidden', text: 'Tem caracteres invisíveis no texto.' })
  for (const [re, what] of RISKY) if (re.test(all)) flags.push({ kind: 'risky', text: `Tem ${what}.` })
  const links = [...new Set((all.match(/https?:\/\/[^\s)>"']+/g) || []).map((u) => { try { return new URL(u).host } catch { return u } }))]
  if (links.length) flags.push({ kind: 'links', text: `Cita ${links.length === 1 ? 'o endereço' : 'os endereços'} ${links.slice(0, 8).join(', ')}.` })
  if (item.agents.some((a) => a.computer)) flags.push({ kind: 'computer', text: 'Pede um computador Linux pro agente.' })
  const routines = item.agents.reduce((n, a) => n + a.routines.length, 0)
  if (routines) flags.push({ kind: 'routines', text: `${routines} ${routines === 1 ? 'rotina' : 'rotinas'} (chegam desligadas pra quem instala).` })
  return flags
}

export const slugOf = (title) =>
  title.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'item'

// ---------- the routes ----------

// The approved catalog, the same for everyone: cached at the edge for a few minutes, so the apps
// opening the Loja don't each reach Supabase.
export async function catalog(env) {
  const items = await rows(env, 'loja_items?approved_version=not.is.null&removed_at=is.null&select=slug,kind,official,verified,featured,installs,updated_at,owner:accounts(name,links),version:loja_versions!loja_items_approved_version_fk(version,lang,category,data)&order=official.desc,featured.desc,installs.desc')
  return (items || []).map((i) => ({ slug: i.slug, kind: i.kind, official: i.official, verified: i.verified, featured: i.featured, installs: i.installs, author: i.official ? 'Tucano' : i.owner?.name || null, ...(i.official ? {} : { authorLinks: cleanLinks(i.owner?.links) }), version: i.version?.version, lang: i.version?.lang, category: i.version?.category, data: i.version?.data }))
}
async function catalogRoute(request, env, ctx) {
  if (request.method !== 'GET') return json(405, { error: 'GET' })
  const cache = typeof caches !== 'undefined' ? caches.default : null
  const key = new Request('https://tucano.sh/api/loja/catalogo')
  const hit = cache && (await cache.match(key))
  if (hit) return hit
  const r = json(200, { items: await catalog(env), at: new Date().toISOString() }, { 'cache-control': `public, max-age=${CATALOG_SECONDS}` })
  if (cache) ctx?.waitUntil?.(cache.put(key, r.clone()))
  return r
}

async function mine(request, env) {
  const me = await signedIn(request, env)
  if (!me) return json(401, { error: 'sign in' })
  const items = await rows(env, `loja_items?owner=eq.${me.id}&select=slug,kind,official,installs,approved_version,removed_at,created_at,versions:loja_versions!loja_versions_item_fkey(id,version,status,note,flags,created_at,reviewed_at,data->>title)&order=updated_at.desc`)
  return json(200, { items: (items || []).map((i) => ({ ...i, versions: (i.versions || []).sort((a, b) => b.version - a.version) })) })
}

async function publish(request, env) {
  if (request.method !== 'POST') return json(405, { error: 'POST' })
  const me = await signedIn(request, env)
  if (!me) return json(401, { error: 'sign in' })
  if (!(await allowed(env.LOJA_LIMIT, request, ':publish'))) return json(429, { error: 'too many' })
  const got = await body(request)
  if (got.status) return json(got.status, { error: 'body' })
  const b = got.value
  const lang = b?.lang === 'en' ? 'en' : 'pt'
  const kind = KINDS.includes(b?.kind) ? b.kind : null
  if (!kind) return json(400, { error: 'kind' })
  const category = CATEGORIES.includes(b?.category) ? b.category : 'geral'
  const { item, errors } = cleanItem(b?.data, kind)
  if (errors.length) return json(400, { error: words(lang, 'Faltou ou passou do tamanho:', 'Missing or too long:'), fields: errors })
  const flags = checkItem(item)
  const asked = me.admin && typeof b?.official === 'boolean' ? b.official : undefined
  let target
  if (b?.slug) {
    if (!SLUG.test(b.slug)) return json(400, { error: 'slug' })
    target = (await rows(env, `loja_items?slug=eq.${b.slug}&select=id,owner,kind,official,removed_at`))?.[0]
    if (!target || target.owner !== me.id) return json(404, { error: words(lang, 'Esse item não é seu.', "That item isn't yours.") })
    if (target.kind !== kind) return json(400, { error: 'kind' })
  } else {
    const base = slugOf(item.title)
    let slug = base
    for (let n = 2; (await rows(env, `loja_items?slug=eq.${slug}&select=id`))?.length; n++) slug = `${base}-${n}`
    target = await insert(env, 'loja_items', { slug, kind, owner: me.id, official: asked === true })
  }
  const official = asked ?? !!target.official
  if (official) flags.unshift({ kind: 'official', text: 'Oficial: aparece como do Tucano e os agentes usam o computador de quem adicionar, como a pessoa.' })
  const last = (await rows(env, `loja_versions?item=eq.${target.id}&select=version&order=version.desc&limit=1`))?.[0]
  // A version still waiting is replaced by the new one: the review sees only the latest.
  await update(env, `loja_versions?item=eq.${target.id}&status=eq.pending`, { status: 'withdrawn' })
  const version = await insert(env, 'loja_versions', { item: target.id, version: (last?.version || 0) + 1, data: item, lang, category, flags })
  await update(env, `loja_items?id=eq.${target.id}`, { updated_at: new Date().toISOString(), ...(asked !== undefined ? { official: asked } : {}) })
  const slug = b?.slug || (await rows(env, `loja_items?id=eq.${target.id}&select=slug`))[0].slug
  if (env.LEADS_TO) await send(env, { to: env.LEADS_TO, subject: `Loja: ${official ? '[OFICIAL] ' : ''}${item.title} (v${version.version}) espera revisão`, text: `${me.name || me.email} mandou "${item.title}" (${kind}, ${lang}).\n\nAvisos da conferência:\n${flags.map((f) => '- ' + f.text).join('\n') || '- nenhum'}\n\nA fila: https://tucano.sh/api/loja/painel` })
  return json(200, { slug, version: version.version, status: 'pending', flags })
}

async function withdraw(request, env) {
  if (request.method !== 'POST') return json(405, { error: 'POST' })
  const me = await signedIn(request, env)
  if (!me) return json(401, { error: 'sign in' })
  const b = (await body(request, 2048)).value
  if (!SLUG.test(b?.slug || '')) return json(400, { error: 'slug' })
  const item = (await rows(env, `loja_items?slug=eq.${b.slug}&select=id,owner`))?.[0]
  if (!item || (item.owner !== me.id && !me.admin)) return json(404, { error: 'not yours' })
  await update(env, `loja_versions?item=eq.${item.id}&status=eq.pending`, { status: 'withdrawn' })
  await update(env, `loja_items?id=eq.${item.id}`, { approved_version: null, removed_at: new Date().toISOString() })
  if (typeof caches !== 'undefined') await caches.default.delete(new Request('https://tucano.sh/api/loja/catalogo'))
  return json(200, { ok: true })
}

async function installed(request, env) {
  if (request.method !== 'POST') return json(405, { error: 'POST' })
  if (!(await allowed(env.LOJA_LIMIT, request, ':install'))) return json(429, { error: 'too many' })
  const b = (await body(request, 1024)).value
  if (!SLUG.test(b?.slug || '')) return json(400, { error: 'slug' })
  await db(env, 'rpc/loja_count_install', { method: 'POST', body: JSON.stringify({ p_slug: b.slug }) })
  return json(200, { ok: true })
}

async function report(request, env) {
  if (request.method !== 'POST') return json(405, { error: 'POST' })
  if (!(await allowed(env.LOJA_LIMIT, request, ':report'))) return json(429, { error: 'too many' })
  const b = (await body(request, 4096)).value
  const reason = clip(b?.reason, 1000)
  if (!SLUG.test(b?.slug || '') || !reason) return json(400, { error: 'slug, reason' })
  const item = (await rows(env, `loja_items?slug=eq.${b.slug}&select=id`))?.[0]
  if (!item) return json(404, { error: 'slug' })
  await insert(env, 'loja_reports', { item: item.id, reason, ...(INSTALL.test(b?.install || '') ? { install_id: b.install } : {}) })
  if (env.LEADS_TO) await send(env, { to: env.LEADS_TO, subject: `Loja: denúncia sobre ${b.slug}`, text: `${reason}\n\nO item: https://tucano.sh/loja/${b.slug}` })
  return json(200, { ok: true })
}

async function queue(request, env) {
  const me = await signedIn(request, env)
  if (!me?.admin) return json(404, { error: 'not found' })
  const versions = await rows(env, 'loja_versions?status=eq.pending&select=id,version,lang,category,flags,data,created_at,item:loja_items!loja_versions_item_fkey(slug,kind,official,owner:accounts(name,email))&order=created_at.asc')
  const reports = await rows(env, 'loja_reports?status=eq.new&select=id,reason,created_at,item:loja_items(slug)&order=created_at.asc')
  return json(200, { versions: versions || [], reports: reports || [] })
}

async function review(request, env) {
  if (request.method !== 'POST') return json(405, { error: 'POST' })
  const me = await signedIn(request, env)
  if (!me?.admin) return json(404, { error: 'not found' })
  const b = (await body(request, 8192)).value
  if (!UUID.test(b?.version || '')) return json(400, { error: 'version' })
  const v = (await rows(env, `loja_versions?id=eq.${b.version}&select=id,item,version,status,lang,data->>title,item_row:loja_items!loja_versions_item_fkey(slug,owner:accounts(email,name))`))?.[0]
  if (!v || v.status !== 'pending') return json(404, { error: 'not pending' })
  const note = clip(b?.note, 2000)
  const approve = b?.approve === true
  if (!approve && !note) return json(400, { error: 'a rejection needs a note' })
  await update(env, `loja_versions?id=eq.${v.id}`, { status: approve ? 'approved' : 'rejected', note: note || null, reviewed_at: new Date().toISOString() })
  if (approve) await update(env, `loja_items?id=eq.${v.item}`, { approved_version: v.id, removed_at: null, updated_at: new Date().toISOString() })
  const to = v.item_row?.owner?.email
  if (to) {
    const en = v.lang === 'en'
    await send(env, {
      to,
      subject: approve ? words(en ? 'en' : 'pt', `"${v.title}" está na Loja do Tucano`, `"${v.title}" is in the Tucano Store`) : words(en ? 'en' : 'pt', `"${v.title}" voltou da revisão`, `"${v.title}" came back from review`),
      text: approve
        ? words(en ? 'en' : 'pt', `A versão ${v.version} de "${v.title}" foi aprovada e já aparece na Loja.${note ? `\n\n${note}` : ''}`, `Version ${v.version} of "${v.title}" was approved and shows in the Store now.${note ? `\n\n${note}` : ''}`)
        : words(en ? 'en' : 'pt', `A versão ${v.version} de "${v.title}" não entrou na Loja. O motivo:\n\n${note}\n\nDá pra mandar uma versão nova em Loja › Minhas publicações.`, `Version ${v.version} of "${v.title}" didn't go into the Store. The reason:\n\n${note}\n\nYou can send a new version from Store › My items.`),
    })
  }
  if (typeof caches !== 'undefined') await caches.default.delete(new Request('https://tucano.sh/api/loja/catalogo'))
  return json(200, { ok: true })
}

const painel = async () => new Response(PAINEL, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" } })

const ROUTES = { painel, catalogo: catalogRoute, minhas: mine, publicar: publish, retirar: withdraw, instalou: installed, denunciar: report, fila: queue, revisar: review }

export async function loja(request, env, ctx) {
  const name = new URL(request.url).pathname.slice('/api/loja/'.length)
  const route = Object.hasOwn(ROUTES, name) ? ROUTES[name] : null
  if (!route) return json(404, { error: 'not found' })
  try {
    return await route(request, env, ctx)
  } catch (e) {
    console.error('loja', name, e instanceof Error ? e.message : e)
    return json(502, { error: 'Loja: tente de novo em instantes.' })
  }
}
