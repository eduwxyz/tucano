// Launched proof for the video attachment card and the YouTube preview card.
// Runs from an isolated worktree only: throwaway TUCANO_DATA, throwaway Electron profile,
// a generated WebM fixture and message rows the seed data never had.
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

const out = resolve(process.argv[2] ?? 'frames/video-preview')
const surface = JSON.parse(readFileSync(resolve('package.json'), 'utf8')).name
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const data = mkdtempSync(join(tmpdir(), `tucano-vp-data-${surface}-`))
const profile = mkdtempSync(join(tmpdir(), `tucano-vp-profile-${surface}-`))
const fixture = join(data, 'clip-source.webm')
const YT = 'dQw4w9WgXcQ'
const BAD = 'https://www.youtube.com/watch?v=bad'
const manifest = { surface, sha, out, data, profile, frameSizes: [], checks: {}, pageErrors: [], consoleErrors: [] }
mkdirSync(out, { recursive: true })

const ffmpeg = process.env.FFMPEG ?? 'ffmpeg'
execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=480x270:rate=12', '-t', '6', '-c:v', 'libvpx-vp9', '-b:v', '140k', '-an', fixture], { stdio: 'pipe' })

const launch = (seed) => electron.launch({
  args: [`--user-data-dir=${profile}`, '.'],
  env: { ...process.env, TUCANO_DATA: data, TUCANO_SEED: seed ? '1' : '0', TUCANO_FAKE_ENGINES: '1' }
})
const openDm = async (win) => {
  await win.waitForSelector('.sidebar', { timeout: 60_000 })
  await win.locator('.section:has-text("Agentes"), .section:has-text("Agents")').first().locator('.nav-item').filter({ hasText: /Lia/ }).first().click()
  const button = win.locator('button:has-text("Abrir DM"), button:has-text("Open DM")')
  if (await button.count()) await button.first().click()
  await win.waitForSelector('.composer textarea', { timeout: 30_000 })
}
const watch = (win) => {
  win.on('pageerror', (e) => manifest.pageErrors.push(String(e)))
  win.on('console', (m) => { if (m.type() === 'error') manifest.consoleErrors.push(m.text()) })
}

// First boot only seeds the throwaway database. Then add the two finished messages and the
// video artifact, and boot again so every card comes from real stored data.
let app = await launch(true)
let win = await app.firstWindow()
watch(win)
await openDm(win)
manifest.windowTitle = await win.title()
manifest.windowUrl = win.url()
// Seed data has conversations but no messages, so write one real one before using its author id.
await win.fill('.composer textarea', 'Preparando a prova')
await win.keyboard.press('Enter')
await win.waitForSelector('.msg', { timeout: 30_000 })
await win.waitForTimeout(1200)
await app.close()

