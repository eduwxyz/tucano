# How to build a mini-app that feels like Tucano

The page runs inside Tucano, under your reply and full screen. It should look like part of the app: warm neutrals, one accent, calm, dense but airy. Someone should understand where things stand in three seconds and act in one click. A plain title + table is the floor, not the goal: show the shape of the data (numbers, a chart, status at a glance) and put the action next to what it acts on.

## The shape of an app

Pick the one that fits the job:
- **Dashboard**: one context line, 2–4 numbers (with how they changed), then always a chart that shows the shape the numbers can't (over time, by status, by person), then the list to work on.
- **Work queue** (many items to decide): a count and filters on top, a list where every row has its own action, and a button for the whole batch when it makes sense.
- **Comparison**: options as cards side by side, the same rows of facts in each, the best value of each row highlighted, one "choose" button per card.
- **Simulator** (numbers to change): inputs on the left (sliders, fields), the result big on the right, recalculated as they move.
- **Board**: columns by status, cards that move between them (with a menu, or drag and drop).
- **Tracker** (a list the app keeps: to-dos, deadlines, a checklist per client, leads, stock): a count on top, a field to add, rows to tick or edit, filters. Its items live in the app's own data (below).

Always:
- Don't repeat the app's title: Tucano shows it above the page. Start with a muted line of context ("19 abertas · 4 urgentes").
- Don't add a refresh button: Tucano has one above the page.
- In the chat the page shows up to about 500px tall and scrolls inside after that, so the most important things go on top.
- Write every visible word in the person's language. The example below is in Portuguese.
- Links work as plain `<a href="https://…">`: Tucano shows the address and opens it in the person's browser if they agree (`await tucano.open(url)` does the same from code and resolves `true` or `false`). Use them to send the person to the item in its service. The page itself never goes anywhere: changing `location` or opening windows is blocked.

## Look

- Colors only through the kit's variables, never fixed hex: the page follows Tucano's light and dark themes. `--t-text` (and `-2`, `-3` for secondary), `--t-bg`, `--t-panel`, `--t-soft`, `--t-border`, `--t-border-strong`, `--t-accent`, `--t-ok`, `--t-warn`, `--t-danger`, each status with a `-soft` background. The one exception is generated avatar colors (hsl, as in the example).
- Color means something: accent for what's current or selected, ok/warn/danger only for status. Everything else is neutral.
- Text: 12.5px labels in `--t-text-3`, 14px body, 22px for the numbers that matter, `font-variant-numeric: tabular-nums` on any number in a column.
- Space: 16px between sections, 12px inside them; `var(--t-radius)` corners; no shadows except a hairline on a raised element. Don't nest cards.
- Icons: small inline SVGs, 16px, `stroke="currentColor"`, stroke-width 1.75, no fill.
- The kit already styles `h1`–`h3`, `p`, inputs, selects, checkboxes and sliders, and has these classes: `t-card`, `t-grid` (responsive columns), `t-stack`, `t-row`, `t-grow`, `t-kpi` (`t-kpi__label`, `t-kpi__value`), `t-btn` (`--primary`, `--sm`), `t-pills` + `t-pill[aria-pressed]`, `t-table` (`th`, `td`, `tr.is-selected`), `t-num`, `t-scroll`, `t-badge` (`--ok`, `--warn`, `--danger`, `--accent`), `t-bar > span`, `t-muted`, `t-small`, `t-ok`, `t-warn`, `t-danger`, `t-empty`, `t-error`, `t-loading`, `t-input`. Use them, and add your own CSS for the rest, like the example does.
- It has to work at 360px wide: grids with `auto-fit`, tables inside `t-scroll`, toolbars that wrap.

## Data

