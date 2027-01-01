// The page scripts/usage-report.mjs writes: everything in one file, opened from the disk.
const css = `
:root{--bg:#f6f1e8;--card:#fffdf8;--ink:#1d1a16;--soft:#6d665c;--line:#e4dccd;--bar:#c94f12;--mark:#f3e3d2;color-scheme:light}
@media(prefers-color-scheme:dark){:root{--bg:#16140f;--card:#201d17;--ink:#f3ede2;--soft:#a79f91;--line:#36312a;--bar:#e0662a;--mark:#3b2a1d;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,sans-serif}
main{max-width:980px;margin:0 auto;padding:40px 20px 80px}h1{font-size:34px;letter-spacing:-.02em;margin:0}h2{font-size:24px;letter-spacing:-.01em;margin:0 0 4px}
p{margin:0;color:var(--soft)}section{background:var(--card);border-radius:18px;padding:26px;margin-top:22px}
.funnel{margin-top:18px;display:grid;grid-template-columns:200px 1fr;gap:10px 16px;align-items:center}.funnel b{font-weight:500;text-align:right}
.bar{display:flex;align-items:center;gap:12px;height:46px}.bar i{height:100%;border-radius:0 6px 6px 0;background:var(--bar);min-width:3px}.bar strong{font-size:24px;font-variant-numeric:tabular-nums}.bar span{color:var(--soft);white-space:nowrap}
.four{display:grid;grid-template-columns:1fr 1fr;gap:22px}.four section{margin:0}.rows{margin-top:14px;display:grid;grid-template-columns:1fr auto;gap:8px 14px}.rows div{position:relative;padding:5px 9px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rows div i{position:absolute;inset:0 auto 0 0;background:var(--mark);border-radius:5px}.rows div span{position:relative}.rows b{align-self:center;font-variant-numeric:tabular-nums}
select{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:9px 12px;margin:16px 0 0;max-width:100%}
.who{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 6px}.who span{background:var(--bg);border-radius:99px;padding:5px 12px;font-size:14px}
ol{list-style:none;margin:10px 0 0;padding:0;max-height:900px;overflow:auto}ol h3{font-size:15px;margin:22px 0 8px;color:var(--soft);font-weight:600}
li{display:grid;grid-template-columns:76px 26px 1fr;align-items:baseline;padding:5px 0}li time{color:var(--soft);font-size:13px;font-variant-numeric:tabular-nums}li i{width:9px;height:9px;border-radius:9px;background:var(--line);align-self:center}
li.click i{background:var(--soft)}li.big i{background:var(--bar);width:13px;height:13px;margin-left:-2px}li.big{font-weight:650}li.screen{padding-top:12px}li.screen span{font-weight:600}li small{color:var(--soft);font-weight:400;margin-left:6px}li.wait{color:var(--soft);font-size:14px}
@media(max-width:700px){.four{grid-template-columns:1fr}.funnel{grid-template-columns:1fr;gap:2px}.funnel b{text-align:left;margin-top:8px}}`

