// The people of a Tucano as the server meets them: a browser signs in with the owner's token
// or a person's key (the core says whose), each event stream is someone's, and a notification
// reaches only the streams of the people it's for. Someone new comes in through an invite's page.
import { L, LANGS, langName, tagOf, type Lang } from '../shared/lang'
import type { InviteInfo, Person } from '../shared/types'

// A key's answer from the core is trusted this long: a removal drops it at once anyway.
export const AUTH_CACHE_MS = 30_000

export class Signins {
  private cache = new Map<string, { person: Person; at: number }>()

  constructor(
    private ask: (key: string) => Promise<Person | { removed: true } | undefined>,
    private now: () => number = Date.now
  ) {}

  // The person a key opens, asking the core when it isn't remembered. A refused key isn't kept:
  // each try costs the asker a guess instead (unless it was someone's who was removed).
  async lookup(key: string, fresh = false): Promise<{ person?: Person; removed?: boolean } | undefined> {
    const hit = this.cache.get(key)
    if (!fresh && hit && this.now() - hit.at < AUTH_CACHE_MS) return { person: hit.person }
    this.cache.delete(key)
    const found = await this.ask(key)
    if (found && 'removed' in found) return { removed: true }
    if (found) this.cache.set(key, { person: found, at: this.now() })
    if (this.cache.size > 1_000) this.cache.delete(this.cache.keys().next().value!)
    return found ? { person: found } : undefined
  }

  async person(key: string): Promise<Person | undefined> {
    return (await this.lookup(key))?.person
  }

  // Removed: their keys open nothing from now on.
  forget(personId: string): void {
    for (const [key, hit] of this.cache) if (hit.person.id === personId) this.cache.delete(key)
  }
}

// Whether someone may see a file or page that came from a conversation (an artifact, an agent's
// page): the core says, and the answer is kept a few seconds (pages ask for many images at once).
export class Grants {
  private cache = new Map<string, { ok: boolean; at: number }>()

  constructor(
    private ask: (person: string, what: { artifact: string } | { app: string } | { port: number }) => Promise<boolean | undefined>,
    private now: () => number = Date.now
  ) {}

  async may(person: string | undefined, what: { artifact: string } | { app: string } | { port: number }): Promise<boolean> {
    if (!person) return false
    const key = `${person}\n${'artifact' in what ? `a:${what.artifact}` : 'app' in what ? `m:${what.app}` : `p:${what.port}`}`
    const hit = this.cache.get(key)
    if (hit && this.now() - hit.at < AUTH_CACHE_MS) return hit.ok
    const ok = (await this.ask(person, what)) === true
    this.cache.set(key, { ok, at: this.now() })
    if (this.cache.size > 5_000) this.cache.delete(this.cache.keys().next().value!)
    return ok
  }

  forget(personId: string): void {
    for (const key of this.cache.keys()) if (key.startsWith(`${personId}\n`)) this.cache.delete(key)
  }
}

// What a page gets of the core's notification: what to show, where a click goes, and how it sounds.
// Who it reaches is Streams.deliver's (its `to`), never the page's.
export function notifyNote(msg: Record<string, unknown>): { notify: Record<string, unknown> } {
  const kind = msg.kind === 'approval' || msg.kind === 'question' || msg.kind === 'done' ? msg.kind : undefined
  return {
    notify: {
      title: String(msg.title ?? ''),
      body: String(msg.body ?? ''),
      conversationId: msg.conversationId,
      ...(msg.threadId ? { threadId: msg.threadId } : {}),
      page: msg.page,
      ...(kind ? { kind } : {}),
      ...(typeof msg.sound === 'boolean' ? { sound: msg.sound } : {})
    }
  }
}

// Who a request is: the owner (by the server's token) or a person (by their key).
export type Who = { owner: true; person?: undefined; role: 'owner' } | { owner?: undefined; person: string; role: Person['role'] }

export interface Stream {
  who: Who
  send(msg: unknown): void
  end(): void
  forget?(): void // what was kept of it for a page that comes back (held-line.ts) isn't sent again
}

// The open event streams, each one someone's.
export class Streams<S extends Stream = Stream> {
  private all = new Map<string, S>()

  add(id: string, s: S): void {
    this.all.set(id, s)
  }

  get(id: string): S | undefined {
    return this.all.get(id)
  }

  delete(id: string): void {
    this.all.delete(id)
  }