- Fetch when the page opens with `await tucano.call(name, args)`. Run independent calls together with `Promise.all`.
- While it loads, show skeletons shaped like what's coming, not a blank page.
- A tool answers with its JSON, or with its text when it isn't JSON. The list can sit under a key (`items`, `nodes`, `data`…): read it defensively, by the shape you saw when you called the tool yourself.
- If the call fails, say what failed in plain words, with a "Tentar de novo" button. If there's nothing, show an empty state that says so ("Nada atrasado 🎉"), not an empty table.
- Format for people: `Intl.NumberFormat` for money and numbers, `Intl.DateTimeFormat` for dates, `Intl.RelativeTimeFormat` for "há 3 dias".
- Put the connector's text into the page with `textContent` (or the `h()` helper below), never `innerHTML`. Only numbers and your own labels go into SVG strings.
- More than about 200 rows: show the first ones and a "Mostrar mais".

## Keeping its own data

The app can keep data of its own in Tucano: records by id, the same for everyone who sees the app (only the person when it was made in their conversation; the whole channel when it was made in a channel). Use it for anything the person types or ticks: it survives closing the app, new versions of the page, and other people's changes. Never use `localStorage` or cookies: the page has no origin, they throw.

- `await tucano.data.list()` → `[{ id, value, by, at }]`, oldest first (`by` is who set it last, by name).
- `await tucano.data.put(id, value)` sets one record (any JSON, up to 32 KB); it keeps its place in the list. `await tucano.data.remove(id)` takes it out. No confirmation: it's the app's own, it goes nowhere.
- `tucano.data.onChange((change) => …)` hears every change, by anyone (this page too): `{ op: 'put', id, value, by, at }` or `{ op: 'remove', id, at }`. Apply it to your state by id, so two people looking at the same list see each other's ticks.
- One record per item (`'t-' + Date.now()` as a new id), never the whole list in one record: two people changing different items must not overwrite each other.
- Show who did what when it matters in a shared list ("Ana marcou há 5 min", from `by` and `at`).
- `tucano.summary('4 pra fazer · 1 pra hoje')` sets the line Tucano shows of the app on its card, the apps list and Leve's Home. Update it whenever the count changes.
- The agent can set records from the chat too (`edit_app_data`), so "põe na lista ligar pro contador" works without opening the app.

## Asking the agent

`tucano.ask('Confere o estoque de puxadores e me diz o que falta')` opens the app's conversation with that request written for the person to send (addressed to you in a channel), with the app's name under it. Nothing reaches the agent until they send it. Put it on items where the agent can help ("Pedir pro Compras"), and write the request in the person's words, with what the item says.

## When not to make an app

A quick answer, one decision, or a draft to review is text. Work for an agent to do later goes on the board (Quadro), not in an app. Don't remake what Tucano already has (approvals, routines, documents).

## Writing

- Anything that writes asks the person in Tucano's own window first. `tucano.call` resolves once it ran, and rejects with an Error if they said no or the tool failed.
- Write only after a click, never when the page opens.
- On click: disable the button and dim the row while it waits. On success, update the item where it is (no reload) and show a short toast. On an error, put it back as it was and show the message in the toast. Never use `alert()`.
- For a batch, start all the calls together and wait with `Promise.allSettled`: Tucano groups them in a single confirmation ("Confirmar os N").

## Example

A complete app (an orders dashboard with a work queue) to start from: the pieces you'll reuse are its CSS, `h()`, `svg()`, the formatters, `bars()`, `spark()`, `avatar()`, `skeleton()` and `toast()`. Change everything that's about orders.

