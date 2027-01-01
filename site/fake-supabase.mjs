// A small PostgREST for the site's tests (loja.test.mjs, conta.test.mjs, paineis.test.mjs): eq/is filters, insert and
// upsert, patch, delete with the cascades the tests lean on, and the embeds the routes read. Mails sent
// through Resend are kept instead of sent.

export function fakeSupabase() {
  const realFetch = globalThis.fetch
  let tables, mails

  const defaults = {
    accounts: { banned: false, name: null },
    loja_items: { installs: 0, owner: null, removed_at: null, approved_version: null },
    loja_versions: { status: 'pending', flags: [] },
    account_sessions: { tucano: null },
  }
  // The panels' views (0008_paineis.sql).
  const views = {
    panel_people: () => (tables.panels || []).map((p) => ({ panel_id: p.id, people: new Set((tables.panel_answers || []).filter((a) => a.panel_id === p.id).map((a) => a.install_id)).size, emails: (tables.panel_emails || []).filter((e) => e.panel_id === p.id).length })),
    panel_results: () => {
      const n = new Map()
      for (const a of tables.panel_answers || []) for (const value of a.value) n.set(JSON.stringify([a.panel_id, a.step, value]), (n.get(JSON.stringify([a.panel_id, a.step, value])) || 0) + 1)
      return [...n].map(([k, answers]) => { const [panel_id, step, value] = JSON.parse(k); return { panel_id, step, value, answers } }).sort((a, b) => b.answers - a.answers)
    },
  }

  function drop(table, keep) {
    const gone = tables[table].filter((r) => !keep(r))
    tables[table] = tables[table].filter(keep)
    // on delete cascade: a Tucano taken out of an account takes its sessions with it
    if (table === 'account_tucanos') for (const t of gone) tables.account_sessions = tables.account_sessions.filter((s) => s.tucano !== t.id)
  }

  function fakeFetch(url, init = {}) {
    const u = new URL(url)
    if (u.host === 'api.resend.com') {
      mails.push(JSON.parse(init.body))
      return Promise.resolve(new Response('{}'))
    }
    const [, , , table] = u.pathname.split('/')
    if (table === 'rpc') {
      const { p_slug } = JSON.parse(init.body)
      for (const i of tables.loja_items) if (i.slug === p_slug && i.approved_version && !i.removed_at) i.installs++
      return Promise.resolve(new Response(''))
    }
    const list = views[table]?.() ?? (tables[table] ??= [])
    const filters = [...u.searchParams].filter(([k]) => !['select', 'order', 'limit', 'on_conflict'].includes(k))
    const match = (row) => filters.every(([k, v]) => (v.startsWith('eq.') ? String(row[k]) === decodeURIComponent(v.slice(3)) : v === 'is.null' ? row[k] == null : v === 'not.is.null' ? row[k] != null : v.startsWith('neq.') ? String(row[k]) !== v.slice(4) : true))
    const method = init.method || 'GET'
    const out = (value) => Promise.resolve(new Response(JSON.stringify(value)))
    if (method === 'POST') {
      const row = JSON.parse(init.body)
      const key = u.searchParams.get('on_conflict')?.split(',')
      const old = key && list.find((r) => key.every((k) => r[k] === row[k]))
      if (old) Object.assign(old, row)
      else list.push({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...(defaults[table] || {}), ...row })
      return out([old || list[list.length - 1]])
    }
    if (method === 'PATCH') {
      const hit = list.filter(match)
      for (const r of hit) Object.assign(r, JSON.parse(init.body))
      return out(hit)
    }
    if (method === 'DELETE') {
      drop(table, (r) => !match(r))
      return out([])
    }
    let found = list.filter(match).map((r) => ({ ...r }))
    if (table === 'account_sessions') found = found.map((s) => ({ ...s, accounts: tables.accounts.find((a) => a.id === s.account) }))
    if (u.searchParams.get('order')?.startsWith('version.desc')) found.sort((a, b) => b.version - a.version)
    return out(found)
  }

  return {
    reset() {
      tables = { accounts: [], account_codes: [], account_sessions: [], account_tucanos: [], loja_items: [], loja_versions: [], loja_reports: [] }
      mails = []
      globalThis.fetch = fakeFetch
      return { tables, mails, get: () => tables }
    },
    restore() {
      globalThis.fetch = realFetch
    },
    tables: () => tables,
  }
}
