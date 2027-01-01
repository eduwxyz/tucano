import { mkdtempSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Browser } from '../src/core/browser'
import { ChromeBrowsers, hasChrome } from '../src/core/chrome'
import { Db } from '../src/core/db'
import type { Agent } from '../src/shared/types'

// Buttons a page draws as plain boxes, on a real Chrome: a script listens to them, and nothing in the page's
// markup says so. A store picker like that kept an agent out of an ERP (2026-12-30).
const did = (what: string): string => `document.title='${what}'`
const on = (id: string, what: string): string => `document.getElementById('${id}').addEventListener('click', (e) => { e.stopPropagation(); ${did(what)} });`
const page = (body: string, script = ''): string => `<!doctype html><meta charset=utf-8><title>start</title><style>body{margin:0;font:16px sans-serif}.hand{cursor:pointer}</style>${body}<script>${script}</script>`

const PAGES: Record<string, string> = {
  store: page(
    `<button>Vendas</button><a href="#fiscal">Fiscal</a>
     <div id=store class=hand style="width:240px;padding:10px"><span>FISCAL - E. SANTO</span> <i></i></div>
     <ul id=list class=hand style="display:none"><li>MATRIZ RJ</li><li class=on>FISCAL - E. SANTO (atual)</li></ul>`,
    `store.addEventListener('click', () => { list.style.display = 'block' }); list.addEventListener('click', (e) => { document.title = 'store: ' + e.target.textContent })`
  ),
  card: page(
    `<div id=card class=hand style="position:relative;width:400px;height:200px">Pedido 123<button id=del style="position:absolute;left:100px;top:50px;width:200px;height:100px">Excluir</button></div>
     <div class=hand style="width:200px"><button id=go style="width:200px">Continuar</button></div>
     <label class=hand><input type=checkbox id=seen> Lembrar</label>
     <label class=hand><input type=checkbox id=unseen style="display:none"> Aceito receber</label>
     <div id=long class=hand>${'Detalhes do pedido, com o que veio nele. '.repeat(4)}Pagar agora</div>`,
    on('card', 'opened') + on('del', 'deleted') + on('long', 'paid')
  ),
  everywhere: page('<style>body{cursor:pointer}</style><p>Um texto</p><div>Outro</div><button>Entrar</button>'),
  points: page(
    `<canvas id=map width=300 height=100 style="display:block"></canvas>
     <div id=plain style="width:300px;height:50px">Trocar de loja</div>
     <div id=buy style="width:300px;height:50px">Comprar</div>
     <div id=row class=hand style="width:300px;height:50px"><span style="display:inline-block;width:200px">Pedido 9</span><svg id=bin width=40 height=40><rect width=40 height=40 /></svg></div>
     <iframe style="display:block;border:0;width:300px;height:60px" srcdoc="<button style='width:300px;height:60px'>Dentro</button>"></iframe>
     <div style="height:3000px"></div>`,
    on('map', 'map') + on('plain', 'switched') + on('buy', 'bought') + on('row', 'row') + on('bin', 'binned')
  )
}

const lia = { id: 'a', name: 'Lia', handle: 'lia', role: '', color: 'rose', instructions: '', modelId: 'opus', effort: 'high', limit: 1, used: 0, grants: {}, memory: 'read', computer: false, browser: true, archived: false } as Agent
const ctx = { conversationId: 'c1', messageId: 'm1' }