```html
<!doctype html>
<html lang="pt-BR">
<head>
<style>
.app{display:flex;flex-direction:column;gap:16px}
.kpis{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(160px,1fr))}
.kpi .t-kpi__value{display:flex;align-items:baseline;gap:8px}
.delta{font-size:12px;font-weight:600}.delta.up{color:var(--t-ok)}.delta.down{color:var(--t-danger)}
.spark{display:block;width:100%;height:30px;margin-top:8px}
.spark .line{fill:none;stroke:var(--t-accent);stroke-width:1.75;vector-effect:non-scaling-stroke}
.spark .area{fill:var(--t-accent-soft)}
.chart{display:block}
.chart .bar{fill:var(--t-border-strong)}.chart .bar.now{fill:var(--t-accent)}
.chart text{font-size:11px;fill:var(--t-text-3);font-variant-numeric:tabular-nums}
.chart .val{fill:var(--t-text-2);font-weight:600}
.toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.seg{display:inline-flex;background:var(--t-soft);border-radius:9px;padding:3px;gap:2px}
.seg button{font:inherit;font-size:12.5px;font-weight:600;border:0;background:none;color:var(--t-text-2);padding:5px 10px;border-radius:7px;cursor:pointer}
.seg button[aria-pressed=true]{background:var(--t-panel);color:var(--t-text);box-shadow:0 0 0 1px var(--t-border)}
.seg .n{color:var(--t-text-3);font-weight:500;margin-left:4px}
.search{flex:1;min-width:180px}
.who{display:flex;align-items:center;gap:10px;min-width:0}
.who span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.avatar{width:26px;height:26px;border-radius:50%;display:grid;place-items:center;font-size:11px;font-weight:700;color:#fff;flex:none}
.status{display:inline-flex;align-items:center;gap:6px;font-size:13px;white-space:nowrap}
.status::before{content:'';width:7px;height:7px;border-radius:50%;background:currentColor}
.status.paid{color:var(--t-accent)}.status.late{color:var(--t-danger)}.status.shipped{color:var(--t-ok)}
.id{font-weight:600}.when{display:block;font-size:12px;color:var(--t-text-3)}
.t-table td:last-child{text-align:right;white-space:nowrap}
tr.busy{opacity:.5}
.skel{height:14px;border-radius:6px;background:linear-gradient(90deg,var(--t-soft),var(--t-border),var(--t-soft));background-size:200% 100%;animation:skel 1.2s ease-in-out infinite}
@keyframes skel{to{background-position:-200% 0}}
.toast{position:fixed;left:50%;bottom:16px;transform:translate(-50%,8px);opacity:0;pointer-events:none;background:var(--t-text);color:var(--t-bg);font-size:13px;font-weight:600;padding:8px 14px;border-radius:9px;transition:opacity .2s,transform .2s}
.toast.show{opacity:1;transform:translate(-50%,0)}
:focus-visible{outline:2px solid var(--t-accent);outline-offset:2px}
@media (prefers-reduced-motion:reduce){.skel{animation:none}.toast{transition:none}}
</style>
</head>
<body>
<div class="app">
  <p class="t-muted" id="summary">Buscando os pedidos…</p>
  <div class="kpis" id="kpis"></div>
  <section class="t-card">
    <div class="t-row"><h3 class="t-grow" style="margin:0">Pedidos por dia</h3><span class="t-small">últimos 14 dias</span></div>
    <div id="chart"></div>
  </section>
  <section class="t-stack">
    <div class="toolbar">
      <div class="seg" id="seg" role="group" aria-label="Filtro"></div>
      <input class="t-input search" id="q" type="search" placeholder="Buscar cliente ou pedido">
      <button class="t-btn t-btn--primary" id="shipAll" hidden></button>
    </div>
    <div class="t-card" style="padding:0"><div class="t-scroll"><table class="t-table">
      <thead><tr><th>Pedido</th><th>Cliente</th><th>Status</th><th class="t-num">Total</th><th></th></tr></thead>
      <tbody id="rows"></tbody>
    </table></div></div>
  </section>
</div>
<div class="toast" id="toast" role="status"></div>
<script>
// Pieces to reuse.
const $ = (s) => document.querySelector(s)
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else if (k === 'class') e.className = v
    else e.setAttribute(k, v === true ? '' : v)
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : String(c))
  return e
}
const svg = (markup) => { const t = document.createElement('template'); t.innerHTML = markup.trim(); return t.content.firstChild }
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const short = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' })
const rel = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' })
function ago(when) {
  const s = (new Date(when) - Date.now()) / 1000
  for (const [unit, n] of [['day', 86400], ['hour', 3600], ['minute', 60]]) if (Math.abs(s) >= n) return rel.format(Math.round(s / n), unit)
  return 'agora'
}
const listOf = (r, ...keys) => (Array.isArray(r) ? r : keys.map((k) => r && r[k]).find(Array.isArray) || [])
function avatar(name) {
  const hue = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7)
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')
  return h('span', { class: 'avatar', style: `background:hsl(${hue} 42% 46%)` }, initials)
}
// A bar chart: values over labels, the last bar (today) in the accent. Drawn at the width it has
// (so text never scales), and drawn again when that changes.
function bars(values, labels, W) {
  const H = 140, base = H - 20, gap = 6, max = Math.max(1, ...values)
  const bw = (W - gap * (values.length - 1)) / values.length
  return svg(`<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">${values.map((v, i) => {
    const bh = Math.max(2, (v / max) * (base - 18)), x = i * (bw + gap), y = base - bh, now = i === values.length - 1
    return `<rect class="bar${now ? ' now' : ''}" x="${x}" y="${y}" width="${bw}" height="${bh}" rx="3"><title>${labels[i]}: ${v}</title></rect>`
      + (v === max || now ? `<text class="val" x="${x + bw / 2}" y="${y - 5}" text-anchor="middle">${v}</text>` : '')
      + (i % 2 === (values.length - 1) % 2 ? `<text x="${now ? x + bw : x + bw / 2}" y="${H - 4}" text-anchor="${now ? 'end' : 'middle'}">${labels[i]}</text>` : '')
  }).join('')}</svg>`)
}
// A sparkline for a number's recent trend.
function spark(values) {
  const max = Math.max(1, ...values), step = 100 / Math.max(1, values.length - 1)
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(28 - (v / max) * 24).toFixed(1)}`).join(' ')
  return svg(`<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none"><polygon class="area" points="0,30 ${pts} 100,30"/><polyline class="line" points="${pts}"/></svg>`)
}
const skeleton = (w = '60%') => h('div', { class: 'skel', style: `width:${w}` })
let toastTimer
function toast(text) {
  const t = $('#toast')
  t.textContent = text
  t.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600)
}