  // `to`: the people it's for, by id; unset, everyone. An owner-token stream is the owner's.
  deliver(msg: unknown, to: string[] | undefined, ownerId: string | undefined): void {
    for (const s of this.all.values()) {
      const id = s.who.owner ? ownerId : s.who.person
      if (!to || (id !== undefined && to.includes(id))) s.send(msg)
    }
  }

  // Their role or what they see changed: a page of theirs that is away starts over when it comes back.
  forgetFor(personId: string): void {
    for (const s of [...this.all.values()]) if (s.who.person === personId) s.forget?.()
  }

  // A removed person's streams end now.
  endFor(personId: string): void {
    for (const [id, s] of [...this.all]) {
      if (s.who.person !== personId) continue
      this.all.delete(id)
      s.end()
    }
  }
}

// The conversation each page has open, so the core reads what arrives there as read for its person
// (as the desktop's window does). The core keeps one per person: their latest page's, and when that
// page closes, the one they looked at last of those still open. `person`: '' is the owner's token.
export class Viewers {
  private pages = new Map<string, { person: string; conversation: string | null; at: number }>()
  private tick = 0

  // What the person is looking at now.
  set(stream: string, person: string, conversation: string | null): string | null {
    this.pages.set(stream, { person, conversation, at: ++this.tick })
    return conversation
  }

  // A page closed: what its person is looking at now, if it was one that said.
  drop(stream: string): { person: string; conversation: string | null } | undefined {
    const gone = this.pages.get(stream)
    if (!gone) return undefined
    this.pages.delete(stream)
    const latest = [...this.pages.values()].filter((p) => p.person === gone.person).sort((a, b) => b.at - a.at)[0]
    return { person: gone.person, conversation: latest?.conversation ?? null }
  }

  // A removed person's pages are gone at once.
  forget(person: string): void {
    for (const [id, p] of this.pages) if (p.person === person) this.pages.delete(id)
  }
}

// What the core tells the server about a person. Removed: their sign-ins are forgotten and their
// open pages lose the line at once. Their role changed: what was remembered of them (their role,
// what they may open) is asked again on the next request; their pages stay, and what was kept for one
// that is away goes. True when handled.
export function personNotice(
  msg: { type: string; id?: string },
  parts: { signins: Pick<Signins, 'forget'>; grants: Pick<Grants, 'forget'>; viewers: Pick<Viewers, 'forget'>; streams: Pick<Streams, 'endFor' | 'forgetFor'> }
): boolean {
  if ((msg.type !== 'person-removed' && msg.type !== 'person-changed') || !msg.id) return false
  parts.signins.forget(msg.id)
  parts.grants.forget(msg.id)
  parts.streams.forgetFor(msg.id)
  if (msg.type === 'person-removed') {
    parts.viewers.forget(msg.id)
    parts.streams.endFor(msg.id)
  }
  return true
}

export const esc = (t: string): string => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

// The plain page every server-made page shares (the OAuth callback's look).
export const PAGE_STYLE =
  'body{font:15px system-ui;display:grid;place-items:center;min-height:100vh;margin:0;background:#f6f3ee;color:#1d1a16}@media(prefers-color-scheme:dark){body{background:#1a1917;color:#f1ece4}input{background:#262421;color:inherit}}main{max-width:460px;padding:24px}p{opacity:.8;line-height:1.5}form{display:grid;gap:10px;margin-top:16px}input{font:inherit;padding:10px 12px;border:1px solid #8884;border-radius:8px}button{font:inherit;padding:10px 12px;border:0;border-radius:8px;background:#1d1a16;color:#f6f3ee;cursor:pointer}.err{color:#b3261e;opacity:1}a{color:inherit}a.go{display:inline-block;margin:6px 0;padding:10px 14px;border-radius:8px;background:#1d1a16;color:#f6f3ee;text-decoration:none}@media(prefers-color-scheme:dark){button,a.go{background:#f1ece4;color:#1a1917}}'
export const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; frame-ancestors 'none'"

