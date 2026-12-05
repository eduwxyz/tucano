// The people of a Tucano as the server meets them: a browser signs in with the owner's token
// or a person's key (the core says whose), each event stream is someone's, and a notification
// reaches only the streams of the people it's for. Someone new comes in through an invite's page.
import type { Person } from '../shared/types'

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
  async lookup(key: string): Promise<{ person?: Person; removed?: boolean } | undefined> {
    const hit = this.cache.get(key)
    if (hit && this.now() - hit.at < AUTH_CACHE_MS) return { person: hit.person }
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
    private ask: (person: string, what: { artifact: string } | { port: number }) => Promise<boolean | undefined>,
    private now: () => number = Date.now
  ) {}

  async may(person: string | undefined, what: { artifact: string } | { port: number }): Promise<boolean> {
    if (!person) return false
    const key = `${person}\n${'artifact' in what ? `a:${what.artifact}` : `p:${what.port}`}`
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
// what they may open) is asked again on the next request; their pages stay. True when handled.
export function personNotice(
  msg: { type: string; id?: string },
  parts: { signins: Pick<Signins, 'forget'>; grants: Pick<Grants, 'forget'>; viewers: Pick<Viewers, 'forget'>; streams: Pick<Streams, 'endFor'> }
): boolean {
  if ((msg.type !== 'person-removed' && msg.type !== 'person-changed') || !msg.id) return false
  parts.signins.forget(msg.id)
  parts.grants.forget(msg.id)
  if (msg.type === 'person-removed') {
    parts.viewers.forget(msg.id)
    parts.streams.endFor(msg.id)
  }
  return true
}

export const esc = (t: string): string => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

// The plain page every server-made page shares (the OAuth callback's look).
export const PAGE_STYLE =
  'body{font:15px system-ui;display:grid;place-items:center;min-height:100vh;margin:0;background:#f6f3ee;color:#1d1a16}@media(prefers-color-scheme:dark){body{background:#1a1917;color:#f1ece4}input{background:#262421;color:inherit}}main{max-width:460px;padding:24px}p{opacity:.8;line-height:1.5}form{display:grid;gap:10px;margin-top:16px}input{font:inherit;padding:10px 12px;border:1px solid #8884;border-radius:8px}button{font:inherit;padding:10px 12px;border:0;border-radius:8px;background:#1d1a16;color:#f6f3ee;cursor:pointer}.err{color:#b3261e;opacity:1}@media(prefers-color-scheme:dark){button{background:#f1ece4;color:#1a1917}}'
export const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"

// The invite's page: Leve's look (a white card on the warm page, the Tucano's orange for the one thing to do),
// light and dark. Its own, apart from PAGE_STYLE: the other server-made pages stay as they are.
const INVITE_STYLE =
  ':root{--bg:#f4f1eb;--card:#fff;--ink:#1d1d1f;--ink2:#48484d;--ink3:#6e6e73;--label:#6b6358;--fill:rgba(120,120,128,.1);--line:rgba(120,120,128,.14);--go:#c84e12;--blue:#1f5a96;--good:#2f7a4d;--bad:#b42318;--shadow:0 0 0 1px rgba(60,40,20,.05),0 2px 4px rgba(60,40,20,.04),0 24px 60px -20px rgba(60,40,20,.18)}' +
  '@media(prefers-color-scheme:dark){:root{--bg:#141312;--card:#2a2928;--ink:#f5f5f7;--ink2:#b9b9be;--ink3:#9a9aa0;--label:#9b958c;--fill:rgba(118,118,128,.22);--line:rgba(255,255,255,.08);--go:#e0621f;--blue:#3d7cc0;--good:#3f9463;--bad:#ff8a80;--shadow:0 0 0 1px rgba(255,255,255,.07),0 24px 60px -20px rgba(0,0,0,.6)}}' +
  "*{box-sizing:border-box}body{margin:0;min-height:100vh;padding:32px 24px;display:flex;align-items:center;justify-content:center;background:var(--bg);color:var(--ink);font:15px/1.45 -apple-system,BlinkMacSystemFont,'SF Pro Text','Helvetica Neue',Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased}" +
  'main{width:100%;max-width:620px;padding:40px 40px 36px;border-radius:22px;background:var(--card);box-shadow:var(--shadow);display:flex;flex-direction:column;gap:28px}' +
  '.place{display:flex;align-items:center;gap:10px}.mark{width:32px;height:32px;border-radius:9px;background:var(--blue);color:#fff;font-weight:700;font-size:13px;display:inline-flex;align-items:center;justify-content:center}.place strong{font-weight:600}.place span:last-child{color:var(--ink3)}' +
  '.head{display:flex;flex-direction:column;gap:6px}h1{margin:0;font-size:34px;font-weight:700;letter-spacing:-.022em;line-height:1.15}.head p{margin:0;color:var(--ink2);font-size:16px}' +
  '[lang=en]{display:block;color:var(--ink3);font-weight:400}h1 [lang=en]{margin-top:4px;font-size:17px;letter-spacing:0}' +
  '.err{margin:0;padding:12px 14px;border-radius:14px;background:var(--fill);color:var(--bad);font-weight:500}' +
  'form{display:flex;flex-direction:column;gap:28px}.field{display:flex;flex-direction:column;gap:8px}label{font-size:13px;font-weight:600;color:var(--label)}.field span{font-size:13px;color:var(--ink3)}' +
  'input[name=name]{height:52px;padding:0 16px;border:0;border-radius:14px;background:var(--fill);color:var(--ink);font:inherit;font-size:17px}input[name=name]:focus-visible,button:focus-visible{outline:2px solid var(--go);outline-offset:2px}' +
  'ul{margin:0;padding:0;list-style:none;display:flex;flex-direction:column}li{display:flex;align-items:flex-start;gap:14px;padding:14px 0}li+li{box-shadow:inset 0 1px 0 var(--line)}' +
  '.icon{width:34px;height:34px;flex:none;border-radius:10px;color:#fff;display:inline-flex;align-items:center;justify-content:center}.icon.a{background:var(--blue)}.icon.b{background:var(--good)}.icon.c{background:var(--go)}' +
  '.text{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}.text strong{font-weight:600}.text span{color:var(--ink2);font-size:14px}.text [lang=en]{margin-top:2px;font-size:13px}' +
  'button{align-self:flex-start;height:50px;padding:0 28px;border:0;border-radius:25px;background:var(--go);color:#fff;font:inherit;font-size:16px;font-weight:600;cursor:pointer}' +
  '@media(max-width:560px){body{padding:16px}main{padding:28px 22px 26px;gap:24px}h1{font-size:28px}form{gap:24px}button{align-self:stretch}}'

// "Costa & Lima" → "CL": the two first letters of whose page it is.
const markOf = (name: string): string =>
  name
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('') || 'T'

const INVITE_ICON = (d: string): string => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"></path></svg>`
// What someone new should know before coming in, in the two languages (no one is signed in: the page can't tell which they read).
const INVITE_POINTS: { tone: string; icon: string; pt: [string, string]; en: [string, string] }[] = [
  {
    tone: 'a',
    icon: 'M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.8A8 8 0 1 1 21 12z',
    pt: ['Você pede, o time faz', 'Escreva do seu jeito pro Tuca. Ele passa pra quem do time faz e avisa quando ficar pronto.'],
    en: ['You ask, the team does it', 'Write to Tuca in your own words. It hands the work to whoever on the team does it and tells you when it is ready.']
  },
  {
    tone: 'b',
    icon: 'M7 11h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM8 11V8a4 4 0 0 1 8 0v3',
    pt: ['O que você conversa com o Tuca é só seu', 'No Tucano, ninguém mais abre: nem quem é dono dele.'],
    en: ['What you say to Tuca is yours alone', 'In Tucano, no one else opens it: not even its owner.']
  },
  {
    tone: 'c',
    icon: 'M5 12l5 5L20 7',
    pt: ['Pagamentos e contratos passam por quem cuida', 'Você pede e acompanha. Pagar sempre espera o ok de quem cuida de quem vai fazer.'],
    en: ['Payments and contracts go through whoever looks after them', 'You ask and follow along. Paying always waits for the ok of whoever looks after the one doing it.']
  }
]

// "<Nome> chamou você": a name, and in. The code goes back in a hidden field; whether it's still good is
// only known on Entrar (no page tells a guesser which codes exist). `team`: the company's name, for the
// badge on top (without it, the badge is the Tucano's).
export function invitePage(o: { owner: string; code: string; name?: string; error?: string; team?: string }): string {
  const whose = o.owner.trim()
  const team = (o.team ?? '').trim()
  const title = whose ? `Você foi convidado pro Tucano de ${whose} · You were invited to ${whose}'s Tucano` : 'Você foi convidado pro Tucano · You were invited to a Tucano'
  const place = team ? `<span class="mark" aria-hidden="true">${esc(markOf(team))}</span><strong>${esc(team)}</strong><span>no Tucano · on Tucano</span>` : '<span class="mark" aria-hidden="true">T</span><strong>Tucano</strong>'
  const head = whose ? `${esc(whose)} chamou você<span lang="en">${esc(whose)} invited you</span>` : 'Chamaram você pro Tucano<span lang="en">You were invited to a Tucano</span>'
  const points = INVITE_POINTS.map((p) => `<li><span class="icon ${p.tone}">${INVITE_ICON(p.icon)}</span><span class="text"><strong>${p.pt[0]}</strong><span>${p.pt[1]}</span><span lang="en">${p.en[0]}. ${p.en[1]}</span></span></li>`).join('')
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${INVITE_STYLE}</style><main><div class="place">${place}</div><div class="head"><h1>${head}</h1><p>Aqui você pede e um time faz. · Here you ask and a team does it.</p></div>${o.error ? `<p class="err">${esc(o.error)}</p>` : ''}<form method="post" action="./join"><input type="hidden" name="code" value="${esc(o.code)}"><div class="field"><label for="name">Como você se chama? · What's your name?</label><input id="name" name="name" autocomplete="name" maxlength="60" required autofocus placeholder="Seu nome · Your name" value="${esc(o.name ?? '')}"><span>É como as pessoas e o time vão chamar você. · It's what people and the team will call you.</span></div><ul>${points}</ul><button type="submit">Entrar · Join</button></form></main>`
}

// The join form's fields, from the page's form or a program's JSON.
export function joinFields(body: string, contentType: string | undefined): { code: string; name: string } {
  let code: unknown
  let name: unknown
  if ((contentType ?? '').includes('application/json')) {
    try {
      ;({ code, name } = JSON.parse(body) as { code?: unknown; name?: unknown })
    } catch {}
  } else {
    const f = new URLSearchParams(body)
    code = f.get('code')
    name = f.get('name')
  }
  return { code: typeof code === 'string' ? code.slice(0, 200) : '', name: typeof name === 'string' ? name.slice(0, 200) : '' }
}

// What a removed person's browser reads, instead of everything: nothing about the Tucano itself.
export const NO_ACCESS_PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tucano</title><style>${PAGE_STYLE}</style><main><h2>Você não tem mais acesso a este Tucano. · You no longer have access to this Tucano.</h2><p>Se foi engano, peça um novo convite a quem cuida dele. · If that's a mistake, ask whoever runs it for a new invite.</p></main>`

// What a browser that isn't signed in reads.
export const UNAUTHORIZED_TEXT =
  'Tucano: open the link from `node out/main/server.js link`, or the invite link someone sent you.\nTucano: abra o link que o `node out/main/server.js link` mostra, ou o link de convite que te mandaram.'