// This app.
const STATUS = { paid: 'A enviar', late: 'Atrasado', shipped: 'Enviado' }
const FILTERS = [['open', 'A enviar', (o) => o.status !== 'shipped'], ['late', 'Atrasados', (o) => o.status === 'late'], ['all', 'Todos', () => true]]
const state = { orders: [], filter: 'open', q: '', busy: new Set(), chart: null }
const DAY = 86400000
const daysAgo = (o) => Math.floor((Date.now() - new Date(o.created_at)) / DAY)

function loading() {
  $('#kpis').replaceChildren(...[0, 1, 2, 3].map(() => h('div', { class: 't-card t-stack' }, skeleton('50%'), skeleton('70%'))))
  $('#chart').replaceChildren(h('div', { style: 'height:120px' }))
  $('#rows').replaceChildren(...[0, 1, 2, 3, 4].map(() => h('tr', {}, ...[30, 60, 40, 30, 20].map((w) => h('td', {}, skeleton(w + '%'))))))
}

async function load() {
  loading()
  try {
    const r = await tucano.call('loja__list_orders', { since_days: 28 })
    state.orders = listOf(r, 'orders', 'items', 'data').map((o) => ({ ...o, total: Number(o.total) || 0 }))
    renderTop()
    renderList()
  } catch (e) {
    $('#summary').replaceChildren(h('span', { class: 't-error', style: 'display:inline-flex;gap:10px;align-items:center' }, 'Não deu pra buscar os pedidos: ' + e.message, h('button', { class: 't-btn t-btn--sm', onclick: load }, 'Tentar de novo')))
  }
}