// The invite's page (B1): the team on the left (its name and picture, who invited, who is here, the agents
// they will see) and, on the right, the name and what they do, already filled in, how it works here, and one
// button. Light and dark; the left panel stays dark. No script: the language switch is a link.
const INVITE_STYLE =
  ':root{--bg:#f3f0ea;--card:#fffefb;--ink:#1d1a16;--ink2:#4a443c;--ink3:#6b655c;--line:#e8e3da;--field:#d9d2c6;--go:#d9581a;--go-ink:#b5430f;--bad:#b3261e;--panel:#1d1a16;--panel-ink:#f7f3ec;--panel-ink2:#b9b2a7;--panel-kick:#a39b8f;--panel-glow:#7a3512}' +
  '@media(prefers-color-scheme:dark){:root{--bg:#141312;--card:#22201e;--ink:#f3efe8;--ink2:#cfc8bd;--ink3:#a39b8f;--line:#34312d;--field:#4a463f;--go:#e0621f;--go-ink:#f08a52;--bad:#ff8a80;--panel:#2a2724}}' +
  "*{box-sizing:border-box}body{margin:0;min-height:100vh;background:var(--bg);color:var(--ink);font:15px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI',Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased}" +
  'a{color:var(--go-ink)}.wrap{min-height:100vh;display:flex;gap:56px;padding:28px}' +
  '.team{position:relative;overflow:hidden;flex:none;width:min(520px,42%);background:var(--panel);color:var(--panel-ink);border-radius:26px;padding:44px;display:flex;flex-direction:column;gap:30px}' +
  '.team::before{content:"";position:absolute;right:-90px;top:-90px;width:300px;height:300px;border-radius:50%;background:var(--panel-glow)}.team>*{position:relative}' +
  '.top{display:flex;align-items:center;gap:14px}.mark{width:52px;height:52px;border-radius:14px;background:#1f4e8c;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:18px;object-fit:cover}' +
  '.by{display:flex;align-items:center;gap:8px;color:#d8d1c6;font-size:14.5px}.face{flex:none;border-radius:50%;background:#3b8fe0;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center}.by .face{width:26px;height:26px;font-size:11px}' +
  "h1{margin:0;font-family:ui-rounded,'SF Pro Rounded',Nunito,system-ui,sans-serif;font-size:54px;font-weight:800;line-height:1.02;overflow-wrap:anywhere}" +
  '.list{display:flex;flex-direction:column;gap:14px}.kick{font-size:12px;letter-spacing:.08em;font-weight:700;color:var(--panel-kick);text-transform:uppercase}' +
  '.who{display:flex;align-items:center;gap:12px}.who .face,.bot{width:38px;height:38px}.who b{display:block;font-size:15px;font-weight:600}.who>div>span{display:block;font-size:13px;color:var(--panel-ink2)}' +
  '.bot{flex:none;border-radius:9px;display:flex;align-items:center;justify-content:center;gap:5px;object-fit:cover}.bot i{width:4px;height:8px;background:#fff;border-radius:2px;display:block}.bot.tuca{background:var(--panel);box-shadow:inset 0 0 0 1.5px #5a544c}' +
  '.c0{background:#3b8fe0}.c1{background:#8a5cf0}.c2{background:#e0587a}.c3{background:#1f9d55}.c4{background:#c27c0e}.c5{background:#0e8a8a}' +
  'main{flex:1;min-width:0;display:flex;flex-direction:column;gap:26px;padding:8px 24px 0 0}.langs{display:flex;justify-content:flex-end;gap:6px;font-size:13.5px}.langs a{color:var(--ink3);text-decoration:none}.langs span{color:var(--ink3)}' +
  '.body{display:flex;flex-direction:column;gap:22px;padding-top:28px;max-width:560px}' +
  "h2{margin:0;font-family:ui-rounded,'SF Pro Rounded',Nunito,system-ui,sans-serif;font-size:46px;font-weight:800;line-height:1.05;overflow-wrap:anywhere}" +
  'form{display:flex;flex-direction:column;gap:22px}.field{display:flex;flex-direction:column;gap:8px}label{font-size:14px;font-weight:600}label span{font-weight:400;color:var(--ink3)}' +
  'input:not([type=hidden]){height:50px;border:1px solid var(--field);border-radius:14px;padding:0 18px;font:inherit;font-size:16px;background:var(--card);color:var(--ink);width:100%}input:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid var(--go);outline-offset:2px}' +
  '.how{background:var(--card);border-radius:18px;box-shadow:0 0 0 1px var(--line);padding:20px 22px;display:flex;flex-direction:column;gap:14px}.how strong{font-size:15px}' +
  '.rule{display:flex;gap:12px;align-items:flex-start;font-size:14.5px;line-height:1.45;color:var(--ink2)}.dot{width:26px;height:26px;border-radius:8px;flex:none;display:flex;align-items:center;justify-content:center}.d1{background:#e3f3e9}.d2{background:#e8eefa}.d3{background:#fdeee3}' +
  '.go{display:flex;align-items:center;gap:18px;flex-wrap:wrap}button{height:54px;padding:0 30px;border-radius:999px;border:0;background:var(--go);color:#fff;font:inherit;font-size:16.5px;font-weight:700;cursor:pointer}.go span{font-size:13.5px;color:var(--ink3)}' +
  '.err{margin:0;padding:12px 14px;border-radius:14px;background:var(--card);box-shadow:0 0 0 1px var(--line);color:var(--bad);font-weight:500}.dead p{margin:0;color:var(--ink2);font-size:16px}' +
  '@media(max-width:860px){.wrap{flex-direction:column;gap:24px;padding:16px}.team{width:auto;padding:28px;gap:22px}h1{font-size:38px}main{padding:0}.body{padding-top:0}h2{font-size:34px}button{width:100%}}'

