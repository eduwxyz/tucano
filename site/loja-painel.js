// The owner's review page for the Loja, at /api/loja/painel (served by the worker, not built: it is a
// tool, not a page for search engines). It signs in with the same email code as the app and keeps the
// token in this browser only; the queue and the decisions go through /api/loja/fila and /revisar, which
// answer only the emails in LOJA_ADMINS.

export const PAINEL = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Loja · revisão</title>
<style>
:root{--bg:#F6F2EC;--card:#FFFDF9;--ink:#1D1A16;--mute:#70685D;--line:#E8E3DA;--accent:#E2541B;--ok:#17803F;--warn:#8A5A07;--bad:#B83232}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 -apple-system,Inter,system-ui,sans-serif}
main{max-width:920px;margin:0 auto;padding:32px 16px 80px}h1{font-size:26px;margin:0 0 4px;letter-spacing:-.02em}h2{font-size:18px;margin:28px 0 10px}
.mute{color:var(--mute)}.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px 20px;margin:12px 0}
input,textarea{font:inherit;border:1px solid #D9D2C6;border-radius:9px;padding:9px 11px;background:#fff;width:100%}textarea{min-height:70px}
button{font:inherit;font-weight:600;border-radius:9px;padding:8px 14px;border:1px solid #D9D2C6;background:#fff;cursor:pointer}
button.go{background:var(--ink);color:#fff;border-color:var(--ink)}button.no{color:var(--bad)}.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.flag{display:inline-block;font-size:13px;font-weight:600;border-radius:7px;padding:2px 8px;margin:2px 4px 2px 0;background:#F3E9D6;color:var(--warn)}
.flag.secret,.flag.hidden,.flag.risky{background:#F8E1E1;color:var(--bad)}pre{white-space:pre-wrap;background:#F6F2EC;border-radius:9px;padding:10px 12px;font:13px/1.5 ui-monospace,Menlo,monospace;margin:6px 0}
.agent{border-top:1px solid var(--line);margin-top:12px;padding-top:12px}.tag{font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--mute)}
#msg{min-height:22px}
</style></head><body><main>
<h1>Loja · revisão</h1><p class="mute">O que espera pra entrar na Loja do Tucano.</p>
<div id="msg" class="mute"></div>
<section id="login" class="card" hidden>
  <div class="row"><input id="email" type="email" placeholder="seu e-mail" style="flex:1"><button id="send">Mandar código</button></div>
  <div class="row" style="margin-top:8px"><input id="code" inputmode="numeric" maxlength="6" placeholder="código de 6 dígitos" style="flex:1"><button id="enter" class="go">Entrar</button></div>
</section>
<section id="queue" hidden></section>
<script>
const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
let token = localStorage.getItem('loja-token') || ''
const say = (t) => ($('#msg').textContent = t || '')
async function api(path, body) {
  const r = await fetch('/api/loja/' + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.error || 'erro ' + r.status), { status: r.status })
  return j
}
$('#send').onclick = async () => { try { await api('codigo', { email: $('#email').value }); say('Código mandado. Olhe o e-mail.') } catch (e) { say(e.message) } }
$('#enter').onclick = async () => { try { const r = await api('entrar', { email: $('#email').value, code: $('#code').value }); token = r.token; localStorage.setItem('loja-token', token); load() } catch (e) { say(e.message) } }
const schedule = (s) => esc(s?.kind === 'daily' ? 'todo dia ' + (s.time || '') : JSON.stringify(s))
function item(v) {
  const d = v.data || {}, it = v.item || {}, owner = it.owner || {}
  return '<div class="card" data-v="' + v.id + '">'
    + '<div class="tag">' + esc(it.kind === 'team' ? 'Time' : 'Agente') + ' · v' + v.version + ' · ' + esc(v.lang) + ' · ' + esc(v.category) + ' · ' + esc(it.slug) + '</div>'
    + '<h2 style="margin:4px 0">' + esc(d.title) + '</h2><p style="margin:0"><b>' + esc(d.headline) + '</b></p><p class="mute" style="margin:2px 0 8px">' + esc(d.pitch) + '</p>'
    + '<p class="mute" style="margin:0 0 8px">Por ' + esc(owner.name || '—') + ' &lt;' + esc(owner.email || '') + '&gt;</p>'
    + (v.flags || []).map((f) => '<span class="flag ' + esc(f.kind) + '">' + esc(f.text) + '</span>').join('')
    + '<p>' + esc(d.about) + '</p>'
    + (d.agents || []).map((a) => '<div class="agent"><b>' + esc(a.name) + '</b> <span class="mute">@' + esc(a.handle) + ' · ' + esc(a.role) + '</span><p style="margin:4px 0">' + esc(a.does) + '</p>'
      + '<div class="tag">Instruções</div><pre>' + esc(a.instructions) + '</pre>'
      + (a.routines?.length ? '<div class="tag">Rotinas</div>' + a.routines.map((r) => '<pre>' + esc(r.name) + ' · ' + schedule(r.schedule) + '\\n' + esc(r.prompt) + '</pre>').join('') : '')
      + (a.needs?.length ? '<div class="tag">Usa</div><p style="margin:4px 0">' + a.needs.map((n) => esc(n.service + ' (' + n.level + ')' + (n.why ? ': ' + n.why : ''))).join(' · ') + '</p>' : '')
      + (a.tasks?.length ? '<div class="tag">Pra testar</div><p style="margin:4px 0">' + a.tasks.map(esc).join(' · ') + '</p>' : '')
      + (a.computer ? '<p class="flag">Com computador Linux</p>' : '') + '</div>').join('')
    + '<div style="margin-top:14px"><textarea placeholder="Nota pro autor (obrigatória pra recusar; opcional pra aprovar)"></textarea>'
    + '<div class="row" style="margin-top:8px"><button class="go" data-ok>Aprovar</button><button class="no" data-no>Recusar</button></div></div></div>'
}
async function load() {
  try {
    const q = await api('fila')
    $('#login').hidden = true; $('#queue').hidden = false; say('')
    $('#queue').innerHTML = '<h2>Esperando revisão (' + q.versions.length + ')</h2>' + (q.versions.map(item).join('') || '<p class="mute">Nada na fila.</p>')
      + '<h2>Denúncias novas (' + q.reports.length + ')</h2>' + (q.reports.map((r) => '<div class="card"><b>' + esc(r.item?.slug) + '</b><p style="margin:4px 0">' + esc(r.reason) + '</p><span class="mute">' + esc(new Date(r.created_at).toLocaleString('pt-BR')) + '</span> <button data-out="' + esc(r.item?.slug) + '">Tirar da Loja</button></div>').join('') || '<p class="mute">Nenhuma.</p>')
  } catch (e) {
    if (e.status === 401 || e.status === 404) { $('#login').hidden = false; $('#queue').hidden = true; if (token) say('Entre com um e-mail de quem revisa.') }
    else say(e.message)
  }
}
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button'); if (!b) return
  const card = b.closest('[data-v]')
  try {
    if (b.hasAttribute('data-ok') || b.hasAttribute('data-no')) {
      const note = card.querySelector('textarea').value.trim()
      await api('revisar', { version: card.dataset.v, approve: b.hasAttribute('data-ok'), note })
      say(b.hasAttribute('data-ok') ? 'Aprovado: já entra no catálogo.' : 'Recusado: o autor recebe a nota por e-mail.'); load()
    } else if (b.dataset.out) {
      if (!confirm('Tirar "' + b.dataset.out + '" da Loja?')) return
      await api('retirar', { slug: b.dataset.out }); say('Tirado da Loja.'); load()
    }
  } catch (e) { say(e.message) }
})
load()
</script></main></body></html>`
