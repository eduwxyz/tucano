// The owner's review page for the Loja, at /api/loja/painel (served by the worker, not built: it is a
// tool, not a page for search engines). It signs in with the same email code as the app and keeps the
// token in this browser only; the queue and the decisions go through /api/loja/fila and /revisar, which
// answer only the emails in LOJA_ADMINS. It draws an item the way the Loja will (its cover, its faces)
// so the review sees what people will see, then everything the version carries.

const TUCA = `<svg viewBox="0 0 100 100" aria-hidden="true"><defs><clipPath id="tc"><rect width="100" height="100" rx="28"/></clipPath></defs><g clip-path="url(#tc)"><rect width="100" height="100" fill="#F1ECE2"/><circle cx="27" cy="73" r="48" fill="#121212"/><circle cx="38" cy="47" r="14" fill="#fff"/><circle cx="43" cy="47" r="5.5" fill="#121212"/><path d="M53 57 L95 57 Q86 70 53 71 Z" fill="#E5531F"/><path d="M53 24 Q84 25 93 44 L96 57 L53 57 Z" fill="#FF8C24"/><path d="M83 57 A9 12 0 0 1 97 47 L97 57 Z" fill="#121212"/></g></svg>`

export const PAINEL = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Revisão · Loja do Tucano</title>
<link rel="icon" type="image/png" href="/assets/brand/favicon-32.png">
<link rel="stylesheet" href="/assets/fonts/fonts.css">
<style>
:root{--bg:#F4F0E9;--panel:#FFFDF9;--soft:#F6F2EC;--ink:#1D1A16;--t2:#5F584E;--t3:#8A8175;--line:#E8E3DA;--line2:#DDD5C8;--ember:#E2541B;--ok:#17803F;--okbg:#E5F3EA;--warn:#8A5A07;--warnbg:#FBF0D9;--bad:#B83232;--badbg:#FBE5E3;
--display:'Bricolage Grotesque',Inter,system-ui,sans-serif;--ui:Inter,-apple-system,system-ui,sans-serif;
--c-sky:#3b9eea;--c-indigo:#5b6cf0;--c-violet:#8b5cf6;--c-rose:#e5557a;--c-amber:#e3a008;--c-green:#22a35a;--c-teal:#14a3a3;--c-graphite:#5d6470;--c-orange:#f08a24;--c-lime:#84b818}
*{box-sizing:border-box}html,body{margin:0;height:100%}body{background:var(--bg);color:var(--ink);font:14.5px/1.55 var(--ui);-webkit-font-smoothing:antialiased}
button{font:inherit;cursor:pointer}input,textarea{font:inherit;color:inherit}
.tuca{display:block;width:30px;height:30px}

/* top bar */
.top{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:14px;height:60px;padding:0 22px;background:rgba(244,240,233,.86);backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:10px;font:700 17px/1 var(--display);letter-spacing:-.02em}.brand span{color:var(--t3);font-weight:600}
.tabs{display:flex;gap:4px;margin-left:18px;background:#EBE5DB;border-radius:11px;padding:3px}
.tab{border:0;background:none;padding:6px 12px;border-radius:8px;font-weight:600;color:var(--t2);display:flex;gap:7px;align-items:center}
.tab[aria-selected=true]{background:var(--panel);color:var(--ink);box-shadow:0 1px 2px rgba(0,0,0,.06)}
.count{min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:var(--line2);color:var(--ink);font-size:12px;display:inline-grid;place-items:center}
.tab[aria-selected=true] .count{background:var(--ink);color:#fff}
.who{margin-left:auto;display:flex;align-items:center;gap:12px;color:var(--t2);font-size:13.5px}
.link{border:0;background:none;color:var(--t2);font-weight:600;padding:4px 2px}.link:hover{color:var(--ink)}

/* layout */
.split{display:grid;grid-template-columns:320px 1fr;min-height:calc(100vh - 60px)}
.list{border-right:1px solid var(--line);padding:14px 12px;display:flex;flex-direction:column;gap:4px}
.li{display:grid;grid-template-columns:40px 1fr auto;gap:11px;align-items:center;text-align:left;border:0;background:none;border-radius:12px;padding:10px}
.li:hover{background:rgba(255,255,255,.55)}.li[aria-current=true]{background:var(--panel);box-shadow:0 0 0 1px var(--line),0 6px 18px -12px rgba(60,40,20,.35)}
.li b{display:block;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.li small{color:var(--t3);font-size:12.5px}
.chip-sq{width:40px;height:40px;border-radius:11px;display:grid;place-items:center}
.dot{width:8px;height:8px;border-radius:50%;background:var(--bad)}.dot.warn{background:#D89A1A}
.empty{display:grid;place-items:center;align-content:center;gap:10px;text-align:center;color:var(--t2);padding:80px 20px}.empty .tuca{width:64px;height:64px}
.empty h3{margin:6px 0 0;font:700 22px/1.2 var(--display);color:var(--ink);letter-spacing:-.02em}

/* detail */
.detail{padding:30px 40px 140px;max-width:880px}
.eyebrow{font:650 11.5px/1.2 var(--ui);letter-spacing:.07em;text-transform:uppercase;color:var(--t3)}
h1{font:750 34px/1.1 var(--display);letter-spacing:-.035em;margin:8px 0 6px}
.by{color:var(--t2);margin:0 0 22px}.by b{color:var(--ink)}
.sec{margin-top:30px}.sec>h2{font:700 13px/1 var(--ui);letter-spacing:.06em;text-transform:uppercase;color:var(--t3);margin:0 0 12px}

/* the Loja card, as it will show */
.preview{display:grid;grid-template-columns:minmax(0,380px) 1fr;gap:22px;align-items:start}
.lj-card{border-radius:18px;overflow:hidden;background:var(--panel);box-shadow:0 0 0 1px var(--line),0 24px 40px -30px rgba(60,40,20,.45)}
.cover{height:168px;padding:18px 20px;display:flex;flex-direction:column;justify-content:space-between;background:var(--g);color:var(--k)}
.cover .eb{font:650 11px/1.2 var(--ui);letter-spacing:.07em;text-transform:uppercase;color:var(--k2)}.cover .tt{font:750 25px/1.05 var(--display);letter-spacing:-.03em;margin-top:6px}
.lineup{display:flex;gap:12px;align-self:flex-end;align-items:flex-end}.lineup figure{margin:0;display:flex;flex-direction:column;align-items:center;gap:5px}.lineup figcaption{font:650 10.5px/1 var(--ui);color:var(--k2)}
.card-body{padding:16px 20px 18px}.card-body b{display:block;font:700 16px/1.3 var(--display);letter-spacing:-.01em}.card-body p{margin:6px 0 12px;color:var(--t2)}
.meta{display:flex;gap:8px;align-items:center;font-size:12.5px;color:var(--t3)}
.badge{font:650 11.5px/1 var(--ui);border-radius:6px;padding:4px 7px;background:var(--soft);color:var(--t2)}.badge.comm{background:#EAE6F9;color:#4B3FA8}.badge.off{background:#FDE3CF;color:#9A3D06}
.note-side{color:var(--t2);font-size:13.5px;padding-top:6px}.note-side p{margin:0 0 10px}
.t-green{--g:#dceedd;--k:#0f3d22;--k2:#2b5a3c}.t-indigo{--g:#e1e4fb;--k:#1f2a6b;--k2:#3b4687}.t-rose{--g:#fbe0e7;--k:#6b1730;--k2:#8a3550}.t-teal{--g:#d5eeee;--k:#0b4a4a;--k2:#2a6464}
.t-violet{--g:#e9e0fd;--k:#3b1f86;--k2:#57409a}.t-amber{--g:#faebc8;--k:#5a3d00;--k2:#76561a}.t-sky{--g:#dcebfa;--k:#123e66;--k2:#2f5980}.t-graphite{--g:#e6e8eb;--k:#2a2f38;--k2:#4a505b}

/* faces, as in the app */
.face{border-radius:30%;background:var(--agent);display:grid;place-items:center;box-shadow:inset 0 -3px 0 rgba(0,0,0,.12)}
.face i{display:flex;gap:18%;width:100%;justify-content:center;margin-top:-6%}.face i::before,.face i::after{content:'';width:16%;aspect-ratio:1/1.35;background:#fff;border-radius:40%;display:block}
.c-sky{--agent:var(--c-sky)}.c-indigo{--agent:var(--c-indigo)}.c-violet{--agent:var(--c-violet)}.c-rose{--agent:var(--c-rose)}.c-amber{--agent:var(--c-amber)}.c-green{--agent:var(--c-green)}.c-teal{--agent:var(--c-teal)}.c-graphite{--agent:var(--c-graphite)}.c-orange{--agent:var(--c-orange)}.c-lime{--agent:var(--c-lime)}

/* attention */
.alert{border-radius:14px;padding:14px 16px;display:flex;gap:12px}.alert ul{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
.alert.bad{background:var(--badbg);color:#6E1E1E}.alert.ok{background:var(--okbg);color:#14532d}.alert .ic{font-size:18px;line-height:1.2}
.alert b{display:block;margin-bottom:6px}.info{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.pill{font-size:13px;font-weight:600;border-radius:999px;padding:5px 11px;background:var(--panel);box-shadow:0 0 0 1px var(--line);color:var(--t2)}

/* agents */
.agent{background:var(--panel);border-radius:16px;box-shadow:0 0 0 1px var(--line);padding:18px 20px;margin-bottom:14px}
.agent-h{display:flex;gap:14px;align-items:center}.agent-h b{font:700 18px/1.2 var(--display);letter-spacing:-.02em}.agent-h small{display:block;color:var(--t3)}
.does{margin:12px 0 0;color:var(--t2)}.keeps{display:inline-block;margin-top:8px;font-size:12.5px;font-weight:600;border-radius:6px;padding:3px 8px;background:var(--soft);color:var(--t2)}.keeps.asks{background:var(--warnbg);color:var(--warn)}
.label{font:650 11.5px/1 var(--ui);letter-spacing:.06em;text-transform:uppercase;color:var(--t3);margin:18px 0 8px}
.instr{white-space:pre-wrap;background:var(--soft);border-radius:12px;padding:14px 16px;font-size:14px;line-height:1.6;position:relative}
.instr.long{max-height:280px;overflow:hidden}.instr.long.open{max-height:none}.instr.long:not(.open)::after{content:'';position:absolute;inset:auto 0 0;height:70px;background:linear-gradient(transparent,var(--soft))}
.more{margin-top:6px}
.rt{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;padding:10px 0;border-top:1px solid var(--line)}.rt:first-of-type{border-top:0}
.when{font-weight:650;font-size:13px;color:var(--ink);background:var(--soft);border-radius:7px;padding:2px 8px;height:fit-content}.rt p{margin:0;color:var(--t2)}.rt b{display:block;color:var(--ink);font-weight:650}
.uses{display:flex;flex-wrap:wrap;gap:8px}.use{display:flex;flex-direction:column;border-radius:10px;padding:8px 11px;background:var(--soft)}.use b{font-weight:650}.use small{color:var(--t3)}
.tasks{margin:0;padding-left:18px;color:var(--t2)}
.about{font-size:15.5px;color:var(--ink);margin:0;max-width:68ch}
.steps{display:flex;flex-direction:column;gap:10px}.step{display:grid;grid-template-columns:90px 1fr;gap:14px}.step .w{font-weight:650;color:var(--t3);font-size:13px}.step p{margin:2px 0 0;color:var(--t2)}

/* decision bar */
.bar{position:fixed;left:320px;right:0;bottom:0;padding:14px 40px 18px;background:linear-gradient(transparent,var(--bg) 26%);display:flex;gap:10px;align-items:flex-end}
.bar textarea{flex:1;max-width:560px;min-height:46px;max-height:140px;resize:vertical;border:1px solid var(--line2);border-radius:12px;padding:11px 14px;background:var(--panel);box-shadow:0 10px 24px -18px rgba(60,40,20,.5)}
.btn{border-radius:11px;padding:11px 18px;font-weight:650;border:1px solid var(--line2);background:var(--panel);color:var(--ink)}.btn:hover{border-color:#cfc6b8}
.btn.no{color:var(--bad)}.btn.go{background:var(--ink);border-color:var(--ink);color:#fff}.btn.go:hover{background:#000}.btn:disabled{opacity:.5;cursor:default}

/* reports */
.reports{padding:30px 40px;max-width:820px}.rep{background:var(--panel);border-radius:14px;box-shadow:0 0 0 1px var(--line);padding:16px 18px;margin-bottom:12px;display:flex;gap:16px;align-items:flex-start}
.rep .grow{flex:1}.rep b{font-weight:650}.rep p{margin:4px 0 0}.rep small{color:var(--t3)}

/* sign in */
.gate{min-height:100vh;display:grid;place-items:center;padding:20px}.gate-card{width:min(400px,100%);background:var(--panel);border-radius:22px;box-shadow:0 0 0 1px var(--line),0 40px 60px -40px rgba(60,40,20,.5);padding:34px 30px;text-align:center}
.gate-card .tuca{width:56px;height:56px;margin:0 auto 14px}.gate-card h1{font-size:28px;margin:0}.gate-card p{color:var(--t2);margin:8px 0 22px}
.field{width:100%;border:1px solid var(--line2);border-radius:12px;padding:12px 14px;background:#fff;font-size:15px}.field:focus,.bar textarea:focus{outline:2px solid #1D1A1620;border-color:var(--ink)}
.code{letter-spacing:.5em;text-align:center;font:650 22px/1 var(--ui)}.gate-card .btn{width:100%;margin-top:10px}
.toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:var(--ink);color:#fff;border-radius:12px;padding:10px 16px;font-weight:600;box-shadow:0 14px 30px -12px rgba(0,0,0,.4);opacity:0;transition:opacity .2s;pointer-events:none;z-index:20}.toast.on{opacity:1}
.err{color:var(--bad);min-height:20px;font-size:13.5px;margin-top:10px}
@media (max-width:860px){.split{grid-template-columns:1fr}.list{border-right:0;border-bottom:1px solid var(--line)}.bar{left:0;padding:12px 16px}.detail,.reports{padding:22px 16px 140px}.preview{grid-template-columns:1fr}}
</style></head><body>
<div id="app"></div><div class="toast" id="toast"></div>
<script>
const TUCA = ${JSON.stringify(TUCA)}
const $ = (s, r = document) => r.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
let token = localStorage.getItem('loja-token') || ''
let me = null, queue = { versions: [], reports: [] }, tab = 'fila', current = null, step = 'email', email = ''
const toast = (t) => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2600) }
async function api(path, body) {
  const r = await fetch((['codigo', 'entrar', 'sair', 'eu'].includes(path) ? '/api/conta/' : '/api/loja/') + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.error || 'Algo deu errado (' + r.status + ').'), { status: r.status })
  return j
}
const SERVICE = { email: 'E-mail', calendar: 'Agenda', files: 'Arquivos', sheets: 'Planilhas', code: 'GitHub ou GitLab', vulnerabilities: 'Falhas de segurança' }
const CATEGORY = { geral: 'Geral', contabilidade: 'Contabilidade', advocacia: 'Advocacia', loja: 'Loja', imobiliaria: 'Imobiliária', marketing: 'Marketing', vendas: 'Vendas', atendimento: 'Atendimento', financas: 'Finanças', operacao: 'Operação', dev: 'Desenvolvimento', pessoal: 'Pessoal' }
const DAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
function when(s) {
  if (!s) return ''
  const at = (s.times && s.times.length ? s.times : [s.time]).filter(Boolean).join(', ')
  if (s.date) return s.date.split('-').reverse().join('/') + ' às ' + at
  if (s.monthDay) return 'dia ' + s.monthDay + ' de cada mês, ' + at
  const d = (s.days || []).slice().sort()
  const days = d.length === 7 ? 'todo dia' : d.join() === '1,2,3,4,5' ? 'seg a sex' : d.map((x) => DAYS[x]).join(', ')
  return days + ' · ' + at
}
const face = (color, size) => '<span class="face c-' + esc(color || 'teal') + '" style="width:' + size + 'px;height:' + size + 'px"><i></i></span>'
const ago = (iso) => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 60 ? 'há ' + Math.max(1, m) + ' min' : m < 1440 ? 'há ' + Math.round(m / 60) + ' h' : 'há ' + Math.round(m / 1440) + ' d' }
const severe = (v) => (v.flags || []).filter((f) => ['secret', 'hidden', 'risky', 'official'].includes(f.kind))

function gate() {
  return '<div class="gate"><div class="gate-card">' + TUCA.replace('<svg', '<svg class="tuca"') + '<h1>Revisão da Loja</h1>'
    + (step === 'email'
      ? '<p>Entre com o seu e-mail. Mandamos um código de 6 dígitos.</p><input class="field" id="email" type="email" placeholder="voce@exemplo.com" value="' + esc(email) + '" autofocus><button class="btn go" id="send">Mandar código</button>'
      : '<p>Mandamos um código pra <b>' + esc(email) + '</b>.</p><input class="field code" id="code" inputmode="numeric" maxlength="6" placeholder="000000" autofocus><button class="btn go" id="enter">Entrar</button><button class="link" id="back" style="margin-top:12px">Usar outro e-mail</button>')
    + '<div class="err" id="err"></div></div></div>'
}
function topbar() {
  return '<header class="top"><div class="brand">' + TUCA.replace('<svg', '<svg class="tuca"') + 'Loja <span>· revisão</span></div>'
    + '<div class="tabs" role="tablist"><button class="tab" role="tab" data-tab="fila" aria-selected="' + (tab === 'fila') + '">Na fila <span class="count">' + queue.versions.length + '</span></button>'
    + '<button class="tab" role="tab" data-tab="denuncias" aria-selected="' + (tab === 'denuncias') + '">Denúncias <span class="count">' + queue.reports.length + '</span></button></div>'
    + '<div class="who">' + esc(me?.email || '') + '<button class="link" id="out">Sair</button></div></header>'
}
function listItem(v) {
  const d = v.data || {}, bad = severe(v).length, warn = (v.flags || []).length
  return '<button class="li" data-pick="' + v.id + '" aria-current="' + (current === v.id) + '"><span class="chip-sq t-' + esc(d.tint || 'graphite') + '" style="background:var(--g)">' + face(d.agents?.[0]?.color, 26) + '</span>'
    + '<span style="min-width:0"><b>' + (v.item?.official ? '<span class="badge off">Oficial</span> ' : '') + esc(d.title) + '</b><small>' + esc(v.item?.owner?.name || 'sem nome') + ' · ' + (v.item?.kind === 'team' ? 'time' : 'agente') + ' · ' + ago(v.created_at) + '</small></span>'
    + (bad ? '<span class="dot" title="Avisos graves"></span>' : warn ? '<span class="dot warn" title="Avisos"></span>' : '<span></span>') + '</button>'
}
function card(v) {
  const d = v.data || {}, agents = d.agents || []
  return '<div class="lj-card t-' + esc(d.tint || 'graphite') + '"><div class="cover"><div><div class="eb">' + esc(CATEGORY[v.category] || v.category) + '</div><div class="tt">' + esc(d.title) + '</div></div>'
    + '<div class="lineup">' + agents.slice(0, 5).map((a, i) => '<figure style="margin-bottom:' + (i % 2 ? 10 : 0) + 'px">' + face(a.color, agents.length > 2 ? 40 : 52) + '<figcaption>' + esc(a.name) + '</figcaption></figure>').join('') + '</div></div>'
    + '<div class="card-body"><b>' + esc(d.headline) + '</b><p>' + esc(d.pitch) + '</p><div class="meta">' + (v.item?.official ? '<span class="badge off">Oficial</span>por Tucano' : '<span class="badge comm">Comunidade</span>por ' + esc(v.item?.owner?.name || '—')) + ' · Gratuito</div></div></div>'
}
function attention(v) {
  const bad = severe(v), info = (v.flags || []).filter((f) => !bad.includes(f))
  return (bad.length
    ? '<div class="alert bad"><span class="ic">⚠️</span><div><b>Antes de aprovar, confira</b><ul>' + bad.map((f) => '<li>' + esc(f.text) + '</li>').join('') + '</ul></div></div>'
    : '<div class="alert ok"><span class="ic">✓</span><div><b>A conferência automática não achou nada grave.</b>Leia as instruções mesmo assim: é o que o agente vai seguir.</div></div>')
    + (info.length ? '<div class="info">' + info.map((f) => '<span class="pill">' + esc(f.text) + '</span>').join('') + '</div>' : '')
}
function agent(a, i) {
  return '<div class="agent"><div class="agent-h">' + face(a.color, 46) + '<div><b>' + esc(a.name) + '</b><small>@' + esc(a.handle) + ' · ' + esc(a.role) + (a.computer ? ' · com computador Linux' : '') + (a.web === false ? ' · sem web' : '') + '</small></div></div>'
    + '<p class="does">' + esc(a.does) + '</p>' + (a.keeps ? '<span class="keeps' + (a.asks ? ' asks' : '') + '">' + esc(a.keeps) + '</span>' : '')
    + (() => { const long = String(a.instructions || '').split('\\n').length > 12 || String(a.instructions || '').length > 900; return '<div class="label">Instruções</div><div class="instr' + (long ? ' long' : '') + '" id="in' + i + '">' + esc(a.instructions) + '</div>' + (long ? '<button class="link more" data-more="in' + i + '">Ver tudo</button>' : '') })()
    + (a.routines?.length ? '<div class="label">Rotinas · chegam desligadas</div>' + a.routines.map((r) => '<div class="rt"><span class="when">' + esc(when(r.schedule)) + '</span><div><b>' + esc(r.name) + '</b><p>' + esc(r.prompt) + '</p></div></div>').join('') : '')
    + (a.needs?.length ? '<div class="label">Usa</div><div class="uses">' + a.needs.map((n) => '<div class="use"><b>' + esc(SERVICE[n.service] || n.service) + ' · ' + (n.level === 'read_write' ? 'lê e escreve' : 'só lê') + '</b>' + (n.why ? '<small>' + esc(n.why) + '</small>' : '') + '</div>').join('') + '</div>' : '')
    + (a.tasks?.length ? '<div class="label">Pra testar no primeiro dia</div><ul class="tasks">' + a.tasks.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul>' : '')
    + '</div>'
}
function detail(v) {
  if (!v) return '<div class="empty">' + TUCA.replace('<svg', '<svg class="tuca"') + '<h3>Fila vazia</h3><p>Nada esperando revisão. Quando alguém publicar, aparece aqui e chega um e-mail.</p></div>'
  const d = v.data || {}
  return '<article class="detail"><div class="eyebrow">' + (v.item?.kind === 'team' ? 'Time' : 'Agente') + ' · versão ' + v.version + ' · ' + (v.lang === 'en' ? 'inglês' : 'português') + ' · ' + esc(CATEGORY[v.category] || v.category) + '</div>'
    + '<h1>' + esc(d.title) + '</h1><p class="by">Por <b>' + esc(v.item?.owner?.name || 'sem nome') + '</b> · ' + esc(v.item?.owner?.email || '') + ' · enviado ' + ago(v.created_at) + ' · tucano.sh/loja/' + esc(v.item?.slug) + '</p>'
    + '<div class="sec"><h2>Como vai aparecer na Loja</h2><div class="preview">' + card(v) + '<div class="note-side"><p>' + (v.item?.official
      ? 'Item <b>oficial</b>: aparece como do Tucano, as rotinas podem chegar ligadas e os agentes usam o <b>computador de quem adicionar</b>, como a pessoa. Aprove só o que você mesmo fez e leu.'
      : 'Itens da comunidade aparecem com o selo <b>Comunidade</b> e o nome do autor. As rotinas chegam desligadas pra quem adiciona, com um clique pra ligar.') + '</p></div></div></div>'
    + '<div class="sec"><h2>Conferência</h2>' + attention(v) + '</div>'
    + '<div class="sec"><h2>Sobre</h2><p class="about">' + esc(d.about) + '</p></div>'
    + '<div class="sec"><h2>' + ((d.agents || []).length > 1 ? 'Os agentes' : 'O agente') + '</h2>' + (d.agents || []).map(agent).join('') + '</div>'
    + (d.steps?.length ? '<div class="sec"><h2>Como o trabalho anda</h2><div class="steps">' + d.steps.map((s, i) => '<div class="step"><span class="w">' + esc(s.when || 'Passo ' + (i + 1)) + '</span><div><b>' + esc(s.title) + '</b><p>' + esc(s.text) + '</p></div></div>').join('') + '</div></div>' : '')
    + '</article><div class="bar"><textarea id="note" placeholder="Nota pro autor: obrigatória pra recusar, opcional pra aprovar"></textarea><button class="btn no" id="reject">Recusar</button><button class="btn go" id="approve">Aprovar e publicar</button></div>'
}
function reports() {
  return '<section class="reports">' + (queue.reports.map((r) => '<div class="rep"><div class="grow"><b>' + esc(r.item?.slug) + '</b><p>' + esc(r.reason) + '</p><small>' + ago(r.created_at) + '</small></div><button class="btn no" data-out="' + esc(r.item?.slug) + '">Tirar da Loja</button></div>').join('')
    || '<div class="empty">' + TUCA.replace('<svg', '<svg class="tuca"') + '<h3>Nenhuma denúncia</h3><p>Quando alguém denunciar um item, aparece aqui e chega um e-mail.</p></div>') + '</section>'
}
function render() {
  const app = $('#app')
  if (!me) { app.innerHTML = gate(); return }
  const v = queue.versions.find((x) => x.id === current) || null
  app.innerHTML = topbar() + (tab === 'fila' ? '<div class="split"><nav class="list">' + (queue.versions.map(listItem).join('') || '<p class="eyebrow" style="padding:10px">Nada na fila</p>') + '</nav>' + detail(v) + '</div>' : reports())
}
async function load() {
  try {
    if (!token) { me = null; return render() }
    me = (await api('eu')).account
    queue = await api('fila')
    if (!queue.versions.some((v) => v.id === current)) current = queue.versions[0]?.id || null
    render()
  } catch (e) {
    if (e.status === 401 || e.status === 404) { if (token && e.status === 404) toast('Esse e-mail não revisa a Loja.'); token = ''; localStorage.removeItem('loja-token'); me = null; render() }
    else toast(e.message)
  }
}
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button'); if (!b) return
  const err = (t) => { const e = $('#err'); if (e) e.textContent = t }
  try {
    if (b.id === 'send') { email = $('#email').value.trim(); await api('codigo', { email }); step = 'code'; render() }
    else if (b.id === 'back') { step = 'email'; render() }
    else if (b.id === 'enter') { const r = await api('entrar', { email, code: $('#code').value }); token = r.token; localStorage.setItem('loja-token', token); step = 'email'; load() }
    else if (b.id === 'out') { await api('sair', {}).catch(() => {}); token = ''; localStorage.removeItem('loja-token'); me = null; render() }
    else if (b.dataset.tab) { tab = b.dataset.tab; render() }
    else if (b.dataset.pick) { current = b.dataset.pick; render(); window.scrollTo(0, 0) }
    else if (b.dataset.more) { $('#' + b.dataset.more).classList.add('open'); b.remove() }
    else if (b.id === 'approve' || b.id === 'reject') {
      const note = $('#note').value.trim(), approve = b.id === 'approve'
      if (!approve && !note) { $('#note').focus(); return toast('Escreva o motivo: ele vai por e-mail pro autor.') }
      b.disabled = true
      await api('revisar', { version: current, approve, note })
      toast(approve ? 'Aprovado: já está na Loja.' : 'Recusado: o autor recebe a nota por e-mail.'); current = null; load()
    } else if (b.dataset.out) {
      if (!confirm('Tirar "' + b.dataset.out + '" da Loja?')) return
      await api('retirar', { slug: b.dataset.out }); toast('Tirado da Loja.'); load()
    }
  } catch (e) { if (!me) err(e.message); else toast(e.message); b.disabled = false }
})
document.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !me) { const b = $('#send') || $('#enter'); if (b) b.click() } })
load()
</script></body></html>`