const db = new DatabaseSync(join(data, 'tucano.db'))
const dm = db.prepare("SELECT id FROM conversations WHERE kind='dm' LIMIT 1").get()
const person = db.prepare("SELECT author_id FROM messages WHERE conversation_id=? AND author_kind='person' AND author_id IS NOT NULL LIMIT 1").get(dm.id)
const insertMessage = db.prepare('INSERT INTO messages (id, conversation_id, author_kind, author_id, text, at, run) VALUES (?, ?, ?, ?, ?, ?, NULL)')
const now = Date.now()
const youtubeMessage = randomUUID()
const badMessage = randomUUID()
insertMessage.run(youtubeMessage, dm.id, 'person', person.author_id, `Olha este vídeo: https://youtu.be/${YT}?si=abc`, now, )
insertMessage.run(badMessage, dm.id, 'person', person.author_id, `Link ruim: ${BAD}`, now + 1)
const bytes = readFileSync(fixture)
const artifactId = randomUUID()
mkdirSync(join(data, 'artifacts', artifactId), { recursive: true })
writeFileSync(join(data, 'artifacts', artifactId, 'clip.webm'), bytes)
db.prepare('INSERT INTO artifacts (id, agent_id, conversation_id, message_id, kind, name, title, source, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .run(artifactId, '', dm.id, youtubeMessage, 'video', 'clip.webm', 'Caminhada', fixture, bytes.length, now)
db.close()

app = await launch(false)
win = await app.firstWindow()
watch(win)
await openDm(win)
await win.waitForSelector('.video-card video', { timeout: 30_000 })
await win.waitForSelector('.yt-card', { timeout: 30_000 })

const shot = async (name, size) => {
  if (size) {
    await win.setViewportSize(size)
    await win.waitForTimeout(350)
  }
  await win.screenshot({ path: `${out}/${name}.png` })
  manifest.frameSizes.push({ name, width: size?.width ?? 1280, height: size?.height ?? 820 })
}
const geometry = () => win.evaluate(() => ({
  viewport: [window.innerWidth, window.innerHeight],
  scrollWidth: document.documentElement.scrollWidth,
  bodyScrollWidth: document.body.scrollWidth,
  video: (() => { const r = document.querySelector('.video-card video')?.getBoundingClientRect(); return r && { width: Math.round(r.width), height: Math.round(r.height), right: Math.round(r.right) } })(),
  cards: [...document.querySelectorAll('.yt-card, .video-card')].map((e) => { const r = e.getBoundingClientRect(); return { width: Math.round(r.width), right: Math.round(r.right) } })
}))

await win.setViewportSize({ width: 1280, height: 820 })
await win.waitForTimeout(800)

// A waiting video keeps the file chip in the composer, with a video glyph and label.
await win.locator('.composer input[type=file]').setInputFiles({ name: 'clip.webm', mimeType: 'video/webm', buffer: bytes })
await win.waitForSelector('.composer__file-glyph', { timeout: 15_000 })
manifest.checks.composerChip = await win.locator('.composer__file-glyph').getAttribute('aria-label')
await shot('01-composer-chip')

// Idle video: controls present, nothing playing, name and size visible.
manifest.checks.videoIdle = await win.locator('.video-card video').evaluate((v) => ({
  controls: v.controls, preload: v.preload, autoplay: v.autoplay, currentTime: v.currentTime, src: v.getAttribute('src')
}))
manifest.checks.videoLabel = await win.locator('.video-card video').getAttribute('aria-label')
manifest.checks.videoText = await win.locator('.video-card').innerText()
manifest.checks.videoActions = await win.locator('.video-card__actions button').allInnerTexts()
await shot('02-video-idle')

// Use the control: a real play call after a click on the player, with time sampled twice.
await win.locator('.video-card video').click({ position: { x: 40, y: 40 } })
await win.locator('.video-card video').evaluate((v) => { v.muted = true; v.currentTime = 0.3; void v.play() })
await win.waitForTimeout(250)
const t1 = await win.locator('.video-card video').evaluate((v) => v.currentTime)
await shot('03-video-playing-early')
await win.waitForTimeout(1300)
const t2 = await win.locator('.video-card video').evaluate((v) => ({ currentTime: v.currentTime, paused: v.paused, duration: v.duration }))
manifest.checks.playback = { first: t1, second: t2.currentTime, delta: t2.currentTime - t1, paused: t2.paused, duration: t2.duration }
await shot('03-video-playing-late')
await win.locator('.video-card video').evaluate((v) => { v.pause(); v.currentTime = 0 })

// The poster loads from ytimg when the network allows it; the card survives when it does not.
manifest.checks.poster = await win.locator('.yt-card__poster img').evaluate((img) => ({ src: img.getAttribute('src'), complete: img.complete, naturalWidth: img.naturalWidth })).catch(() => ({ missing: true }))
manifest.checks.youtubeTitle = await win.locator('.yt-card__title').first().innerText()
manifest.checks.externalLink = await win.locator('.yt-card__poster').first().getAttribute('href')
manifest.checks.cardsPerLink = await win.evaluate((id) => document.querySelectorAll('.yt-card').length, YT)
await shot('04-youtube-poster')

// Keyboard route: the message's own link comes just before the card, so one Tab reaches the poster.
await win.locator('.md a[href*="youtu.be"]').first().focus()
await win.keyboard.press('Tab')
manifest.checks.keyboardFocus = await win.evaluate(() => {
  const el = document.activeElement
  return { label: el?.getAttribute('aria-label') ?? '', className: el?.className ?? '', outline: el ? getComputedStyle(el).outlineWidth : '' }
})
await shot('05-keyboard-focus')
// Prove the click reaches the watch link without really opening the owner's browser.
await win.evaluate(() => {
  const link = document.querySelector('.yt-card__poster')
  link.addEventListener('click', (e) => { window.__vpClick = { href: e.currentTarget.href, target: e.currentTarget.target, rel: e.currentTarget.rel }; e.preventDefault() }, { once: true })
})
if (manifest.checks.keyboardFocus.className.includes('yt-card__poster')) await win.keyboard.press('Enter')
else await win.locator('.yt-card__poster').click()
manifest.checks.posterClick = await win.evaluate(() => window.__vpClick ?? null)
manifest.checks.iframe = await win.locator('.yt-card iframe').count()
await win.waitForTimeout(400)
await shot('06-youtube-browser-link')

// A malformed id stays a plain link and makes no card.
manifest.checks.badLink = await win.evaluate((text) => {
  const node = [...document.querySelectorAll('.md')].find((e) => e.textContent?.includes(text))
  return { found: !!node, href: node?.querySelector('a')?.getAttribute('href') ?? '', cards: node?.querySelectorAll('.yt-card').length ?? -1 }
}, BAD)
await shot('07-bad-url')

manifest.checks.desktop1360 = await (async () => { await shot('08-desktop-1360', { width: 1360, height: 880 }); return geometry() })()
manifest.checks.narrow420 = await (async () => { await shot('09-narrow-420', { width: 420, height: 820 }); return geometry() })()
manifest.checks.narrow360 = await (async () => { await shot('10-narrow-360', { width: 360, height: 700 }); return geometry() })()

writeFileSync(join(out, 'frames.json'), JSON.stringify(manifest, null, 2))
console.log(JSON.stringify({ surface, sha, frames: manifest.frameSizes.length, checks: manifest.checks, pageErrors: manifest.pageErrors, consoleErrors: manifest.consoleErrors }, null, 2))
await app.close()
