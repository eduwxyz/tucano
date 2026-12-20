import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ChromeBrowsers, hasChrome } from '../src/core/chrome'
import { chromeProfileLink } from '../src/core/platform'
import { laneKey, TEAM_LANE } from '../src/shared/lane'

const agent = '01234567-1234-7777-8345-000000000001'
const other = '01234567-1234-7777-8345-000000000002'

it('points each short name at the full lane in its own workspace, even with shared prefixes', () => {
  const root = mkdtempSync(join(tmpdir(), 'custom Tucano data-'))
  const lanes = [agent, other, laneKey(agent, TEAM_LANE), laneKey(agent, agent), laneKey(agent, other)]
  const links: string[] = []
  try {
    for (const workspace of [agent, other]) {
      for (const lane of lanes) {
        const profile = join(root, 'workspaces', workspace, 'navegador', lane)
        mkdirSync(profile, { recursive: true })
        expect(chromeProfileLink(profile, 'mac')).toBeUndefined()
        expect(chromeProfileLink(profile, 'linux')).toBeUndefined()
        const link = chromeProfileLink(profile, 'windows')!
        links.push(link)
        expect(link.length + 133).toBeLessThan(260)
        expect(realpathSync(link)).toBe(realpathSync(profile))
      }
    }
  } finally {
    for (const link of links) unlinkSync(link)
  }
})

it.runIf(process.platform === 'win32')('leaves a busy profile alone and can retry once Chrome lets go', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'chrome-'))
  const lane = laneKey(agent, other)
  const profile = join(dir, lane)
  mkdirSync(join(profile, 'Default'), { recursive: true })
  const prefs = join(profile, 'Default', 'Preferences')
  writeFileSync(prefs, '{}')
  const chrome = new ChromeBrowsers(dir, () => {}, '', undefined, false, undefined, () => join(dir, 'downloads'))
  for (const name of ['lockfile', 'SingletonLock']) {
    const lock = join(profile, name)
    writeFileSync(lock, '')
    await expect(chrome.run(lane, 'snapshot')).rejects.toThrow(/Chrome/)
    await expect(chrome.run(lane, 'clear')).rejects.toThrow(/Chrome/)
    expect(readFileSync(prefs, 'utf8')).toBe('{}')
    unlinkSync(lock)
  }
  await chrome.run(lane, 'clear')
  expect(existsSync(profile)).toBe(false)
})

// Only /save writes. A second Chrome must find the entry on disk, even if the first could
// answer from memory. CacheStorage works on loopback without TLS or an external site.
const PAGE = `<title>waiting</title><script>
  (async () => {
    if (location.pathname === '/save') {
      document.cookie = 'session=kept; Max-Age=3600; Path=/'
      const cache = await caches.open('session')
      await cache.put('/key', new Response('cached'))
    }
    const entry = await caches.match('/key')
    document.title = (entry ? await entry.text() : 'missing') + '|' + document.cookie
  })().catch(e => document.title = e.name + ': ' + e.message)
</script>`

describe.skipIf(!hasChrome() || process.platform !== 'win32')('CacheStorage in a Windows Chrome profile', () => {
  it.each([125, 133])('keeps a session across restarts with a %i-character profile path', async (length) => {
    const root = mkdtempSync(join(tmpdir(), 'p-'))
    const data = join(root, 'w').padEnd(length - join('navegador', agent).length - 1, 'x')
    const dir = join(data, 'navegador')
    const server = createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end(PAGE))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
    const chrome = new ChromeBrowsers(dir, () => {})
    const visit = async (path: string, expected: string): Promise<void> => {
      await chrome.run(agent, 'open', { url: url + path })
      await expect.poll(async () => (await chrome.run(agent, 'text')).title, { timeout: 5000 }).toBe(expected)
    }
    try {
      await visit('save', 'cached|session=kept')
      await chrome.run(agent, 'close')
      expect(existsSync(join(dir, agent, 'Default', 'Service Worker', 'CacheStorage'))).toBe(true)
      await visit('', 'cached|session=kept')
      await chrome.run(agent, 'forget', { site: '127.0.0.1' })
      await visit('', 'missing|')
      await chrome.run(agent, 'clear')
      expect(existsSync(join(dir, agent))).toBe(false)
    } finally {
      await chrome.run(agent, 'close')
      server.close()
    }
  }, 120_000)
})
