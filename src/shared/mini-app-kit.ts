// What goes around a mini-app's page when it's served (src/core/mini-apps.ts makes them): Tucano's
// look as a small stylesheet the agent builds with, and the one door out, `tucano.call(name, args)`,
// a message to the window that shows it (renderer/components/MiniApp.tsx). The page runs in a sandbox
// with no origin of its own and no network: it can't reach the app, a server, or anything outside.
// Added when the page is served, never kept in the agent's file, so an app made today gets the kit of
// the Tucano that opens it.

import type { MiniAppDataOp } from './rpc'

// The page's own policy, as a header (the desktop's tucano:// scheme and a server's /app path). A
// server adds `frame-ancestors 'self'`: there the page and the app share an origin. No popups, no
// frames, no fetch: what it shows comes from tucano.call alone. Forms work inside the page (a submit
// handler is how most pages add an item), and form-action 'none' keeps any of them from going out.
export const MINI_APP_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; worker-src 'none'; sandbox allow-scripts allow-forms"

// The same inside the page, for anywhere a header could be lost: a meta tag can't sandbox, the header does that.
const META_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; worker-src 'none'"

// The largest page an agent may hand over, in bytes.
export const MINI_APP_MAX_BYTES = 400_000

// Tucano's colors and a few pieces the agent builds with (the create_app description lists them).
// The light and dark sets follow the app's theme (?theme=dark on the address).
export const MINI_APP_CSS = `:root{--t-bg:#fffefb;--t-panel:#fffefb;--t-soft:#f6f2ec;--t-border:#e8e3da;--t-border-strong:#d9d2c6;--t-text:#1d1a16;--t-text-2:#5f584e;--t-text-3:#70685d;--t-accent:#b74d19;--t-accent-soft:rgba(228,99,28,.12);--t-ok:#17803f;--t-ok-soft:rgba(31,157,85,.12);--t-warn:#8a5a07;--t-warn-soft:rgba(194,124,14,.14);--t-danger:#b83232;--t-danger-soft:rgba(210,59,59,.1);--t-radius:10px;--t-font:'Inter Variable',Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;color-scheme:light}
[data-theme=dark]{--t-bg:#1a1917;--t-panel:#1f1e1b;--t-soft:#26241f;--t-border:#2f2c28;--t-border-strong:#3d3a35;--t-text:#efeae2;--t-text-2:#b9b2a7;--t-text-3:#a39b8f;--t-accent:#f0874a;--t-accent-soft:rgba(240,135,74,.16);--t-ok:#4cc27e;--t-ok-soft:rgba(76,194,126,.15);--t-warn:#e2a93b;--t-warn-soft:rgba(226,169,59,.15);--t-danger:#f07070;--t-danger-soft:rgba(240,112,112,.14);color-scheme:dark}
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;background:var(--t-bg);color:var(--t-text);font:14px/1.5 var(--t-font);-webkit-font-smoothing:antialiased}
body{padding:16px}
h1,h2,h3{margin:0 0 8px;line-height:1.25;font-weight:650}h1{font-size:20px}h2{font-size:16px}h3{font-size:14px}
p{margin:0 0 8px}
a{color:var(--t-accent)}
.t-muted{color:var(--t-text-2)}.t-small{font-size:12.5px;color:var(--t-text-3)}
.t-stack{display:flex;flex-direction:column;gap:12px}.t-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.t-grow{flex:1;min-width:0}
.t-grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(170px,1fr))}
.t-card{background:var(--t-panel);border:1px solid var(--t-border);border-radius:var(--t-radius);padding:14px 16px}
.t-kpi{display:flex;flex-direction:column;gap:2px}.t-kpi__label{font-size:12.5px;color:var(--t-text-3)}.t-kpi__value{font-size:22px;font-weight:700;font-variant-numeric:tabular-nums}
.t-btn{font:inherit;font-size:13px;font-weight:600;line-height:1.2;border-radius:8px;padding:6px 12px;min-height:32px;border:1px solid var(--t-border-strong);background:var(--t-panel);color:var(--t-text);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px}
.t-btn:hover{background:var(--t-soft)}.t-btn:disabled{opacity:.5;cursor:not-allowed}
.t-btn--primary{background:var(--t-text);border-color:var(--t-text);color:var(--t-bg)}.t-btn--primary:hover{background:var(--t-text);opacity:.88}
.t-btn--sm{font-size:12px;padding:3px 9px;min-height:28px}
.t-pills{display:flex;gap:6px;flex-wrap:wrap}
.t-pill{font:inherit;font-size:13px;font-weight:600;border-radius:8px;padding:5px 11px;min-height:30px;border:1px solid var(--t-border);background:var(--t-panel);color:var(--t-text);cursor:pointer}
.t-pill[aria-pressed=true]{background:var(--t-text);border-color:var(--t-text);color:var(--t-bg)}
.t-scroll{overflow-x:auto}
.t-table{width:100%;border-collapse:collapse;font-size:13.5px}
.t-table th{text-align:left;font-size:11.5px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--t-text-3);background:var(--t-soft);padding:8px 10px;border-bottom:1px solid var(--t-border);white-space:nowrap}
.t-table td{padding:9px 10px;border-bottom:1px solid var(--t-border);vertical-align:middle}
.t-table tr.is-selected td{background:var(--t-accent-soft)}
.t-num,.t-table .t-num{text-align:right;font-variant-numeric:tabular-nums}
.t-badge{display:inline-block;font-size:12px;font-weight:600;border-radius:6px;padding:2px 8px;background:var(--t-soft);color:var(--t-text-2);white-space:nowrap}
.t-badge--ok{background:var(--t-ok-soft);color:var(--t-ok)}.t-badge--warn{background:var(--t-warn-soft);color:var(--t-warn)}.t-badge--danger{background:var(--t-danger-soft);color:var(--t-danger)}.t-badge--accent{background:var(--t-accent-soft);color:var(--t-accent)}
.t-ok{color:var(--t-ok)}.t-warn{color:var(--t-warn)}.t-danger{color:var(--t-danger)}
.t-input,select,textarea{font:inherit;color:inherit;border:1px solid var(--t-border-strong);border-radius:8px;padding:6px 10px;background:var(--t-panel)}
input[type=range]{accent-color:var(--t-text);width:100%}
input[type=checkbox],input[type=radio]{accent-color:var(--t-text)}
label{font-size:13px;color:var(--t-text-2)}
.t-bar{height:8px;border-radius:4px;background:var(--t-soft);overflow:hidden}.t-bar>span{display:block;height:100%;background:var(--t-accent)}
.t-empty{padding:24px 12px;text-align:center;color:var(--t-text-3)}
.t-error{color:var(--t-danger);background:var(--t-danger-soft);border-radius:8px;padding:10px 12px}
.t-loading{color:var(--t-text-3)}.t-loading::before{content:'';display:inline-block;width:12px;height:12px;margin-right:8px;vertical-align:-1px;border:2px solid var(--t-border-strong);border-top-color:var(--t-text-2);border-radius:50%;animation:t-spin .8s linear infinite}
@keyframes t-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.t-loading::before{animation:none}}`