describe.skipIf(!hasChrome())('clicking what a page shows, on a real page', () => {
  let server: Server
  let url = ''
  let chrome: ChromeBrowsers
  let browser: Browser
  const open = (name: string): Promise<unknown> => browser.call(lia, 'browser_open', { url: url + name }, ctx)
  const click = (args: Record<string, unknown>): ReturnType<Browser['call']> => browser.call(lia, 'browser_click', args, ctx)
  const look = (): ReturnType<Browser['call']> => browser.call(lia, 'browser_screenshot', {}, ctx)
  const title = async (): Promise<string> => (await chrome.run('a', 'frame')).title
  const listed = async (): Promise<string[]> => (await chrome.run('a', 'snapshot')).elements!.map((e) => `${e.role} ${e.label}`)
  const text = (o: Awaited<ReturnType<Browser['call']>>): string => o.result.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n')

  beforeAll(async () => {
    server = createServer((req, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end(PAGES[(req.url ?? '').slice(1)] ?? ''))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
    const dataDir = mkdtempSync(join(tmpdir(), 'tucano-click-'))
    chrome = new ChromeBrowsers(join(dataDir, 'chrome'), () => {}, undefined, undefined, true)
    const db = new Db(join(dataDir, 'test.db'))
    db.saveAgent(lia)
    browser = new Browser({ host: (lane, op, args) => chrome.run(lane, op, args), db, dataDir, emit: () => {}, me: () => 'Edu' })
  }, 60_000)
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

  it('lists a box the cursor turns into a hand over, by its words, and each item of a list like that', async () => {
    await open('store')
    expect(await listed()).toEqual(['botão Vendas', 'link Fiscal', 'item FISCAL - E. SANTO'])
    expect((await click({ target: 'FISCAL - E. SANTO' })).approval).toBeUndefined()
    expect(await listed()).toContain('item MATRIZ RJ')
    await click({ target: 'MATRIZ RJ' })
    expect(await title()).toBe('store: MATRIZ RJ')
    // What the page calls a control still wins over what only looks like one.
    expect((await click({ target: 'Fiscal' })).detail).toBe('Fiscal')
  }, 90_000)

  it('never presses a real button inside the box it was asked to click, and judges the box by all its words', async () => {
    await open('card')
    const all = await listed()
    expect(all).toContain('item Pedido 123 Excluir')
    expect(all.filter((l) => l.endsWith('Continuar'))).toEqual(['botão Continuar']) // the wrapping is not a second one
    expect(all.filter((l) => /Lembrar/.test(l))).toEqual([]) // its checkbox is on the list
    expect(all).toContain('item Aceito receber') // this one's is hidden: the label is what there is
    const ask = await click({ target: 'Pedido 123 Excluir' })
    expect(ask.approval?.args).toMatchObject({ target: 'Pedido 123 Excluir', loose: true })
    expect((await browser.approved(lia, ask.approval!.args)).ok).toBe(true)
    expect(await title()).toBe('opened')
    const cut = (await chrome.run('a', 'snapshot')).elements!.find((e) => e.label.startsWith('Detalhes'))!
    expect(cut.label).not.toContain('Pagar')
    expect((await click({ target: `#${cut.ref}` })).approval).toBeTruthy()
    expect(await title()).toBe('opened')
  }, 90_000)

  it('a page with the hand over all of it lists only its controls', async () => {
    await open('everywhere')
    expect(await listed()).toEqual(['botão Entrar'])
  }, 90_000)

  it('clicks a point of the last picture, judged by the words of the page under it', async () => {
    await open('points')
    expect(text(await click({ x: 20, y: 120 }))).toContain('browser_screenshot') // no picture yet
    expect(await title()).toBe('start')
    expect(text(await look())).toMatch(/1\d{3}×\d{3}/)
    const safe = await click({ x: 20, y: 120, reason: 'x' })
    expect(safe.approval).toBeUndefined()
    expect(safe.detail).toBe('Trocar de loja')
    expect(await title()).toBe('switched')
    expect((await click({ x: 20, y: 120 })).result.isError).toBe(true) // it acted: the picture is old
    for (const [at, what] of [[{ x: 20, y: 170 }, 'Comprar'], [{ x: 20, y: 20 }, 'ponto sem nome'], [{ x: 220, y: 225 }, 'ponto sem nome'], [{ x: 50, y: 280 }, 'ponto sem nome']] as const) {
      await look()
      const r = await click({ ...at, reason: 'é só abrir' })
      expect(r.approval?.detail, JSON.stringify(at)).toContain(what)
    }
    expect(await title()).toBe('switched') // nothing went ahead
    await look()
    expect((await click({ x: 5000, y: 20 })).result.isError).toBe(true)
    await look()
    await browser.call(lia, 'browser_scroll', { direction: 'down' }, ctx)
    expect((await click({ x: 20, y: 120 })).result.isError).toBe(true)
  }, 90_000)

  it('an approved point is clicked only while the same thing is there', async () => {
    await open('points')
    await look()
    const ask = await click({ x: 220, y: 225 })
    const tab = (chrome as unknown as { tabs: Map<string, { run(code: string): Promise<unknown>; cmd(m: string, p: object): Promise<unknown> }> }).tabs.get('a')!
    await tab.run(`document.getElementById('plain').style.height = '10px'`)
    expect((await browser.approved(lia, ask.approval!.args)).ok).toBe(false)
    expect(await title()).toBe('start')
    await tab.run(`document.getElementById('plain').style.height = '50px'`)
    expect((await browser.approved(lia, ask.approval!.args)).ok).toBe(true)
    expect(await title()).toBe('binned')
  }, 90_000)

  it('a sharper screen gives the same picture, so a point lands where it shows', async () => {
    await open('points')
    const tab = (chrome as unknown as { tabs: Map<string, { cmd(m: string, p: object): Promise<unknown> }> }).tabs.get('a')!
    await tab.cmd('Emulation.setDeviceMetricsOverride', { width: 1000, height: 600, deviceScaleFactor: 2, mobile: false })
    try {
      const pic = (await look()).result.content.find((c) => c.type === 'image') as { data: string }
      const jpeg = Buffer.from(pic.data, 'base64')
      const sof = jpeg.findIndex((b, i) => b === 0xff && [0xc0, 0xc2].includes(jpeg[i + 1]!))
      expect([jpeg.readUInt16BE(sof + 7), jpeg.readUInt16BE(sof + 5)]).toEqual([1000, 600])
      await click({ x: 20, y: 120 })
      expect(await title()).toBe('switched')
    } finally {
      await tab.cmd('Emulation.clearDeviceMetricsOverride', {})
    }
  }, 90_000)
})