// "Costa & Lima" → "CL": the two first letters of a name.
const markOf = (name: string): string =>
  name
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('') || 'T'

// Only an inline picture is drawn (the page loads nothing from anywhere: img-src data: only).
const INLINE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/
const picture = (src: string | undefined, cls: string, alt = ''): string | undefined => (src && INLINE.test(src) ? `<img class="${cls}" src="${src}" alt="${esc(alt)}">` : undefined)

const RULE_ICONS = [
  '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="#1d6b3d" stroke-width="1.6" aria-hidden="true"><rect x="2.5" y="6" width="9" height="6" rx="1.5"></rect><path d="M4.5 6V4.5a2.5 2.5 0 0 1 5 0V6"></path></svg>',
  '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="#1f4e8c" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M5 2l-1 10M10 2L9 12M2.5 5h10M1.5 9h10"></path></svg>',
  '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="#b5430f" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5l2.5 2.5L11 4"></path></svg>'
]

// The page someone opens from an invite's link, in the language picked (`lang`: the caller renders it inside
// inLang). A code that lets no one in (`info` empty: wrong, used, past its week, taken back) gets the
// dead-invite page, with nothing about the team. `name`/`about`: what was typed, when the page comes back
// with an error. The code goes back in a hidden field: opening the page never spends it.
export function invitePage(o: { code: string; lang: Lang; info: InviteInfo; owner: string; error?: string; name?: string; about?: string }): string {
  const i = o.info
  const leve = !!i.leve
  const by = i.by?.trim() ?? ''
  const team = i.team?.trim() ?? ''
  const live = !!i.role
  const title = live ? L('server.people.pageTitle', { by, hasBy: !!by, team, hasTeam: !!team }) : 'Tucano'
  const link = (code: string): string => (code ? `?invite=${encodeURIComponent(code)}&` : '?')
  const langs = LANGS.map((l) => (l === o.lang ? `<strong>${esc(langName(l))}</strong>` : `<a href="${esc(`${link(o.code)}lang=${l}`)}" hreflang="${esc(tagOf(l))}" lang="${esc(tagOf(l))}">${esc(langName(l))}</a>`)).join('<span>·</span>')
  const mark = picture(i.picture, 'mark') ?? `<span class="mark" aria-hidden="true">${esc(markOf(team || 'Tucano'))}</span>`
  const people = (i.people ?? []).map((p) => `<div class="who"><span class="face" aria-hidden="true">${esc(markOf(p.name).charAt(0))}</span><div><b>${esc(p.name)}</b><span>${esc(L('server.people.role', { role: p.role, leve }))}</span></div></div>`).join('')
  const agents = (i.agents ?? [])
    .map((a, n) => {
      const face = picture(a.picture, 'bot') ?? `<span class="bot ${a.tuca ? 'tuca' : `c${n % 6}`}" aria-hidden="true"><i></i><i></i></span>`
      return `<div class="who">${face}<div><b>${esc(a.name)}</b><span>${esc(a.role)}</span></div></div>`
    })
    .join('')
  const left =
    `<section class="team"><div class="top">${mark}<div class="by">` +
    (live && by ? `<span class="face" aria-hidden="true">${esc(markOf(by).charAt(0))}</span>${esc(L('server.people.byInvitedYou', { by }))}` : esc(L('server.people.youWereInvited'))) +
    `</div></div><h1>${esc(team || 'Tucano')}</h1>` +
    (live && people ? `<div class="list"><span class="kick">${esc(L('server.people.alreadyHere'))}</span>${people}</div>` : '') +
    (live && agents ? `<div class="list"><span class="kick">${esc(L('server.people.theAgents', { leve }))}</span>${agents}</div>` : '') +
    '</section>'
  const err = o.error ? `<p class="err" role="alert">${esc(o.error)}</p>` : ''
  let right: string
  if (!live) {
    right = `<div class="body dead"><h2>${esc(L('server.people.deadTitle'))}</h2>${err}<p>${esc(L('server.people.deadText'))}</p><p><a href="/">${esc(L('server.people.deadOpen'))}</a></p></div>`
  } else {
    const name = o.name ?? i.name ?? ''
    const about = o.about ?? i.about ?? ''
    const owner = o.owner.trim()
    const rules = [L('server.people.rulePrivate', { leve, owner, hasOwner: !!owner }), L('server.people.ruleGroups', { leve }), L('server.people.ruleOk', { leve })]
      .map((r, n) => `<div class="rule"><span class="dot d${n + 1}">${RULE_ICONS[n]}</span><span>${esc(r)}</span></div>`)
      .join('')
    const roleLine = i.role === 'admin' ? L('server.people.roleLineAdmin', { leve }) : i.access === 'picked' ? L('server.people.roleLinePicked', { leve, by, hasBy: !!by }) : L('server.people.roleLineAll', { leve })
    const hint = i.about && by ? L('server.people.aboutHintBy', { by }) : L('server.people.aboutHintOptional')
    const hi = i.name ? L('server.people.hiName', { name: i.name }) : L('server.people.hi')
    right =
      `<div class="body"><h2>${esc(hi)}</h2>${err}<form method="post" action="./join">` +
      `<input type="hidden" name="code" value="${esc(o.code)}"><input type="hidden" name="lang" value="${esc(o.lang)}">` +
      `<div class="field"><label for="name">${esc(L('server.people.yourName'))}</label><input id="name" name="name" autocomplete="name" maxlength="60" required autofocus value="${esc(name)}"></div>` +
      `<div class="field"><label for="about">${esc(L('server.people.whatYouDo'))} <span>${esc(hint)}</span></label><input id="about" name="about" maxlength="200" value="${esc(about)}"></div>` +
      `<div class="how"><strong>${esc(L('server.people.howItWorksHere'))}</strong>${rules}</div>` +
      `<div class="go"><button type="submit">${esc(i.email ? L('server.account.enter', { email: i.email }) : L('server.people.joinTheTeam'))}</button><span>${esc(roleLine)}</span></div></form></div>`
  }
  return (
    `<!doctype html><html lang="${esc(tagOf(o.lang))}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta property="og:title" content="${esc(title)}">` +
    `<title>${esc(title)}</title><style>${INVITE_STYLE}</style><div class="wrap">${left}<main><nav class="langs" aria-label="${esc(L('server.people.language'))}">${langs}</nav>${right}</main></div></html>`
  )
}

