import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const { parse, run } = createRequire(import.meta.url)('../.github/triage/commands.cjs')

type Call = { method: string; url: string; body?: unknown }

const LABELS = ['bug', 'needs-info', 'good first issue', 'duplicate', 'accepted', 'wontfix', 'later']

function fakeApi(opts: { missing?: number[] } = {}) {
  const calls: Call[] = []
  const api = async (method: string, url: string, body?: unknown) => {
    calls.push({ method, url, body })
    if (url.startsWith('/repos/o/r/labels?')) return LABELS.map((name) => ({ name }))
    const m = /^\/repos\/o\/r\/issues\/(\d+)$/.exec(url)
    if (method === 'GET' && m && opts.missing?.includes(Number(m[1]))) {
      throw Object.assign(new Error('not found'), { status: 404 })
    }
    return {}
  }
  return { api, calls }
}

function event(body: string, opts: { login?: string; association?: string; pull?: boolean } = {}) {
  return {
    action: 'created',
    comment: {
      id: 9,
      body,
      user: { login: opts.login ?? 'Marina', type: 'User' },
      author_association: opts.association ?? 'CONTRIBUTOR'
    },
    issue: { number: 5, ...(opts.pull ? { pull_request: {} } : {}) }
  }
}

const writes = (calls: Call[]) => calls.filter((c) => c.method !== 'GET')

describe('triage commands', () => {
  it('reads one command per line, labels split by commas, and skips code blocks', () => {
    expect(parse('Thanks!\n/label good first issue, bug\n```\n/close\n```\n /duplicate #12\n/reopen')).toEqual([
      { name: 'label', labels: ['good first issue', 'bug'] },
      { name: 'duplicate', of: 12 },
      { name: 'reopen' }
    ])
    expect(parse('/close fixed\n/close')).toEqual([
      { name: 'close', fixed: true },
      { name: 'close', fixed: false }
    ])
    expect(parse('see /label in the docs')).toEqual([])
  })

  it('ignores people who are not triagers, without a word', async () => {
    const { api, calls } = fakeApi()
    const r = await run({ event: event('/close', { login: 'someone' }), repo: 'o/r', triagers: ['marina'], api })
    expect(r.skipped).toMatch(/not a triager/)
    expect(calls).toEqual([])
  })

  it('labels and closes an issue for a triager, matching label names case-insensitively', async () => {
    const { api, calls } = fakeApi()
    await run({ event: event('/label Needs-Info\n/close'), repo: 'o/r', triagers: ['marina'], api })
    expect(writes(calls)).toEqual([
      { method: 'POST', url: '/repos/o/r/issues/5/labels', body: { labels: ['needs-info'] } },
      { method: 'PATCH', url: '/repos/o/r/issues/5', body: { state: 'closed', state_reason: 'not_planned' } },
      { method: 'POST', url: '/repos/o/r/issues/comments/9/reactions', body: { content: '+1' } }
    ])
  })

  it('closes a pull request without a reason, and as completed when fixed', async () => {
    const pr = fakeApi()
    await run({ event: event('/close', { pull: true }), repo: 'o/r', triagers: ['marina'], api: pr.api })
    expect(writes(pr.calls)[0]).toEqual({ method: 'PATCH', url: '/repos/o/r/issues/5', body: { state: 'closed' } })
    const fixed = fakeApi()
    await run({ event: event('/close fixed'), repo: 'o/r', triagers: ['marina'], api: fixed.api })
    expect(writes(fixed.calls)[0]?.body).toEqual({ state: 'closed', state_reason: 'completed' })
  })

  it('keeps product labels for the maintainer and explains unknown labels', async () => {
    const { api, calls } = fakeApi()
    const r = await run({ event: event('/label accepted, nope, bug'), repo: 'o/r', triagers: ['marina'], api })
    expect(r.errors).toEqual(['`accepted` is set by the maintainer.', "There's no label called `nope`."])
    expect(writes(calls)).toEqual([
      { method: 'POST', url: '/repos/o/r/issues/5/labels', body: { labels: ['bug'] } },
      { method: 'POST', url: '/repos/o/r/issues/comments/9/reactions', body: { content: 'confused' } },
      { method: 'POST', url: '/repos/o/r/issues/5/comments', body: { body: expect.stringContaining('`accepted` is set by the maintainer.') } }
    ])
  })

  it('lets the repository owner use product labels without being listed', async () => {
    const { api, calls } = fakeApi()
    await run({ event: event('/label wontfix', { login: 'eduwxyz', association: 'OWNER' }), repo: 'o/r', triagers: [], api })
    expect(writes(calls)[0]?.body).toEqual({ labels: ['wontfix'] })
  })

  it('marks a duplicate only when the original exists', async () => {
    const ok = fakeApi()
    await run({ event: event('/duplicate #3'), repo: 'o/r', triagers: ['marina'], api: ok.api })
    expect(writes(ok.calls).map((c) => c.method + ' ' + c.url)).toEqual([
      'POST /repos/o/r/issues/5/labels',
      'PATCH /repos/o/r/issues/5',
      'POST /repos/o/r/issues/comments/9/reactions'
    ])
    const missing = fakeApi({ missing: [404] })
    const r = await run({ event: event('/duplicate 404'), repo: 'o/r', triagers: ['marina'], api: missing.api })
    expect(r.errors).toEqual(["#404 doesn't exist."])
    expect(writes(missing.calls).some((c) => c.method === 'PATCH')).toBe(false)
  })
})
