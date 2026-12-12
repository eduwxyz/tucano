// npm run build && node scripts/check-desktop-ux.mjs on a desktop with a display. Uses an isolated temporary profile.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { runnerImport } from 'vite'
import { _electron as electron } from 'playwright'
const {
  module: { Db },
} = await runnerImport('./src/core/db.ts')
const dir = mkdtempSync(join(tmpdir(), 'ux-tucano-'))
const db = new Db(join(dir, 'tucano.db'))
const channels = [
  'produto',
  'design',
  'engenharia',
  'projetos-especiais',
  'geral',
  'suporte',
  'financeiro',
  'marketing',
  'vendas',
  'ideias',
  'lancamentos',
  'diretoria',
]
const order = ['design', 'engenharia', 'produto', ...channels.slice(3)]
db.setSettings({
  telemetry: false,
  language: 'pt',
  seenVersion: '0.4.0',
  workspaceName: 'Estúdio',
  onboarding: { done: true, workspaceManagerSeen: true },
  channelLayout: { loose: order, groups: [] },
})
db.saveAgent({
  id: 'lia',
  handle: 'lia',
  name: 'Lia',
  role: 'Produtos',
  color: 'sky',
  modelId: 'sonnet',
  effort: 'low',
  instructions: '',
  limit: 0,
  grants: {},
  memory: 'auto',
  archived: false,
  computer: false,
})
const owner = { kind: 'person', id: db.ownerId() },
  agent = { kind: 'agent', id: 'lia' },
  now = Date.now() - 1000 * 60 * 200
