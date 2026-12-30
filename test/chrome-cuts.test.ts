// What the agent reads of a page is cut inside the page, by the code the app
// sends there (src/shared/page.ts). Here that code runs in a real Chrome.
import { mkdtempSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ChromeBrowsers, hasChrome } from '../src/core/chrome'
import type { BrowserReply } from '../src/shared/types'
import { keptAt, longAt } from './helpers/cuts'

const NAME = 100
const VALUE = 80
const WORDS = 1200

const names = longAt(NAME)
const values = longAt(VALUE)
const words = longAt(WORDS)

// Each address has the emoji in another place: before, across and after.
const pageAt = (at: number): string => `<!doctype html><meta charset="utf-8">
  <title>cuts</title><p>${words[at]}</p>
  <button aria-label="${names[at]}">x</button>
  <input aria-label="Field" value="${values[at]}">
  <div contenteditable="true" aria-label="Box">${values[at]}</div>
  <form><input aria-label="Sends"><button>${names[at]}</button></form>`

const listen = (server: Server): Promise<string> =>
  new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve(`http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`)
    })
  })

describe.skipIf(!hasChrome())('what is cut inside a page', () => {
  let server: Server
  let chrome: ChromeBrowsers
  let pages: BrowserReply[] = []

  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8')
      response.end(pageAt(Number(request.url?.slice(1)) || 0))
    })
    const site = await listen(server)
    chrome = new ChromeBrowsers(mkdtempSync(join(tmpdir(), 'tucano-chrome-cuts-')), () => {})
    // One page after the other, in the same tab.
    const read = async (at: number): Promise<BrowserReply> => {
      await chrome.run('ada', 'open', { url: `${site}/${at}` })
      return await chrome.run('ada', 'snapshot')
    }
    pages = [await read(0), await read(1), await read(2)]
  }, 90_000)

  afterAll(() => {
    chrome.quit()
    server.close()
  })

  const field = (label: string) => pages.map((page) => page.elements?.find((one) => one.label === label))

  it('keeps no half of an emoji in the name of a button', () => {
    const buttons = pages.map((page) => page.elements?.find((one) => one.label.startsWith('x'))?.label)
    expect(buttons).toStrictEqual(keptAt(NAME))
  })

  it('nor in what a field has, typed or edited in place', () => {
    expect(field('Field').map((one) => one?.value)).toStrictEqual(keptAt(VALUE))
    expect(field('Box').map((one) => one?.value)).toStrictEqual(keptAt(VALUE))
  })

  it('nor in the name of the button a field sends with', () => {
    expect(field('Sends').map((one) => one?.submits)).toStrictEqual(keptAt(NAME))
  })

  it("nor in how the page's words start", () => {
    expect(pages.map((page) => page.signs?.words)).toStrictEqual(keptAt(WORDS))
  })
})
