import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConnectorManager } from '../src/core/connectors'
import { Db } from '../src/core/db'
import { plainCipher, Secrets } from '../src/core/secrets'
import { GITHUB_APP } from '../src/shared/connector-catalog'

// GitHub as the sign-in by code meets it: the code, a check still waiting then allowed, renewals that hand
// out a new pair each time, and the installations the access reaches.
function fakeGitHub(opts: { installations?: number; refuseRenewal?: boolean } = {}) {
  const calls: Record<string, string>[] = []
  let checks = 0
  let renewals = 0
  const f: typeof fetch = async (input, init) => {
    const url = String(input)
    const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('https://api.github.com/user/installations')) return json({ total_count: opts.installations ?? 1 })
    const form = Object.fromEntries(new URLSearchParams(String(init?.body ?? '')))
    calls.push(form)
    if (url === 'https://github.com/login/device/code') return json({ device_code: 'dc-1', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 })
    if (form.grant_type === 'urn:ietf:params:oauth:grant-type:device_code') return ++checks === 1 ? json({ error: 'authorization_pending' }) : json({ access_token: 'ghu_first', refresh_token: 'ghr_first', expires_in: 28800 })
    if (form.grant_type === 'refresh_token') {
      if (opts.refuseRenewal) return json({ error: 'bad_refresh_token' })
      renewals++
      return json({ access_token: `ghu_renewed${renewals}`, refresh_token: `ghr_renewed${renewals}`, expires_in: 28800 })
    }
    return json({ error: 'unknown' }, 400)
  }
  return { f, calls, renewals: () => renewals }
}

let db: Db
let secrets: Secrets
let mcp: Server
let seen: (string | undefined)[]
let mcpUrl: string