// In the page: the numbers drawn, and the path of the install picked.
function draw(D) {
  const $ = (id) => document.getElementById(id)
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const day = (at, o = { day: 'numeric', month: 'long' }) => new Date(at).toLocaleDateString('pt-BR', o)
  const funnel = (id, rows, none) => {
    const most = rows[0]?.n
    $(id).innerHTML = most ? rows.map((r, i) => `<b>${esc(r.label)}</b><div class="bar" title="${r.n} de ${most}"><i style="width:${(r.n / most) * 68}%"></i><strong>${r.n}</strong>${i ? `<span>${Math.round((r.n / most) * 100)}%</span>` : ''}</div>`).join('') : `<p style="grid-column:1/-1">${none}</p>`
  }
  $('when').textContent = `${day(D.from)} a ${day(D.at)}, só de quem aceitou mandar`
  funnel('first', D.first, 'Nenhuma instalação nova no período.')
  funnel('making', D.making, 'Começa a contar com a versão que mede o caminho.')
  for (const [k, rows] of Object.entries(D.about)) {
    const most = rows[0]?.n
    $(k).innerHTML = rows.length ? rows.slice(0, 10).map((r) => `<div title="${esc(r.label)}"><i style="width:${(r.n / most) * 100}%"></i><span>${esc(r.label)}</span></div><b>${r.n}</b>`).join('') : '<p style="grid-column:1/-1">Ainda sem dados.</p>'
  }
  const SCREEN = { chat_agent: 'Conversa com um agente', chat_channel: 'Canal', chat_person: 'Conversa com uma pessoa', chat_tuca: 'Tuca', approvals: 'Pra você', board: 'Quadro', memory: 'Memória', wiki_map: 'Mapa da wiki', wiki_page: 'Página da wiki', wiki_edit: 'Editar a wiki', wiki_sources: 'Fontes da wiki', wiki_changes: 'Mudanças da wiki', wiki_review: 'Revisão da wiki', skills: 'Skills', documents: 'Documentos', routines: 'Rotinas', report: 'Relatório', usage: 'Uso', store: 'Loja', store_item: 'Item da Loja', store_mine: 'Meus itens da Loja', org: 'Organograma', connectors: 'Conectores', vault: 'Cofre', agent_profile: 'Página do agente', agent_channels: 'Canais do agente', agent_tools: 'Ferramentas do agente', agent_memory: 'Memória do agente', agent_new: 'Novo agente', settings_you: 'Ajustes: você', settings_agents: 'Ajustes: agentes', settings_models: 'Ajustes: modelos', settings_connections: 'Ajustes: conexões', settings_workspace: 'Ajustes: workspace', missions: 'Missões', mini_app: 'Mini app', mini_apps: 'Mini apps', leve_home: 'Início (Leve)' }
  const DOOR = { sidebar: 'pela barra lateral', account_menu: 'pelo menu da conta', notices: 'pelas notificações', search: 'pela busca', tabs: 'por uma aba', link: 'por um botão', window: 'por uma janela', toast: 'por um aviso', back: 'voltando', keyboard: 'pelo teclado', auto: 'sozinho' }
  const STEP = { welcome: 'boas-vindas', ai: 'escolher a IA', goal: 'o que delegar', agent: 'conhecer o agente', adjust: 'ajustar', manual: 'montar do zero', view: 'Leve ou Completo' }
  const HOW = { type: 'Escreveu em', choose: 'Escolheu', keyboard: 'Teclou em', press: 'Clicou em' }
  const END = { done: 'deu certo', error: 'deu erro', stopped: 'parou' }
  const secs = (ms) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : ms < 5_400_000 ? `${Math.round(ms / 60_000)} min` : `${Math.round(ms / 3_600_000)} h`)
  // What a step says, and how much it weighs. Nothing: it repeats another, or isn't something the person did.
  const line = ({ name, p, control, id }, full) => {
    const model = p.model_name ?? (p.model === 'custom' ? undefined : p.model)
    if (name === 'control_used') return ['click', `${HOW[p.how] ?? 'Usou'} ${control ? `“${esc(control)}”` : `<code>${esc(id)}</code>`}`]
    if (name === 'screen_opened') return ['screen', `${SCREEN[p.screen] ?? p.screen}<small>${DOOR[p.door] ?? ''}</small>`]
    if (name === 'screen_viewed') return full ? null : ['screen', `${SCREEN[p.screen] ?? p.screen}<small>${DOOR[p.door] ?? ''}, ${p.seconds} s</small>`]
    if (name === 'onboarding_step') return p.action === 'viewed' ? ['screen', `Introdução: ${STEP[p.step] ?? p.step}`] : p.action === 'back' && !full ? ['click', 'Voltou'] : null
    if (name === 'onboarding_completed') return ['big', 'Terminou a introdução']
    if (name === 'window_opened') return ['screen', `Abriu a janela ${esc(p.window)}`]
    if (name === 'window_closed') return ['click', `Fechou a janela ${esc(p.window)}<small>${p.seconds} s, ${String(p.used) === 'true' ? 'usou' : 'sem usar'}</small>`]
    if (name === 'feature_used') return full ? null : ['click', `Usou <code>${esc(p.feature)}</code>`]
    if (name === 'agent_created') return ['big', `Agente criado<small>${esc([p.engine, model].filter(Boolean).join(' · '))}</small>`]
    if (name === 'agent_first_reply') return ['big', `Primeira resposta do agente<small>${END[p.status]}, ${secs(p.since_ms)} depois de criado</small>`]
    if (name === 'person_action') return ['big', { message: 'Mandou mensagem', approval: 'Decidiu uma aprovação', answer: 'Respondeu uma pergunta' }[p.kind]]
    if (name === 'turn_completed') return p.origin === 'person' ? ['click', `Resposta: ${END[p.status]}<small>${esc([p.engine, model].filter(Boolean).join(' · '))}, ${secs(p.duration_ms)}</small>`] : null
    if (name === 'error_shown') return ['big', `Viu um erro<small>${esc(p.code)}</small>`]
    if (name === 'action_done') return full ? null : ['click', `Fez <code>${esc(p.action)}</code>`]
    if (name === 'setting_changed') return ['click', `Mudou o ajuste <code>${esc(p.setting)}</code>`]
    if (name === 'skin_chosen') return ['big', `Escolheu o tema ${esc(p.skin)}`]
    if (name === 'connector_added') return ['big', `Conector ${esc(p.type)}<small>${p.result === 'ok' ? 'ligado' : 'falhou'}</small>`]
    if (name === 'lost_signal') return ['big', { wandering: 'Pareceu perdido', back_and_forth: 'Voltou à mesma tela 3 vezes', dead_clicks: 'Clicou no que não responde', search_nothing: 'Buscou e não achou', search_left: 'Desistiu da busca' }[p.sign]]
    return null
  }
  const show = (path) => {
    if (!path) return
    const a = path.about
    $('who').innerHTML = [`Tucano ${a.app_version ?? ''}`, [{ mac: 'macOS', windows: 'Windows', linux: 'Linux' }[a.os], a.os_version].filter(Boolean).join(' '), a.chip && `${a.chip}, ${a.memory_gb} GB`, a.width && `Tela ${a.width}×${a.height}`, a.skin && `Tema ${a.skin}`].filter(Boolean).map((t) => `<span>${esc(t)}</span>`).join('')
    let last = 0
    let visit
    $('path').innerHTML = path.steps.flatMap((s) => {
      const said = line(s, path.full)
      if (!said) return []
      const out = []
      const apart = s.at - last
      if (!last || apart > 30 * 60_000 || (s.session && visit && s.session !== visit)) out.push(`<h3>${day(s.at, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>`)
      else if (apart > 15_000) out.push(`<li class="wait"><time></time><b></b><span>${secs(apart)} depois</span></li>`)
      last = s.at
      visit = s.session ?? visit
      out.push(`<li class="${said[0]}"><time>${new Date(s.at).toLocaleTimeString('pt-BR')}</time><i></i><span>${said[1]}</span></li>`)
      return out
    }).join('')
  }
  $('pick').innerHTML = D.paths.map((p, i) => `<option value="${i}">${p.install} · ${day(p.last)} · ${p.steps.length} passos${p.full ? ' · caminho completo' : ''}</option>`).join('')
  $('pick').onchange = () => show(D.paths[$('pick').value])
  show(D.paths[0])
}

export const page = (data) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Funil do Tucano</title><style>${css}</style></head><body><main>
<h1>Funil do Tucano</h1><p id="when"></p>
<section><h2>Da instalação ao hábito</h2><p>Instalações novas no computador</p><div class="funnel" id="first"></div></section>
<section><h2>Criar um agente</h2><p>Visitas que abriram “Novo agente”</p><div class="funnel" id="making"></div></section>
<section><h2>O caminho de uma instalação</h2><p>Só telas, botões e resultados: nada do que foi escrito</p><select id="pick" aria-label="Instalação"></select><div class="who" id="who"></div><ol id="path"></ol></section>
<div class="four" style="margin-top:22px"><section><h2>Modelos</h2><div class="rows" id="model"></div></section><section><h2>Temas</h2><div class="rows" id="skin"></div></section><section><h2>Computadores</h2><div class="rows" id="chip"></div></section><section><h2>Sistemas</h2><div class="rows" id="system"></div></section></div>
</main><script>(${draw})(${JSON.stringify(data).replace(/</g, '\\u003c')})</script></body></html>`