// The one door out. A call goes to the window as a message and comes back as one; nothing else
// is listened to. The page's height goes out too, for the card in the chat to fit it.
export const MINI_APP_BRIDGE = `(() => {
  // No peer connections: a page has no network, and WebRTC would be one (a STUN lookup carries data
  // in a name). The page can't make a frame or a worker to get them back (frame-src, worker-src 'none').
  for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCSessionDescription', 'RTCIceCandidate', 'RTCDataChannel']) {
    try { Object.defineProperty(window, k, { value: undefined, writable: false, configurable: false }) } catch {}
  }
  const theme = new URLSearchParams(location.search).get('theme') === 'dark' ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  let seq = 0
  const waits = new Map()
  const changes = new Set()
  addEventListener('message', (e) => {
    if (e.source !== parent) return
    const d = e.data
    if (d && d.tucano === 1 && d.kind === 'changed' && d.change) { changes.forEach((fn) => { try { fn(d.change) } catch (err) { console.error(err) } }); return }
    if (!d || d.tucano !== 1 || typeof d.id !== 'number') return
    const w = waits.get(d.id)
    if (!w) return
    waits.delete(d.id)
    if (d.ok) w.resolve(d.result)
    else w.reject(new Error(typeof d.error === 'string' ? d.error : 'error'))
  })
  const send = (message) => new Promise((resolve, reject) => {
    const id = ++seq
    waits.set(id, { resolve, reject })
    parent.postMessage({ tucano: 1, id, ...message }, '*')
  })
  const call = (name, args) => send({ kind: 'call', name: String(name), args: args && typeof args === 'object' ? JSON.parse(JSON.stringify(args)) : {} })
  // What the app keeps of its own, in Tucano: records by id, for everyone who sees the app.
  const data = Object.freeze({
    list: () => send({ kind: 'data', op: { op: 'list' } }),
    get: (id) => send({ kind: 'data', op: { op: 'list' } }).then((all) => { const r = all.find((x) => x.id === String(id)); return r ? r.value : undefined }),
    put: (id, value) => send({ kind: 'data', op: { op: 'put', id: String(id), value: value === undefined ? null : JSON.parse(JSON.stringify(value)) } }),
    remove: (id) => send({ kind: 'data', op: { op: 'remove', id: String(id) } }),
    onChange: (fn) => { if (typeof fn === 'function') changes.add(fn); return () => changes.delete(fn) },
  })
  // The line the app shows of itself on cards and the Home ("4 pra fazer").
  const summary = (text) => send({ kind: 'data', op: { op: 'summary', text: String(text == null ? '' : text) } })
  // A request to the agent that made it, written in its conversation for the person to send.
  const ask = (text) => send({ kind: 'ask', text: String(text) })
  // A link goes through Tucano, which shows the address and opens it in the browser if the person
  // agrees: the page itself never goes anywhere.
  const open = (url) => new Promise((resolve) => {
    const id = ++seq
    waits.set(id, { resolve: (yes) => resolve(yes === true), reject: () => resolve(false) })
    parent.postMessage({ tucano: 1, kind: 'open', id, url: String(url) }, '*')
  })
  addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null
    if (!a || (a.getAttribute('href') || '').startsWith('#')) return
    e.preventDefault()
    open(a.href)
  }, true)
  Object.defineProperty(window, 'tucano', { value: Object.freeze({ call, data, summary, ask, open, theme }) })
  let last = 0
  const tell = () => {
    const h = Math.ceil(Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0))
    if (h !== last) { last = h; parent.postMessage({ tucano: 1, kind: 'size', height: h }, '*') }
  }
  addEventListener('load', () => {
    tell()
    const ro = new ResizeObserver(tell)
    ro.observe(document.documentElement)
    if (document.body) ro.observe(document.body)
  })
})()`