beforeEach(async () => {
  db = new Db(join(mkdtempSync(join(tmpdir(), 'tucano-gh-')), 'test.db'))
  secrets = new Secrets(db, plainCipher)
  seen = []
  mcp = createServer((req, res) => {
    seen.push(req.headers.authorization)
    res.writeHead(401).end()
  })
  await new Promise<void>((resolve) => mcp.listen(0, '127.0.0.1', resolve))
  mcpUrl = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}/mcp`
})

afterEach(async () => {
  db.close()
  await new Promise((resolve) => mcp.close(resolve))
})

const manager = (f: typeof fetch): ConnectorManager => new ConnectorManager({ db, secrets, emit: () => {}, openUrl: () => {}, oauthCallbackUrl: () => '', githubFetch: f })

describe('signing in to GitHub by code', () => {
  it('shows the code, waits until it is allowed, and keeps the access with how it renews', async () => {
    const gh = fakeGitHub()
    const connectors = manager(gh.f)
    const started = await connectors.githubSignInStart('p1')
    expect(started).toMatchObject({ userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device', interval: 5 })
    expect(gh.calls[0]).toEqual({ client_id: GITHUB_APP.clientId }) // no secret goes along
    expect(await connectors.githubSignInCheck(started.attempt, 'p1')).toEqual({ wait: 5 })
    expect(await connectors.githubSignInCheck(started.attempt, 'p1')).toEqual({ done: true })
    const { installed } = await connectors.setGitHub(await connectors.add({ kind: 'remote', name: 'GitHub', url: mcpUrl, auth: 'token', token: 'old' }), started.attempt, 'p1')
    expect(installed).toBe(true)
    const id = connectors.list()[0]!.id
    expect(await secrets.get(`connector:${id}:token`)).toBe('ghu_first')
    expect(await secrets.getJson(`connector:${id}:github`)).toMatchObject({ access: 'ghu_first', refresh: 'ghr_first' })
    expect(seen.at(-1)).toBe('Bearer ghu_first')
    await connectors.closeAll()
  })

  it("is the starter's own: no one else checks or finishes it", async () => {
    const connectors = manager(fakeGitHub().f)
    const { attempt } = await connectors.githubSignInStart('p1')
    await expect(connectors.githubSignInCheck(attempt, 'p2')).rejects.toThrow()
    await connectors.githubSignInCheck(attempt, 'p1')
    await connectors.githubSignInCheck(attempt, 'p1')
    const id = await connectors.add({ kind: 'remote', name: 'GitHub', url: mcpUrl, auth: 'token', token: 'old' })
    await expect(connectors.setGitHub(id, attempt, 'p2')).rejects.toThrow()
    await connectors.setGitHub(id, attempt, 'p1')
    await expect(connectors.setGitHub(id, attempt, 'p1')).rejects.toThrow() // used once
    await connectors.closeAll()
  })

  it('says where to install the app when it is on no repository', async () => {
    const connectors = manager(fakeGitHub({ installations: 0 }).f)
    const { attempt } = await connectors.githubSignInStart(undefined)
    await connectors.githubSignInCheck(attempt, undefined)
    await connectors.githubSignInCheck(attempt, undefined)
    const id = await connectors.add({ kind: 'remote', name: 'GitHub', url: mcpUrl, auth: 'token', token: 'old' })
    expect(await connectors.setGitHub(id, attempt, undefined)).toEqual({ installed: false })
    await connectors.closeAll()
  })
})

describe('a GitHub connector signed in by code', () => {
  const soon = (): number => Date.now() + 60_000 // inside the renewal margin

  it('renews the access before it stops, once for requests at the same time, and keeps the new pair', async () => {
    const gh = fakeGitHub()
    const connectors = manager(gh.f)
    const id = await connectors.add({ kind: 'remote', name: 'GitHub', url: mcpUrl, auth: 'token', token: 'ghu_old' }, false, 'team', { access: 'ghu_old', refresh: 'ghr_old', expiresAt: soon() })
    await connectors.connect(id)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((h) => h === 'Bearer ghu_renewed1')).toBe(true)
    expect(gh.renewals()).toBe(1)
    expect(gh.calls.find((c) => c.grant_type === 'refresh_token')).toEqual({ client_id: GITHUB_APP.clientId, grant_type: 'refresh_token', refresh_token: 'ghr_old' })
    expect(await secrets.getJson(`connector:${id}:github`)).toMatchObject({ access: 'ghu_renewed1', refresh: 'ghr_renewed1' })
    expect(await secrets.get(`connector:${id}:token`)).toBe('ghu_renewed1')
    await connectors.closeAll()
  })

  it('says to sign in again when GitHub no longer renews it', async () => {
    const connectors = manager(fakeGitHub({ refuseRenewal: true }).f)
    const id = await connectors.add({ kind: 'remote', name: 'GitHub', url: mcpUrl, auth: 'token', token: 'ghu_old' }, false, 'team', { access: 'ghu_old', refresh: 'ghr_old', expiresAt: soon() })
    await connectors.connect(id)
    expect(connectors.get(id)).toMatchObject({ status: 'error' })
    expect(connectors.get(id)!.error).toMatch(/GitHub/)
    expect(seen).toEqual([]) // nothing went out with an access about to stop
    await connectors.closeAll()
  })

  it('goes back to a plain token when one is pasted', async () => {
    const connectors = manager(fakeGitHub().f)
    const id = await connectors.add({ kind: 'remote', name: 'GitHub', url: mcpUrl, auth: 'token', token: 'ghu_old' }, false, 'team', { access: 'ghu_old', refresh: 'ghr_old', expiresAt: soon() })
    await connectors.setToken(id, 'github_pat_pasted')
    expect(await secrets.getJson(`connector:${id}:github`)).toBeUndefined()
    expect(seen.at(-1)).toBe('Bearer github_pat_pasted')
    await connectors.closeAll()
  })

  it('never reuses a consumed refresh token when secrets.getJson yields across concurrent callers', async () => {
    const gh = fakeGitHub()
    const connectors = manager(gh.f)
    const id = await connectors.add({ kind: 'remote', name: 'GitHub', url: mcpUrl, auth: 'token', token: 'ghu_old' }, false, 'team', { access: 'ghu_old', refresh: 'ghr_old', expiresAt: soon() })
    await connectors.connect(id)
    // Reset stored tokens back to expired R1 to test concurrent githubAccess() renewal directly
    await secrets.setJson(`connector:${id}:github`, { access: 'ghu_old', refresh: 'ghr_old', expiresAt: soon() })
    const origGetJson = secrets.getJson.bind(secrets)
    let first = true
    secrets.getJson = async <T>(k: string): Promise<T | undefined> => {
      const val = await origGetJson<T>(k)
      if (k === `connector:${id}:github` && first) {
        first = false
        await new Promise((r) => setTimeout(r, 15))
      }
      return val
    }
    const gAccess = (connectors as unknown as { githubAccess(slot: string): Promise<string> }).githubAccess.bind(connectors)
    const [a1, a2] = await Promise.all([gAccess(id), gAccess(id)])
    expect(a1).toBe('ghu_renewed2')
    expect(a2).toBe('ghu_renewed2')
    expect(gh.renewals()).toBe(2)
    await connectors.closeAll()
  })
})
