// Screenshots of a video attached to a message being understood on this computer: the Video subject in
// Settings, the chip in the message field, the card while the video is prepared and once it is ready,
// a video with speech and no voice model, and one too big without Gemini. It also prints what the
// agent is given (the index beside the file) and copies the contact sheet next to the pictures.
// The clips are made up here: Electron records a canvas of made-up slides, so no one's file is needed.
// Run after `npm run build`: node scripts/screens-video.mjs [out-dir]
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const out = process.argv[2] ?? 'screens/video'
mkdirSync(out, { recursive: true })
const data = mkdtempSync(join(tmpdir(), 'tucano-'))
const clips = mkdtempSync(join(tmpdir(), 'tucano-clips-'))
const env = { ...process.env, TUCANO_DATA: data, TUCANO_SEED: '1', TUCANO_FAKE_ENGINES: '1', TUCANO_LOCALE: process.env.TUCANO_LOCALE ?? 'pt-BR' }
const launch = async () => {
  const app = await electron.launch({ args: ['.'], env })
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1280, height: 820 })
  await win.waitForSelector('.sidebar')
  return { app, win }
}
// The first start makes the seed's team; the workspace takes the system user's name, so a made-up one goes in.
const first = await launch()
await first.app.close()
execFileSync('sqlite3', [join(data, 'tucano.db'), `INSERT OR REPLACE INTO settings (key, value) VALUES ('workspaceName', '"Ana"'); UPDATE people SET name = 'Ana' WHERE role = 'owner'`])
const { app, win } = await launch()
const errors = []
win.on('pageerror', (e) => errors.push(String(e)))
win.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

// Six seconds of a made-up screen recording: a slide a second, each a different picture, with a tone
// when asked (so the clip has a sound track, the way a narrated recording does).
const record = (tone) =>
  app.evaluate(async ({ BrowserWindow }, withTone) => {
    const w = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } })
    await w.loadURL('data:text/html;charset=utf-8,<canvas id="c" width="1280" height="720"></canvas>')
    const b64 = await w.webContents.executeJavaScript(
      `(async () => {
        const c = document.getElementById('c'), x = c.getContext('2d')
        const slides = [['Minha área', '#1f2a44'], ['Passo 1 · Abra o painel', '#27445a'], ['Passo 2 · Crie uma categoria', '#3b2f52'], ['Passo 3 · Adicione mentorias', '#4a3328'], ['Passo 4 · Mude a ordem', '#234a3a'], ['Pronto: a área está no ar', '#4a2431']]
        const draw = (i) => {
          const [title, bg] = slides[Math.min(i, slides.length - 1)]
          x.fillStyle = bg; x.fillRect(0, 0, 1280, 720)
          x.fillStyle = 'rgba(255,255,255,.08)'; x.fillRect(60, 60, 260, 600); x.fillRect(360, 60, 860, 90)
          for (let k = 0; k <= i; k++) x.fillRect(360 + (k % 3) * 290, 190 + Math.floor(k / 3) * 230, 270, 210)
          x.fillStyle = '#fff'; x.font = 'bold 44px system-ui'; x.fillText(title, 390, 122)
          x.font = '22px system-ui'; x.fillText('Gravação de tela de exemplo', 80, 110)
        }
        const started = performance.now()
        draw(0)
        const tick = setInterval(() => draw(Math.floor((performance.now() - started) / 1000)), 40)
        const stream = c.captureStream(25)
        if (${withTone}) {
          const ac = new AudioContext(), osc = ac.createOscillator(), gain = ac.createGain(), dest = ac.createMediaStreamDestination()
          gain.gain.value = 0.05; osc.connect(gain); gain.connect(dest); osc.start()
          stream.addTrack(dest.stream.getAudioTracks()[0])
        }
        const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' + (${withTone} ? ',opus' : '') })
        const parts = []
        rec.ondataavailable = (e) => parts.push(e.data)
        const stopped = new Promise((ok) => (rec.onstop = ok))
        rec.start(200)
        await new Promise((ok) => setTimeout(ok, 6200))
        rec.stop(); clearInterval(tick); await stopped
        const buf = new Uint8Array(await new Blob(parts).arrayBuffer())
        let s = ''
        for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000))
        return btoa(s)
      })()`,
      true
    )
    w.destroy()
    return b64
  }, tone)