// The join form's fields, from the page's form or a program's JSON: the code, the name, what they do (unset
// when not sent: the invite's stays) and the page's language.
export function joinFields(body: string, contentType: string | undefined): { code: string; name: string; about?: string; lang?: string } {
  let f: Record<string, unknown> = {}
  if ((contentType ?? '').includes('application/json')) {
    try {
      const v: unknown = JSON.parse(body)
      if (v && typeof v === 'object') f = v as Record<string, unknown>
    } catch {}
  } else {
    const form = new URLSearchParams(body)
    f = { code: form.get('code'), name: form.get('name'), about: form.get('about'), lang: form.get('lang') }
  }
  const text = (v: unknown, max: number): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined)
  const about = text(f['about'], 1_000)
  const lang = text(f['lang'], 20)
  return { code: text(f['code'], 200) ?? '', name: text(f['name'], 200) ?? '', ...(about !== undefined ? { about } : {}), ...(lang ? { lang } : {}) }
}

// What a removed person's browser reads, instead of everything: nothing about the Tucano itself.
export const NO_ACCESS_PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tucano</title><style>${PAGE_STYLE}</style><main><h2>Você não tem mais acesso a este Tucano. · You no longer have access to this Tucano.</h2><p>Se foi engano, peça um novo convite a quem cuida dele. · If that's a mistake, ask whoever runs it for a new invite.</p></main>`

// What a browser that isn't signed in reads.
export const UNAUTHORIZED_TEXT =
  'Tucano: open the link from `node out/main/server.js link`, or the invite link someone sent you.\nTucano: abra o link que o `node out/main/server.js link` mostra, ou o link de convite que te mandaram.'
