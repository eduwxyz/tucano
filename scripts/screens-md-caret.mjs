// Launched proof for the composer Markdown caret fix. Build first, then run
// `node scripts/screens-md-caret.mjs <out-dir> <driver|pr>`. Each viewport gets its own temporary
// data directory and Electron profile; nothing touches the installed app or its live profile.
import { _electron as electron } from 'playwright'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const out = process.argv[2] ?? 'C:/tmp/frames/md-caret'
const surface = process.argv[3] ?? 'driver'
const sizes = [[1280, 820], [1360, 880], [420, 820], [360, 700]]
const report = { surface, head: process.env.PROOF_HEAD ?? '', cases: [] }

const measure = () => `(() => {
  const field = document.querySelector('.composer textarea')
  const mirror = document.querySelector('.composer__mirror')
  if (!field || !mirror) return { ready: false }
  const source = field.value
  const drawn = mirror.textContent ?? ''
  const caret = field.selectionStart ?? source.length
  const before = source.slice(0, caret)
  const line = before.split('\\n').length - 1
  const col = before.length - (before.lastIndexOf('\\n') + 1)
  const lines = drawn.split('\\n')
  const walker = document.createTreeWalker(mirror, NodeFilter.SHOW_TEXT)
  let left = caret
  let rect = null
  let offset = -1
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (left <= node.data.length) {
      offset = caret
      const range = document.createRange()
      range.setStart(node, Math.min(left, node.data.length))
      range.setEnd(node, Math.min(left + 1, node.data.length))
      const r = range.getBoundingClientRect()
      rect = { x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, w: Math.round(r.width * 10) / 10 }
      break
    }
    left -= node.data.length
  }
  const f = field.getBoundingClientRect()
  const m = mirror.getBoundingClientRect()
  return {
    ready: true, focus: document.activeElement === field, caret, mirrorOffsetAtCaret: offset,
    line, col, visualLine: lines[line] ?? '', source, drawn,
    sourceMatchesMirror: drawn === source + '\\n',
    sourceLines: source.split('\\n').length + 1, mirrorLines: lines.length,
    sourceBlankLines: source.split('\\n').filter((x) => x === '').length,
    mirrorBlankLines: lines.filter((x) => x === '').length,
    caretRect: rect,
    fieldRect: { x: Math.round(f.x), y: Math.round(f.y), w: Math.round(f.width), h: Math.round(f.height) },
    mirrorRect: { x: Math.round(m.x), y: Math.round(m.y), w: Math.round(m.width), h: Math.round(m.height) },
    scrollOverflow: {
      document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      field: field.scrollWidth - field.clientWidth,
      mirror: mirror.scrollWidth - mirror.clientWidth
    }
  }
})()`

const readout = (m) => `(() => {
  let el = document.getElementById('caret-probe-readout')
  if (!el) {
    el = document.createElement('div')
    el.id = 'caret-probe-readout'
    el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;background:#111c;color:#fff;font:11px monospace;padding:6px;white-space:pre;max-width:calc(100vw - 16px);pointer-events:none'
    document.body.appendChild(el)
  }
  const m = ${JSON.stringify(m)}
  el.textContent = [
    'caret=' + m.caret + ' mirrorOffset=' + m.mirrorOffsetAtCaret + ' line=' + m.line + ' col=' + m.col,
    'visualLine=' + JSON.stringify(m.visualLine),
    'mirror=source+NL ' + m.sourceMatchesMirror + ' lines ' + m.sourceLines + '/' + m.mirrorLines + ' blanks ' + m.sourceBlankLines + '/' + m.mirrorBlankLines,
    'caretRect=' + JSON.stringify(m.caretRect) + ' field=' + JSON.stringify(m.fieldRect),
    'scrollOverflow=' + JSON.stringify(m.scrollOverflow) + ' focus=' + m.focus
  ].join('\\n')
})()`

for (const [width, height] of sizes) {
  const size = `${width}x${height}`
  const dir = join(out, surface, size)
  mkdirSync(dir, { recursive: true })
  const scratch = mkdtempSync(join(tmpdir(), `mdcaret-${surface}-`))
  const data = join(scratch, 'data')
  const profile = join(scratch, 'profile')
  mkdirSync(data, { recursive: true })
  mkdirSync(profile, { recursive: true })
  const errors = []
  const steps = {}
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${profile}`],
    env: { ...process.env, TUCANO_DATA: data, TUCANO_SEED: '1', TUCANO_FAKE_ENGINES: '1', TUCANO_LOCALE: 'en-US' },
    recordVideo: { dir: join(dir, 'video'), size: { width, height } }
  })
  try {
    const win = await app.firstWindow()
    win.on('pageerror', (e) => errors.push(`pageerror: ${String(e)}`))
    win.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`) })
    await win.setViewportSize({ width, height })
    await win.waitForSelector('.composer textarea', { timeout: 45000 })
    if (await win.locator('.modal').count()) {
      await win.locator('.modal input').first().fill('Probe')
      await win.locator('.modal button').last().click()
    }
    const snap = async (name) => {
      const m = await win.evaluate(measure())
      steps[name] = m
      await win.evaluate(readout(m))
      await win.screenshot({ path: join(dir, `${name}.png`) })
    }
    await win.locator('.composer textarea').click()
    await snap('01-heading')
    await win.keyboard.type('# Titulo')
    await snap('02-heading-typed')
    await win.keyboard.press('Shift+Enter')
    await win.keyboard.type('texto normal')
    await snap('03-normal-text')
    await win.keyboard.press('ArrowUp')
    await snap('03b-caret-on-heading-line')
    await win.keyboard.press('ArrowDown')
    await win.keyboard.press('End')
    await win.keyboard.press('Shift+Enter')
    await win.keyboard.type('outra palavra')
    await snap('04-after-shortcut')
    await win.keyboard.press('Control+A')
    await win.keyboard.type('```')
    await win.keyboard.press('Shift+Enter')
    await win.keyboard.type('codigo')
    await win.keyboard.press('Shift+Enter')
    await win.keyboard.type('```')
    await win.keyboard.press('Shift+Enter')
    await win.keyboard.type('depois do bloco')
    await snap('05-fence-then-text')
    await win.keyboard.press('Control+A')
    await win.keyboard.type('# Titulo')
    await win.keyboard.press('Enter')
    await win.waitForTimeout(1500)
    await snap('06-after-send')
    const head = win.locator('.work-drawer__head')
    if (await head.count() && (await head.getAttribute('aria-expanded')) === 'false') await head.click()
    await win.waitForSelector('.work-row__text', { timeout: 20000 })
    const rows = await win.locator('.work-row__text').allInnerTexts()
    steps.drawerRows = rows
    await snap('07-drawer-row')
    report.cases.push({ size, scratch, steps, errors })
    const shot = steps['04-after-shortcut'] || {}
    console.log(JSON.stringify({ surface, size, focus: shot.focus, source: shot.source, visualLine: shot.visualLine, sourceMatchesMirror: shot.sourceMatchesMirror, overflow: shot.scrollOverflow, caret: shot.caret, mirrorOffsetAtCaret: shot.mirrorOffsetAtCaret, rows, errors }, null, 2))
  } finally {
    await app.close()
  }
}
writeFileSync(join(out, surface, 'frames.json'), JSON.stringify(report, null, 2))