for (const id of channels) {
  db.createConversation({ id, kind: 'channel', name: id, members: ['lia'], threads: true })
  if (id === 'produto' || id === 'design') {
    for (let i = 0; i < 80; i++) {
      const ans = i % 2 === 1
      db.saveMessage({
        id: id + i,
        conversationId: id,
        at: now + i * 60000,
        author: ans ? agent : owner,
        text: ans
          ? '**Versão ' +
            i +
            '** pronta para revisão. Ajustei o menu de navegação, os cartões de produto e as mensagens de erro.\n\n- Prévia pronta\n- Próximo passo: validar o envio'
          : 'Lia, como está a entrega ' + (i + 1) + '?',
        run: ans ? { status: 'done', steps: [{ id: 'rev', label: 'Revisar o texto', status: 'done' }] } : undefined,
      })
    }
    for (let i = 0; i < 30; i++)
      db.saveMessage({
        id: id + 'reply' + i,
        conversationId: id,
        threadId: id + '78',
        at: now + (100 + i) * 60000,
        author: i % 2 ? owner : agent,
        text:
          i === 2
            ? 'Referência girassol4382, para as telas do lançamento.'
            : 'Podemos revisar a versão ' + i + ' do fluxo de cadastro e corrigir o texto dos botões?',
      })
  }
  db.markRead(id, owner.id)
}
db.saveArtifact({
  id: 'report',
  agentId: 'lia',
  conversationId: 'produto',
  messageId: 'produto79',
  kind: 'text',
  name: 'report.txt',
  title: 'Resultado QA',
  source: 'report.txt',
  size: 100,
  createdAt: Date.now(),
})
db.close()
const env = { ...process.env, TUCANO_DATA: dir, TUCANO_FAKE_ENGINES: '1', TUCANO_LOCALE: 'pt-BR' }
delete env.ELECTRON_RENDERER_URL
delete env.ELECTRON_RUN_AS_NODE
let app
try {
  app = await electron.launch({ args: ['.'], env })
  const win = await app.firstWindow()
  win.setDefaultTimeout(12000)

  await win.waitForSelector('.channel-row')
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
  await win.setViewportSize({ width: 1280, height: 820 })
  const channel = (id) => win.locator('.channel-row .nav-item').filter({ hasText: id }).first().click()
  await channel('produto')
  const reading = () => win.locator('.messages').first().evaluate(async (el) => {
    for (let frame = 0; frame < 8; frame++) await new Promise((done) => requestAnimationFrame(done))
    const top = el.getBoundingClientRect().top
    const row = [...el.querySelectorAll(':scope > [data-id]')].find((r) => r.getBoundingClientRect().bottom > top)
    return { id: row.dataset.id, offset: row.getBoundingClientRect().top - top }
  })
  await win.locator('.messages').first().evaluate((el) => { el.scrollTop -= 1130 })
  const before = await reading()
  await channel('design')
  await channel('produto')
  const after = await reading()
  assert.equal(after.id, before.id)
  assert.ok(Math.abs(after.offset - before.offset) < 2, JSON.stringify({ before, after }))
  console.log('reading position restored', after)
  await win.locator('.messages').first().evaluate((el) => { el.scrollTop = el.scrollHeight })

  await win.locator('.desktop-bar select').selectOption('compact')
  await win.waitForSelector('[data-density=compact]')
  await win.keyboard.press(mod + '+Shift+b')
  await win.waitForSelector('.desk-rail')
  await win.keyboard.press(mod + '+Shift+b')
  await win.keyboard.press(mod + '+Shift+f')
  await win.waitForSelector('.is-focused')
  await win.keyboard.press(mod + '+Shift+f')
  await win.locator('.desktop-bar [title*="Adicionar aos"]').click()
  await win.waitForSelector('.desk-pins')
  await win.keyboard.press(mod + '+/')
  await win.getByText('Atalhos de teclado').first().waitFor()
  await win.keyboard.press('Escape')
  await win.keyboard.press(mod + '+f')
  await win.fill('.search input', 'girassol4382')
  await win.waitForSelector('.search__hit')
  assert.equal(await win.locator('.search__hit').count(), 1)
  assert.match(await win.locator('.search__hit').textContent(), /produto/)
  await win.keyboard.press('Escape')
  await channel('design')
  await win.keyboard.press(mod + '+k')
  await win.keyboard.press('Escape')
  console.log('layout, favorite, shortcuts, scoped search passed')
  await win.locator('.desk-bell').click()
  await win.waitForSelector('.desk-event')
  await win.locator('.desk-sections button').nth(2).click()
  await win.getByText('Resultado QA', { exact: true }).waitFor()
  await win.keyboard.press('Escape')
  await win.locator('.channel-row [data-drop-chat="produto"]').evaluate((el) => {
    const dt = new DataTransfer()
    dt.items.add(new File(['hello'], 'drop-test.txt', { type: 'text/plain' }))
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
  })
  await win.waitForSelector('.composer__file-name')
  assert.equal(await win.locator('.composer__file-name').count(), 1)
  await win.keyboard.press('Control+Tab')
  await win.waitForSelector('.channel-row [data-drop-chat="design"].is-active')
  assert.equal(await win.locator('.composer__file-name').count(), 0)
  await win.locator('.desk-tab [title="produto"]').click()
  await win.waitForSelector('.composer__file-name')
  await win.setViewportSize({ width: 900, height: 600 })
  await win.keyboard.press(mod + '+f')
  await win.fill('.search input', 'girassol4382')
  await win.locator('.search__hit').first().click()
  await win.waitForSelector('.side-panel .is-flash[data-id="produtoreply2"]')
  assert.ok(
    await win
      .locator('.conversation')
      .first()
      .evaluate((el) => el.clientWidth >= 400),
  )
  await win.keyboard.press('Escape')
  await app.close()
  app = await electron.launch({ args: ['.'], env })
  const re = await app.firstWindow()
  await re.waitForSelector('.desk-tab', { timeout: 12000 })
  assert.equal(await re.locator('.desk-tab').count(), 2)
  assert.equal(await re.locator('.desk-pins .nav-item').count(), 1)
  assert.equal(await re.locator('.desktop-bar select').inputValue(), 'compact')
  await re.locator('.desk-tab [title="produto"] + button').click()
  await re.waitForSelector('.channel-row [data-drop-chat="design"].is-active')
  console.log('activity, delivery, file draft isolation, tabs, resume passed')
} finally {
  await app?.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
}
