import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ChromeBrowsers, hasChrome } from '../src/core/chrome'

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
// A page that never stops moving, like a shop's banner or a loading bar.
const MOVING = `<!doctype html><title>moving</title><style>@keyframes s{to{transform:rotate(1turn)}}div{width:200px;height:200px;background:linear-gradient(red,blue);animation:s 1s linear infinite}</style><div></div>`

describe.skipIf(!hasChrome())('the live picture of an agent’s Chrome', () => {
  let server: Server
  let url = ''
  let chrome: ChromeBrowsers
  let wanted = true
  let frames = 0

  beforeAll(async () => {
    server = createServer((_req, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end(MOVING))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
    chrome = new ChromeBrowsers(mkdtempSync(join(tmpdir(), 'tucano-chrome-')), () => {}, undefined, () => (frames++, wanted))
  })

  afterAll(() => {
    chrome.quit()
    server.closeAllConnections()
    server.close()
  })

  it('is sent while someone wants it, stops when nobody does, and comes back when asked', async () => {
    await chrome.run('ada', 'open', { url })
    frames = 0
    await expect.poll(() => frames, { timeout: 20_000 }).toBeGreaterThan(5)

    wanted = false
    await wait(1000) // the ones on their way
    frames = 0
    await wait(5000) // today's slow pace would send at least two
    expect(frames).toBe(0)
    // What the agent does goes on without it, picture of the screen included.
    const r = await chrome.run('ada', 'frame')
    expect(r.title).toBe('moving')
    expect(r.frame).toBeTruthy()

    wanted = true
    chrome.cast('ada')
    chrome.cast('ada') // asked again while it is on: nothing more
    await expect.poll(() => frames, { timeout: 20_000 }).toBeGreaterThan(5)
    chrome.cast('nobody') // no Chrome of its own: none is started for a picture
    expect(chrome.running('nobody')).toBe(false)
  }, 90_000)
})