// The agent's page with the kit put in first, before anything of its own runs.
export function wrapMiniApp(html: string, lang = 'pt-BR'): string {
  const kit = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${META_CSP}"><style>${MINI_APP_CSS}</style><script>${MINI_APP_BRIDGE}</script>`
  const head = /<head(\s[^>]*)?>/i.exec(html)
  if (head) return html.slice(0, head.index + head[0].length) + kit + html.slice(head.index + head[0].length)
  const root = /<html(\s[^>]*)?>/i.exec(html)
  if (root) return html.slice(0, root.index + root[0].length) + `<head>${kit}</head>` + html.slice(root.index + root[0].length)
  return `<!doctype html><html lang="${lang}"><head>${kit}</head><body>${html}</body></html>`
}

// What a page posts to the window, read strictly: anything else is ignored.
export type MiniAppMessage =
  | { kind: 'call'; id: number; name: string; args: Record<string, unknown> }
  | { kind: 'data'; id: number; op: MiniAppDataOp }
  | { kind: 'ask'; id: number; text: string }
  | { kind: 'open'; id: number; url: string }
  | { kind: 'size'; height: number }
export function readMiniAppMessage(data: unknown): MiniAppMessage | undefined {
  if (!data || typeof data !== 'object') return undefined
  const d = data as Record<string, unknown>
  if (d['tucano'] !== 1) return undefined
  if (d['kind'] === 'size' && typeof d['height'] === 'number' && Number.isFinite(d['height'])) return { kind: 'size', height: d['height'] }
  if (d['kind'] === 'call' && typeof d['id'] === 'number' && typeof d['name'] === 'string' && d['name'].length <= 120) {
    // Plain data only, as the core and the confirmation will read it (a clone may carry undefined, a BigInt, a cycle).
    let args: Record<string, unknown> = {}
    if (d['args'] && typeof d['args'] === 'object' && !Array.isArray(d['args'])) {
      try {
        args = JSON.parse(JSON.stringify(d['args'])) as Record<string, unknown>
      } catch {
        return undefined
      }
    }
    return { kind: 'call', id: d['id'], name: d['name'], args }
  }
  if (d['kind'] === 'data' && typeof d['id'] === 'number') {
    const op = readMiniAppDataOp(d['op'])
    return op ? { kind: 'data', id: d['id'], op } : undefined
  }
  if (d['kind'] === 'ask' && typeof d['id'] === 'number' && typeof d['text'] === 'string' && d['text'].trim()) return { kind: 'ask', id: d['id'], text: d['text'].slice(0, 2000) }
  // A web address, as the desktop will open it (written the standard way: "HTTPS://" becomes "https://").
  if (d['kind'] === 'open' && typeof d['id'] === 'number' && typeof d['url'] === 'string' && d['url'].length <= 4096) {
    try {
      const u = new URL(d['url'])
      return u.protocol === 'https:' || u.protocol === 'http:' ? { kind: 'open', id: d['id'], url: u.href } : undefined
    } catch {
      return undefined
    }
  }
  return undefined
}