function renderTop() {
  const o = state.orders
  const week = o.filter((x) => daysAgo(x) < 7), before = o.filter((x) => daysAgo(x) >= 7 && daysAgo(x) < 14)
  const daily = Array.from({ length: 14 }, (_, i) => o.filter((x) => daysAgo(x) === 13 - i).length)
  const labels = Array.from({ length: 14 }, (_, i) => short.format(Date.now() - (13 - i) * DAY))
  const revenue = week.reduce((s, x) => s + x.total, 0), prev = before.reduce((s, x) => s + x.total, 0)
  const toShip = o.filter((x) => x.status !== 'shipped'), late = o.filter((x) => x.status === 'late')
  const delta = (now, then) => {
    if (!then) return null
    const p = Math.round(((now - then) / then) * 100)
    return h('span', { class: 'delta ' + (p >= 0 ? 'up' : 'down') }, (p >= 0 ? '▲ ' : '▼ ') + Math.abs(p) + '%')
  }
  const kpi = (label, value, extra, trend) => h('div', { class: 't-card kpi' }, h('div', { class: 't-kpi' }, h('span', { class: 't-kpi__label' }, label), h('span', { class: 't-kpi__value' }, value, extra)), trend)
  $('#summary').textContent = `${toShip.length} pedidos a enviar · ${late.length} atrasados`
  $('#kpis').replaceChildren(
    kpi('Pedidos na semana', week.length, delta(week.length, before.length), spark(daily)),
    kpi('Faturamento na semana', money.format(revenue), delta(revenue, prev)),
    kpi('A enviar', toShip.length, late.length ? h('span', { class: 't-badge t-badge--danger' }, late.length + ' atrasados') : null),
    kpi('Ticket médio', money.format(week.length ? revenue / week.length : 0))
  )
  state.chart = [daily, labels]
  drawChart()
}
const drawChart = () => state.chart && $('#chart').replaceChildren(bars(...state.chart, $('#chart').clientWidth))

function renderList() {
  const [, , test] = FILTERS.find(([k]) => k === state.filter)
  const q = state.q.trim().toLowerCase()
  const shown = state.orders.filter(test).filter((o) => !q || String(o.id).toLowerCase().includes(q) || o.customer.toLowerCase().includes(q))
  $('#seg').replaceChildren(...FILTERS.map(([k, label, t]) => h('button', { 'aria-pressed': String(state.filter === k), onclick: () => { state.filter = k; renderList() } }, label, h('span', { class: 'n' }, state.orders.filter(t).length))))
  const late = state.orders.filter((o) => o.status === 'late' && !state.busy.has(o.id))
  const all = $('#shipAll')
  all.hidden = late.length < 2
  all.textContent = `Enviar os ${late.length} atrasados`
  all.onclick = () => ship(late.map((o) => o.id))
  if (!shown.length) {
    $('#rows').replaceChildren(h('tr', {}, h('td', { colspan: 5 }, h('div', { class: 't-empty' }, q ? 'Nenhum pedido com “' + state.q + '”.' : 'Nada pendente por aqui 🎉'))))
    return
  }
  $('#rows').replaceChildren(...shown.map((o) => h('tr', { class: state.busy.has(o.id) ? 'busy' : null },
    h('td', {}, h('span', { class: 'id' }, '#' + o.id), h('span', { class: 'when' }, ago(o.created_at))),
    h('td', {}, h('div', { class: 'who' }, avatar(o.customer), h('span', {}, o.customer))),
    h('td', {}, h('span', { class: 'status ' + o.status }, STATUS[o.status] || o.status)),
    h('td', { class: 't-num' }, money.format(o.total)),
    h('td', {}, o.status !== 'shipped' && h('button', { class: 't-btn t-btn--sm', disabled: state.busy.has(o.id), onclick: () => ship([o.id]) }, 'Marcar enviado'))
  )))
}

// Writing: Tucano asks the person first; several at once go in one confirmation.
async function ship(ids) {
  ids.forEach((id) => state.busy.add(id))
  renderList()
  const results = await Promise.allSettled(ids.map((id) => tucano.call('loja__mark_shipped', { order_id: id })))
  let done = 0, error
  results.forEach((r, i) => {
    state.busy.delete(ids[i])
    if (r.status === 'fulfilled') { state.orders.find((o) => o.id === ids[i]).status = 'shipped'; done++ }
    else error = r.reason
  })
  renderTop()
  renderList()
  toast(done ? (done === 1 ? 'Pedido marcado como enviado' : done + ' pedidos marcados como enviados') : error.message)
}

addEventListener('resize', drawChart)
$('#q').addEventListener('input', (e) => { state.q = e.target.value; renderList() })
load()
</script>
</body>
</html>
```
