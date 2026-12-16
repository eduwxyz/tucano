// Signing a profile out of one site, in a real Chrome: that site's cookies and storage go, and nothing else
// does: not the other sites of that profile, and not the same site in another profile of the same agent.
import { createServer, type Server } from 'node:http'
import { existsSync, mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ChromeBrowsers, hasChrome } from '../src/core/chrome'

describe.skipIf(!hasChrome())('signing a Chrome profile out of one site', () => {
  let server: Server
  let port = 0
  let dir = ''
  let chrome: ChromeBrowsers
  // Two sites on one server: the same pages under two hosts, each with cookies and storage of its own.
  const one = (path = '/'): string => `http://127.0.0.1:${port}${path}`
  const other = (path = '/'): string => `http://localhost:${port}${path}`

  beforeAll(async () => {
    // The title says what the page still knows: the session cookie, and what it kept in its own storage.
    const page = (signed: boolean, keep: boolean): string =>
      `<title>…</title><script>${keep ? "localStorage.setItem('k', 'kept');" : ''}document.title = '${signed ? 'signed in' : 'anonymous'} ' + (localStorage.getItem('k') || 'nothing')</script>`
    server = createServer((req, res) => {
      if (req.url === '/login') return void res.writeHead(200, { 'set-cookie': 'session=ok; Max-Age=3600; Path=/', 'content-type': 'text/html' }).end(page(true, true))
      res.writeHead(200, { 'content-type': 'text/html' }).end(page(/session=ok/.test(req.headers.cookie ?? ''), false))
    })
    await new Promise<void>((r) => server.listen(0, r))
    port = (server.address() as AddressInfo).port
    dir = mkdtempSync(join(tmpdir(), 'tucano-chrome-forget-'))
    chrome = new ChromeBrowsers(dir, () => {})
  })

  afterAll(() => {
    chrome.quit()
    server.close()
  })

  it('forgets that site in that profile, and keeps the rest', async () => {
    // Ada's profile is signed in to both sites; another profile of the same agent, to the first.
    await chrome.run('ada', 'open', { url: one('/login') })
    await chrome.run('ada', 'open', { url: other('/login') })
    await chrome.run('ada~bia', 'open', { url: one('/login') })
    expect((await chrome.run('ada', 'open', { url: one() })).title).toBe('signed in kept')

    // The page it had open there goes too: it would show who was signed in, and write its storage back.
    expect((await chrome.run('ada', 'forget', { site: '127.0.0.1' })).url).toBe('about:blank')
    expect((await chrome.run('ada', 'open', { url: one() })).title).toBe('anonymous nothing')
    expect((await chrome.run('ada', 'open', { url: other() })).title).toBe('signed in kept')
    expect((await chrome.run('ada~bia', 'open', { url: one() })).title).toBe('signed in kept')
  }, 120_000)

  it('starts nothing for a profile that was never made', async () => {
    expect(await chrome.run('ghost', 'forget', { site: '127.0.0.1' })).toEqual({ url: '', title: '' })
    expect(existsSync(join(dir, 'ghost'))).toBe(false)
    expect(chrome.running('ghost')).toBe(false)
  })

  it('opens a closed profile only for as long as it takes, and what it forgot stays forgotten', async () => {
    await chrome.run('ada', 'close')
    expect(chrome.running('ada')).toBe(false)
    await chrome.run('ada', 'forget', { site: 'localhost' })
    expect(chrome.running('ada')).toBe(false)
    // The session is gone for good. (What a page on a port of its own kept in its storage goes only when the
    // profile is on that page, as above: storage is cleared by origin, and the site's are the ones without a port.)
    expect((await chrome.run('ada', 'open', { url: other() })).title).toMatch(/^anonymous/)
    // A profile that is running stays so, on the page it was on.
    await chrome.run('ada~bia', 'open', { url: other('/login') })
    expect((await chrome.run('ada~bia', 'forget', { site: '127.0.0.1' })).url).toBe(other('/login'))
    expect(chrome.running('ada~bia')).toBe(true)
    expect((await chrome.run('ada~bia', 'open', { url: one() })).title).toMatch(/^anonymous/)
    expect((await chrome.run('ada~bia', 'open', { url: other() })).title).toBe('signed in kept')
  }, 120_000)
})
