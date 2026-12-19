// Rendered proof for the two choices on a one-action reply: Proceed and Propose alternative sit
// side by side at the same size, the alternative is outlined, and either click closes both into one
// done state. Each scenario gets its own scratch data dir and a launched test build; the live
// driver profile is never opened. Run after `npm run build`:
// node scripts/screens-proceed-alternative.mjs
import { _electron as electron } from 'playwright'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const out = process.argv[2] ?? 'C:/tmp/frames/proceed-alternative'
mkdirSync(out, { recursive: true })
const PROPOSAL = 'They’re still sitting there unstaged; say the word and I’ll restore all six, one branch each.'

const rgb = (hex) => {
  const h = hex.replace('#', '')
  return `rgb(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)})`
}

const scenario = async (name, clickAria, doneLabel, doneAria) => {
  const data = mkdtempSync(join(tmpdir(), `tucano-proceed-alt-${name}-`))
  const env = { ...process.env, TUCANO_DATA: data, TUCANO_SEED: '1', TUCANO_FAKE_ENGINES: '1', TUCANO_TELEMETRY: 'off', TUCANO_LOCALE: 'en-US' }
  const errors = []
  const id = `m-proceed-alt-${name}`

  // Seed in a throwaway data dir: a finished reply that offered exactly one action.
  const seed = await electron.launch({ args: ['.'], env })
  try {
    await seed.firstWindow().then((w) => w.waitForSelector('.sidebar', { timeout: 60_000 }))
  } finally {
    await seed.close()
  }
  const dbFile = join(data, 'tucano.db')
  const db = new DatabaseSync(dbFile)
  const agent = db.prepare("SELECT id FROM agents WHERE handle = 'lia' LIMIT 1").get()
  const channel = db.prepare("SELECT id FROM conversations WHERE kind = 'channel' AND name IN ('engineering', 'engenharia') LIMIT 1").get()
  if (!agent || !channel) throw new Error('seeded workspace has no Lia or engineering channel')
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('proceedButton', 'true')
  const at = Date.now() - 60_000
  db.prepare('INSERT INTO messages (id, conversation_id, author_kind, author_id, text, at, run) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    id, channel.id, 'agent', agent.id, PROPOSAL, at,
    JSON.stringify({ status: 'done', steps: [], depth: 1, endedAt: at, questions: [{ question: PROPOSAL, kind: 'text', proceed: true }], proceedOpen: true })
  )
  const peopleBefore = db.prepare("SELECT count(*) AS n FROM messages WHERE author_kind = 'person'").get().n
  db.close()

  const app = await electron.launch({ args: ['.'], env })
  try {
    const win = await app.firstWindow()
    win.on('pageerror', (e) => errors.push(String(e)))
    win.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    const opened = { visible: await win.evaluate(() => document.visibilityState === 'visible'), title: await win.title() }
    await win.setViewportSize({ width: 1440, height: 900 })
    await win.waitForSelector('.sidebar', { timeout: 60_000 })
    await win.click('.nav-item:has-text("engineering"), .nav-item:has-text("engenharia")')
    await win.waitForSelector('.proceed button', { timeout: 30_000 })
    await win.waitForTimeout(600)

    const measure = async () => {
      const widget = win.locator('.proceed')
      await widget.scrollIntoViewIfNeeded()
      return widget.evaluate((node) => {
        const buttons = [...node.querySelectorAll('button')]
        const root = getComputedStyle(document.documentElement)
        const read = (el) => {
          const r = el.getBoundingClientRect()
          const cs = getComputedStyle(el)
          return {
            label: el.textContent?.trim() ?? null,
            aria: el.getAttribute('aria-label'),
            className: el.className,
            disabled: el.disabled,
            height: Math.round(r.height),
            width: Math.round(r.width),
            top: Math.round(r.top),
            padding: cs.paddingLeft + ' / ' + cs.paddingRight,
            fontWeight: cs.fontWeight,
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
            borderRadius: cs.borderTopLeftRadius,
            background: cs.backgroundColor,
            borderColor: cs.borderTopColor,
            color: cs.color
          }
        }
        return {
          containerWidth: Math.round(node.getBoundingClientRect().width),
          widgets: document.querySelectorAll('.proceed').length,
          buttons: buttons.length,
          controls: node.querySelectorAll('button, input, select, textarea, a').length,
          first: buttons[0] ? read(buttons[0]) : null,
          second: buttons[1] ? read(buttons[1]) : null,
          accent: root.getPropertyValue('--accent').trim(),
          sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth
        }
      })
    }

    const shot = async (suffix) => {
      await win.screenshot({ path: join(out, `${name}-${suffix}.png`) })
    }

    const before1440 = await measure()
    await shot('before-1440')
    await win.setViewportSize({ width: 420, height: 900 })
    await win.waitForTimeout(500)
    const before420 = await measure()
    await shot('before-420')

    await win.click(`.proceed button[aria-label="${clickAria}"]`)
    await win.waitForSelector('.proceed button[disabled]', { timeout: 30_000 })
    await win.waitForTimeout(500)
    const after420 = await measure()
    await shot('after-420')
    await win.setViewportSize({ width: 1440, height: 900 })
    await win.waitForTimeout(500)
    const after1440 = await measure()
    await shot('after-1440')

    const check = new DatabaseSync(dbFile, { readOnly: true })
    const peopleAfter = check.prepare("SELECT count(*) AS n FROM messages WHERE author_kind = 'person'").get().n
    const stored = JSON.parse(check.prepare('SELECT run FROM messages WHERE id = ?').get(id).run)
    check.close()

    const pair = (m) => ({
      twoButtons: m.buttons === 2 && m.controls === 2 && !!m.first && !!m.second,
      sameRow: !!m.first && !!m.second && Math.abs(m.first.top - m.second.top) <= 2,
      equalHeight: !!m.first && !!m.second && m.first.height === m.second.height,
      equalWidth: !!m.first && !!m.second && m.first.width === m.second.width,
      sameShape: !!m.first && !!m.second && m.first.height === 36 && m.first.padding === m.second.padding && m.first.fontWeight === m.second.fontWeight && m.first.borderRadius === m.second.borderRadius,
      filledProceed: !!m.first && m.first.background === rgb(m.accent) && m.first.aria === 'Approve the proposed next step',
      outlinedAlternative: !!m.second && m.second.background === 'rgba(0, 0, 0, 0)' && m.second.borderColor === rgb(m.accent) && m.second.color === rgb(m.accent) && m.second.aria === 'Propose an alternative solution',
      noSidewaysOverflow: m.sideways <= 1
    })
    const done = (m) => ({
      oneButton: m.buttons === 1 && m.controls === 1 && !!m.first,
      disabled: !!m.first && m.first.disabled === true,
      label: m.first?.label ?? null,
      aria: m.first?.aria ?? null,
      expectedLabel: m.first?.label === doneLabel,
      expectedAria: m.first?.aria === doneAria,
      noSidewaysOverflow: m.sideways <= 1
    })

    return {
      dataDir: data,
      opened,
      before: { wide1440: before1440, narrow420: before420 },
      after: { wide1440: after1440, narrow420: after420 },
      pair: { wide1440: pair(before1440), narrow420: pair(before420) },
      done: { narrow420: done(after420), wide1440: done(after1440) },
      storedCard: { proceedOpen: stored.proceedOpen ?? null, proceedAlternative: stored.proceedAlternative ?? null, answeredText: stored.answers?.[0]?.text ?? null, answeredBy: stored.answeredBy ?? null },
      noUserMessageAdded: peopleAfter === peopleBefore,
      peopleMessages: { before: peopleBefore, after: peopleAfter },
      errors: errors.length ? errors : 'none',
      verdict: {
        windowOpened: opened.visible === true && /Tucano/.test(opened.title),
        bothButtonsAtBothWidths: [pair(before1440), pair(before420)].every((p) => Object.values(p).every(Boolean)),
        doneAfterClickAtBothWidths: [done(after420), done(after1440)].every((d) => Object.values(d).every(Boolean)),
        noUserMessageAdded: peopleAfter === peopleBefore,
        cardClosed: stored.proceedOpen === undefined,
        alternativeMarked: name !== 'alternative' || stored.proceedAlternative === true,
        noPageErrors: errors.length === 0
      }
    }
  } finally {
    await app.close()
  }
}