const silent = join(clips, 'gravacao-da-tela.webm')
const spoken = join(clips, 'gravacao-com-fala.webm')
const huge = join(clips, 'reuniao-inteira.mp4')
writeFileSync(silent, Buffer.from(await record(false), 'base64'))
writeFileSync(spoken, Buffer.from(await record(true), 'base64'))
// Only its size matters: it is refused before anything reads it.
writeFileSync(huge, '')
truncateSync(huge, 300 * 1024 * 1024)

const shot = async (name, wait = 600) => {
  for (const close of await win.locator('.toast__close').all()) await close.click().catch(() => {})
  await win.waitForTimeout(wait)
  await win.screenshot({ path: `${out}/${name}.png` })
}
const log = (what, value) => console.log(`${what}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)

// 1. Settings > General > Video, with no Gemini connected.
await win.click('.nav-item:has-text("Configurações"), [title="Configurações"], [aria-label="Configurações"]').catch(() => win.evaluate(() => (location.hash = '#/settings')))
await win.waitForSelector('[data-settings-section="app-video"]', { timeout: 15_000 })
await win.locator('[data-settings-section="app-video"]').scrollIntoViewIfNeeded()
await win.evaluate(() => document.querySelector('[data-settings-section="app-video"]')?.scrollIntoView({ block: 'center' }))
await shot('01-settings')
await win.locator('[data-settings-section="app-video"]').screenshot({ path: `${out}/01-settings-section.png` })

// 2. A conversation: the chip, then the card while the video is prepared and once it is ready.
await win.click('.section:has-text("Agentes") .nav-item:has-text("Lia")')
await win.waitForSelector('.composer textarea')
const attach = (file) => win.locator('.composer input[type=file]').first().setInputFiles(file)
await attach(silent)
await win.waitForSelector('.composer__video')
await win.fill('.composer textarea', 'O que acontece nesse vídeo?')
await shot('02-composer')
await win.keyboard.press('Enter')
await win.waitForSelector('.video-card', { timeout: 15_000 })
await shot('03-preparing', 150)
await win.waitForSelector('.video-card__state:has-text("Pronto para os agentes")', { timeout: 120_000 })
log('first video', 'ready')
await win.waitForTimeout(2500)
await win.locator('.video-card').last().scrollIntoViewIfNeeded()
await shot('04-ready')

// What the agent was given: the index beside the file, and the contact sheet.
const indexOf = (name) => {
  for (const id of readdirSync(join(data, 'artifacts'))) {
    const dir = join(data, 'artifacts', id)
    if (existsSync(join(dir, name)) && existsSync(join(dir, '.video.json'))) return { dir, index: JSON.parse(readFileSync(join(dir, '.video.json'), 'utf8')) }
  }
}
const one = indexOf('gravacao-da-tela.webm')
log('index', one ? { status: one.index.status, duration: one.index.duration, size: `${one.index.width}x${one.index.height}`, frames: one.index.frames.length, sheet: one.index.sheet, transcript: one.index.transcript?.length ?? 0 } : 'missing')
if (one?.index.sheet) copyFileSync(join(one.dir, one.index.sheet), `${out}/05-what-the-agent-sees.jpg`)

// 3. A video with a sound track where dictation's model was never downloaded: the scenes, not the speech.
await attach(spoken)
await win.waitForSelector('.composer__video')
await win.fill('.composer textarea', 'E nesse, com narração?')
await win.keyboard.press('Enter')
await win.waitForSelector('.video-card__state:has-text("Não consegui ouvir a fala")', { timeout: 120_000 })
await win.waitForTimeout(2500)
await win.locator('.video-card').last().scrollIntoViewIfNeeded()
await shot('06-no-voice')
const two = indexOf('gravacao-com-fala.webm')
log('index with sound', two ? two.index.status : 'missing')

// 4. Too big to understand here, with no Gemini: one note, one button.
await attach(huge)
await win.waitForSelector('.video-note')
await shot('07-too-big')
log('too big note', await win.locator('.video-note').innerText())
log('chips after a refused video', await win.locator('.composer__video').count())

console.log(errors.length ? `errors:\n${errors.join('\n')}` : 'no console errors')
await app.close()
