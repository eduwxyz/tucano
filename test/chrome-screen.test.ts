import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ChromeBrowsers, hasChrome } from '../src/core/chrome'
import { findXvfb } from '../src/core/display'
import { setLang } from '../src/shared/lang'

// Only where there is a screen in memory: Linux with Xvfb, as in the server's image.
describe.skipIf(!hasChrome() || !findXvfb())('the browsers of a server', () => {
  it('are windows from the start, in the workspace’s language, and one under another still answers at once', async () => {
    const asked: string[] = []
    const web = createServer((req, res) => {
      asked.push(String(req.headers['accept-language']))
      res.writeHead(200, { 'content-type': 'text/html' }).end(`<title>x</title><button style="position:fixed;left:200px;top:300px;width:200px;height:80px" onclick="document.title='pressed'">go</button>`)
    })
    await new Promise<void>((r) => web.listen(0, '127.0.0.1', r))
    const url = `http://127.0.0.1:${(web.address() as AddressInfo).port}/`
    setLang('pt')
    const chrome = new ChromeBrowsers(mkdtempSync(join(tmpdir(), 'tucano-screen-')), () => {}, undefined, () => true, true)
    try {
      for (const lane of ['under', 'over']) expect(await chrome.run(lane, 'open', { url })).toMatchObject({ headful: true, shown: false })
      expect(asked[0]).toMatch(/^pt-BR,pt/)
      const tab = (chrome as unknown as { tabs: Map<string, { press(at: { x: number; y: number }): Promise<void>; run<T>(code: string): Promise<T> }> }).tabs.get('under')!
      const t = Date.now()
      await tab.press({ x: 300, y: 340 })
      expect(Date.now() - t).toBeLessThan(4000) // covered and asleep, it took 5 s for each move of the mouse
      expect((await chrome.run('under', 'snapshot')).title).toBe('pressed')
      expect(await tab.run('[document.visibilityState, screen.width >= outerWidth, matchMedia("(hover: hover)").matches]')).toEqual(['visible', true, true])
    } finally {
      for (const lane of ['under', 'over']) await chrome.run(lane, 'close').catch(() => {})
      chrome.quit()
      web.closeAllConnections()
      web.close()
    }
  }, 120_000)
})