const frames = {
  proposal: PROPOSAL,
  scenarios: {}
}
for (const [name, aria, label, doneAria] of [
  ['proceed', 'Approve the proposed next step', 'Approved', 'Approved'],
  ['alternative', 'Propose an alternative solution', 'Alternative proposed', 'Alternative proposed']
]) {
  frames.scenarios[name] = await scenario(name, aria, label, doneAria)
}
frames.verdict = Object.fromEntries(Object.entries(frames.scenarios).map(([name, s]) => [name, Object.values(s.verdict).every(Boolean)]))
writeFileSync(join(out, 'frames.json'), JSON.stringify(frames, null, 2))
writeFileSync(join(out, 'README.md'), `# Proceed / Propose alternative proof

Run \`npm run build\` in the tree under test, then \`node scripts/screens-proceed-alternative.mjs\`.
Each scenario launches a test build with a scratch \`TUCANO_DATA\`, fake engines and telemetry off.
The live driver profile is never opened.

- \`proceed-before-*.png\`, \`alternative-before-*.png\`: both buttons at 1440x900 and 420x900.
- \`proceed-after-*.png\`, \`alternative-after-*.png\`: the single done state after each click.
- \`frames.json\`: measured height, width, padding, weight, radius, colours, overflow, stored card and page errors.

All values under \`verdict\` must be true for the change to count as proved.
`)
console.log(JSON.stringify({ verdict: frames.verdict, scenarios: frames.scenarios }, null, 2))