// An operation on a page's own data, read strictly (from the page, and again in the core).
export function readMiniAppDataOp(raw: unknown): MiniAppDataOp | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const d = raw as Record<string, unknown>
  if (d['op'] === 'list') return { op: 'list' }
  if (d['op'] === 'summary' && typeof d['text'] === 'string') return { op: 'summary', text: d['text'].slice(0, 400) }
  if ((d['op'] === 'put' || d['op'] === 'remove') && typeof d['id'] === 'string' && d['id'].length <= 400) return d['op'] === 'put' ? { op: 'put', id: d['id'], value: d['value'] } : { op: 'remove', id: d['id'] }
  return undefined
}

// A page of a mini-app or a connector's view, on the desktop (tucano://app/…, tucano://view/…) or a server (/app/<id>/index.html, /view/<page>/index.html).
export const isMiniAppPage = (url: string): boolean => /^tucano:\/\/(?:app|view)\//i.test(url) || /^https?:\/\/[^/]+\/(?:app\/[0-9a-f-]{36}|view\/[0-9a-f]{64})\/index\.html(?:[?#]|$)/i.test(url)

// Whether a frame may go where it's heading. A mini-app's page stays the page it was served as:
// swapping itself for an address out there would carry what it read in that address. Its links go
// through Tucano (tucano.open) instead. The desktop holds every frame to this (main/index.ts,
// main/servers.ts); a browser on a server has no such hook.
export const frameMayLeave = (from: string, isMainFrame: boolean): boolean => isMainFrame || !isMiniAppPage(from)
