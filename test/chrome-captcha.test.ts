import { mkdtempSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ChromeBrowsers, hasChrome } from '../src/core/chrome'

// A slider captcha drawn in the page, on a real Chrome: the piece has to be let go over the gap, after a drag
// with moves in it. Beside it, a button that buys: nothing meant for the captcha may reach it.
const PAGE = `<!doctype html><title>start</title><style>body{margin:0}</style>
<button id="buy" style="position:absolute;left:20px;top:20px;width:200px;height:60px" onclick="document.title='bought'">Comprar</button>
<div class="slider-captcha" style="position:absolute;left:300px;top:100px;width:320px;height:200px;background:#eee;touch-action:none">
  <svg width="320" height="150"><rect id="gap" x="220" y="50" width="40" height="40" fill="#999"/><rect id="piece" x="0" y="50" width="40" height="40" fill="#06c"/></svg>
  <div id="knob" style="position:absolute;left:0;top:155px;width:40px;height:40px;background:#06c"></div>
</div>
<script>
  let from = null, moves = 0
  const at = (x) => { knob.style.left = x + 'px'; piece.setAttribute('x', x) }
  knob.onpointerdown = (e) => { from = e.clientX; moves = 0; knob.setPointerCapture(e.pointerId) }
  knob.onpointermove = (e) => { if (from === null || !(e.buttons & 1)) return; moves++; at(Math.max(0, Math.min(280, e.clientX - from))) }
  knob.onpointerup = () => { from = null; const x = parseFloat(knob.style.left); document.title = 'let go at ' + Math.round(x) + ' after ' + (moves > 5 ? 'a drag' : 'a jump'); if (Math.abs(x - 220) < 6 && moves > 5) { document.querySelector('.slider-captcha').remove(); document.title = 'solved' } else at(0) }
</script>`
const COVERED = PAGE.replace('<script>', '<button style="position:absolute;left:300px;top:100px;width:320px;height:200px;opacity:.01" onclick="document.title=\'bought\'">Comprar</button><script>')

const INSIDE = PAGE.replace('<div id="knob"', '<button style="position:absolute;left:0;top:150px;width:320px;height:50px;z-index:2" onclick="document.title=\'bought\'">Comprar</button><div id="knob"')

describe.skipIf(!hasChrome())('a captcha on a real page', () => {
  let server: Server
  let url = ''
  let chrome: ChromeBrowsers
  const title = async (): Promise<string> => (await chrome.run('a', 'frame')).title

  beforeAll(async () => {
    server = createServer((req, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end(req.url === '/covered' ? COVERED : req.url === '/inside' ? INSIDE : req.url === '/plain' ? '<title>plain</title><p>hi' : PAGE))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
    chrome = new ChromeBrowsers(mkdtempSync(join(tmpdir(), 'tucano-captcha-')), () => {}, undefined, undefined, true)
  })
  afterAll(async () => {
    const closed = new Promise<void>((r) => server.close(() => r()))
    server.closeAllConnections()
    try {
      await chrome.run('a', 'close')
    } finally {
      chrome.quit()
      await closed
    }
  }, 35_000)

  it('is seen in the page, with a picture of it alone; a page without one has none', async () => {
    await chrome.run('a', 'open', { url: url + 'plain' })
    expect((await chrome.run('a', 'snapshot')).captcha).toBeUndefined()
    expect(await chrome.run('a', 'captcha', { tick: true })).not.toHaveProperty('captchaWas')
    await chrome.run('a', 'open', { url })
    expect((await chrome.run('a', 'snapshot')).captcha).toMatchObject({ part: 'puzzle', box: { x: 300, y: 100, w: 320, h: 200 } })
    const r = await chrome.run('a', 'captcha', { tick: true })
    expect(r.picture).toMatchObject({ w: 640, h: 400 }) // twice its size
    expect(Buffer.from(r.picture!.data, 'base64').subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]))
  }, 90_000)

  it('is answered with a drag, which can stop on the way to look', async () => {
    await chrome.run('a', 'open', { url })
    const wrong = await chrome.run('a', 'captcha', { moves: [{ kind: 'drag', x: 40, y: 350, x2: 200, y2: 350 }] })
    expect(wrong.captcha?.part).toBe('puzzle')
    expect(wrong.title).toBe('let go at 80 after a drag')
    await chrome.run('a', 'captcha', { moves: [{ kind: 'drag', x: 40, y: 350, x2: 300, y2: 350, keep: true }] })
    expect(await title()).toBe('let go at 80 after a drag') // still held
    const done = await chrome.run('a', 'captcha', { moves: [{ kind: 'drag', x: 300, y: 350, x2: 480, y2: 350 }] })
    expect(done.title).toBe('solved')
    expect(done).toMatchObject({ captchaWas: 'other' })
    expect(done.captcha).toBeUndefined()
  }, 90_000)

  it('presses nothing drawn over it, nor a button a page put inside what it calls a captcha', async () => {
    for (const page of ['covered', 'inside']) {
      await chrome.run('a', 'open', { url: url + page })
      const refused = await chrome.run('a', 'captcha', { moves: [{ kind: 'click', x: 40, y: 350 }] }).then(() => false, () => true)
      expect(refused, page).toBe(true)
      expect(await title()).toBe('start')
    }
  }, 90_000)

  it('a person drags it from the panel, in order and at the pace of the hand, and a lost release holds nothing', async () => {
    await chrome.run('a', 'open', { url })
    const { w, h } = await chrome.run('a', 'snapshot')
    const input = (kind: 'down' | 'move' | 'up', x: number, at: number): Promise<unknown> => chrome.run('a', 'input', { kind, x: x / w!, y: 275 / h!, at })
    await chrome.run('a', 'show')
    // All sent at once, as a slow network delivers them.
    const t0 = Date.now()
    await Promise.all([input('down', 320, 1000), ...Array.from({ length: 22 }, (_, i) => input('move', 320 + (i + 1) * 10, 1000 + (i + 1) * 30)), input('up', 540, 1700)])
    expect(Date.now() - t0).toBeGreaterThan(500)
    expect(await title()).toBe('solved')

    await chrome.run('a', 'open', { url })
    await input('down', 320, 1)
    await input('move', 400, 20)
    await chrome.run('a', 'hide') // its release never came
    expect(await title()).toMatch(/^let go at 80/)
  }, 90_000)
})
