// Triage commands: people listed in .github/TRIAGERS label, close and reopen issues and
// pull requests by commenting, without write access to the repository (a repository on
// a personal account has no Triage role). See TRIAGE.md.
//
// Runs from .github/workflows/triage-commands.yml on the default branch's code. It only
// reads the comment and calls the issues API; it never checks out or runs a pull request.

'use strict'

const fs = require('node:fs')
const path = require('node:path')

// Product decisions stay with the maintainer.
const MAINTAINER_ONLY = ['accepted', 'later', 'wontfix']

// One command per line, at the start of the line: `/label needs-info, bug`.
// Label names can have spaces ("good first issue"), so they're separated by commas.
function parse(body) {
  const commands = []
  let fenced = false
  for (const raw of String(body || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('```')) { fenced = !fenced; continue }
    if (fenced || !line.startsWith('/')) continue
    const m = /^\/([a-z]+)\b\s*(.*)$/i.exec(line)
    if (!m) continue
    const name = m[1].toLowerCase()
    const rest = m[2].trim()
    if (name === 'label' || name === 'unlabel') {
      const labels = rest.split(',').map((s) => s.trim()).filter(Boolean)
      commands.push({ name, labels })
    } else if (name === 'close') {
      commands.push({ name, fixed: /^(fixed|completed|done)\b/i.test(rest) })
    } else if (name === 'reopen') {
      commands.push({ name })
    } else if (name === 'duplicate') {
      const n = /^#?(\d+)\b/.exec(rest)
      commands.push({ name, of: n ? Number(n[1]) : null })
    }
  }
  return commands
}

function readTriagers(file) {
  let text = ''
  try { text = fs.readFileSync(file, 'utf8') } catch { return [] }
  return text.split(/\r?\n/)
    .map((l) => l.replace(/#.*/, '').trim().replace(/^@/, '').toLowerCase())
    .filter(Boolean)
}

// `api(method, path, body)` calls the GitHub REST API and returns the parsed body.
async function run({ event, repo, triagers, api, log = () => {} }) {
  const comment = event.comment
  const issue = event.issue
  if (!comment || !issue || event.action !== 'created') return { skipped: 'not a new comment' }
  if (comment.user?.type === 'Bot') return { skipped: 'bot' }

  const commands = parse(comment.body)
  if (commands.length === 0) return { skipped: 'no commands' }

  const login = String(comment.user?.login || '').toLowerCase()
  const owner = comment.author_association === 'OWNER'
  // Anyone can type a slash: without permission, say nothing.
  if (!owner && !triagers.includes(login)) return { skipped: `${login} is not a triager` }

  const isPull = Boolean(issue.pull_request)
  const base = `/repos/${repo}/issues/${issue.number}`
  const errors = []
  let known = null
  const allLabels = async () => {
    if (known) return known
    known = new Map()
    for (let page = 1; ; page++) {
      const list = await api('GET', `/repos/${repo}/labels?per_page=100&page=${page}`)
      for (const l of list) known.set(l.name.toLowerCase(), l.name)
      if (list.length < 100) break
    }
    return known
  }
  const close = (reason) =>
    api('PATCH', base, isPull ? { state: 'closed' } : { state: 'closed', state_reason: reason })

  for (const c of commands) {
    try {
      if (c.name === 'label' || c.name === 'unlabel') {
        if (c.labels.length === 0) { errors.push(`\`/${c.name}\` needs at least one label.`); continue }
        const labels = await allLabels()
        const names = []
        for (const wanted of c.labels) {
          const name = labels.get(wanted.toLowerCase())
          if (!name) errors.push(`There's no label called \`${wanted}\`.`)
          else if (c.name === 'label' && !owner && MAINTAINER_ONLY.includes(name)) errors.push(`\`${name}\` is set by the maintainer.`)
          else names.push(name)
        }
        if (c.name === 'label' && names.length) await api('POST', `${base}/labels`, { labels: names })
        if (c.name === 'unlabel') {
          for (const name of names) {
            await api('DELETE', `${base}/labels/${encodeURIComponent(name)}`).catch((e) => {
              if (e.status !== 404) throw e
            })
          }
        }
      } else if (c.name === 'close') {
        await close(c.fixed ? 'completed' : 'not_planned')
      } else if (c.name === 'reopen') {
        await api('PATCH', base, { state: 'open' })
      } else if (c.name === 'duplicate') {
        if (!c.of || c.of === issue.number) { errors.push('`/duplicate` needs the number of the original, like `/duplicate #123`.'); continue }
        await api('GET', `/repos/${repo}/issues/${c.of}`).catch((e) => {
          throw e.status === 404 ? Object.assign(new Error(`#${c.of} doesn't exist.`), { quiet: true }) : e
        })
        await api('POST', `${base}/labels`, { labels: ['duplicate'] })
        await close('not_planned')
      }
    } catch (e) {
      log(`/${c.name} failed: ${e.stack || e}`)
      errors.push(e.quiet ? e.message : `\`/${c.name}\` didn't work (${e.status || 'error'}).`)
    }
  }

  await api('POST', `/repos/${repo}/issues/comments/${comment.id}/reactions`, {
    content: errors.length ? 'confused' : '+1'
  })
  if (errors.length) {
    await api('POST', `${base}/comments`, { body: errors.map((e) => `- ${e}`).join('\n') })
  }
  return { commands, errors }
}

function restApi(token) {
  return async (method, url, body) => {
    const res = await fetch(`https://api.github.com${url}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        ...(body ? { 'content-type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    })
    const text = await res.text()
    if (!res.ok) throw Object.assign(new Error(`${method} ${url}: ${res.status} ${text}`), { status: res.status })
    return text ? JSON.parse(text) : null
  }
}

module.exports = { parse, run, readTriagers, MAINTAINER_ONLY }

if (require.main === module) {
  const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
  run({
    event,
    repo: process.env.GITHUB_REPOSITORY,
    triagers: readTriagers(path.join(__dirname, '..', 'TRIAGERS')),
    api: restApi(process.env.GITHUB_TOKEN),
    log: console.log
  }).then((r) => console.log(JSON.stringify(r)), (e) => { console.error(e); process.exit(1) })
}
