import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ChromeBrowsers, hasChrome } from '../src/core/chrome'

// Tucano as a server: taking the agent's browser over keeps it headless, and
// what I do on its picture in the panel reaches the page.
const PAGE = `<!doctype html><title>start</title>
<input id="q" style="position:fixed;top:0;left:0;width:100vw;height:100px;font-size:40px">
<div style="height:4000px"></div>
<script>q.addEventListener('keydown', (e) => { if (e.key === 'Enter') document.title = 'sent:' + q.value })
addEventListener('scroll', () => { document.title = document.title.startsWith('sent:') ? document.title : 'scrolled' })</script>`

describe.skipIf(!hasChrome())('a windowless browser driven from the panel', () => {
  let server: Server
  let url = ''
  const shown: boolean[] = []
  let chrome: ChromeBrowsers

  beforeAll(async () => {
    const wide = '<div style="width:5000px;height:3500px"></div><script>onscroll = () => document.title = scrollX + "," + scrollY</script>'
    server = createServer((req, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end(req.url === '/wide' ? wide : PAGE))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
    chrome = new ChromeBrowsers(mkdtempSync(join(tmpdir(), 'tucano-chrome-')), (_id, s) => shown.push(s), undefined, undefined, true)
  })

  afterAll(async () => {
    // Stop accepting connections first. Chrome can keep a speculative socket open
    // without ever sending a request, which server.close() alone waits for.
    const closed = new Promise<void>((resolve) => server.close(() => resolve()))
    server.closeAllConnections()
    try {
      await chrome.run('a', 'close')
    } finally {
      chrome.quit()
      await closed
    }
  }, 35_000) // shutDown allows 2 s for CDP, 15 s for exit and 10 s for termination

  it('takes clicks, typing and keys while taken over, and refuses them after', async () => {
    await chrome.run('a', 'open', { url })
    await expect(chrome.run('a', 'input', { kind: 'text', text: 'x' })).rejects.toThrow()

    expect((await chrome.run('a', 'show')).shown).toBe(true)
    expect(shown).toEqual([true])

    await chrome.run('a', 'input', { kind: 'click', x: 0.5, y: 0.03 })
    await chrome.run('a', 'input', { kind: 'text', text: 'olá mundo' })
    await chrome.run('a', 'input', { kind: 'key', key: 'Enter' })
    expect((await chrome.run('a', 'frame')).title).toBe('sent:olá mundo')

    expect((await chrome.run('a', 'hide')).shown).toBe(false)
    expect(shown).toEqual([true, false])
    await expect(chrome.run('a', 'input', { kind: 'key', key: 'Enter' })).rejects.toThrow()
  }, 60_000)

  it('scrolls a wide page horizontally from the tool and the live panel', async () => {
    await chrome.run('a', 'open', { url: url + 'wide' })
    expect((await chrome.run('a', 'scroll', { dx: 650, dy: 0 })).title).toMatch(/^[1-9]\d*,0$/)
    await chrome.run('a', 'show')
    try {
      await chrome.run('a', 'input', { kind: 'scroll', dx: -900, dy: 0 })
      await expect.poll(async () => (await chrome.run('a', 'frame')).title, { timeout: 3000 }).toBe('0,0')
    } finally {
      await chrome.run('a', 'hide')
    }
  }, 60_000)

  it('takes a picture of a page, sized as asked and whole when asked', async () => {
    const size = (png: Buffer): { w: number; h: number } => ({ w: png.readUInt32BE(16), h: png.readUInt32BE(20) })
    const shot = await chrome.shot({ url, width: 800, height: 600, fullPage: false })
    expect(shot.subarray(1, 4).toString()).toBe('PNG')
    expect(size(shot)).toEqual({ w: 800, h: 600 })
    const whole = size(await chrome.shot({ url, width: 800, height: 600, fullPage: true }))
    expect(whole.w).toBe(800)
    expect(whole.h).toBeGreaterThan(4000)
    await expect(chrome.shot({ url: 'file:///etc/hosts', width: 800, height: 600, fullPage: false })).rejects.toThrow()
  }, 60_000)
})
