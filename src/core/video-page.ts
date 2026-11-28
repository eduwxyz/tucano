// The page that takes a video apart, run by a hidden Chromium window (desktop) or a headless Chrome
// (server). It is plain web code with no Node and no Electron API: it reads the video from the
// loopback server that serves it (same origin, Range-capable) and posts what it finds back there.
// Chromium decodes the video itself, so nothing like ffmpeg has to ship with the app.

// This is a string of browser code, so it cannot import src/shared/wav.ts: the WAV encoder below is
// the same few lines, kept small on purpose.
const SCRIPT = String.raw`
const q = new URLSearchParams(location.search)
const zoomMode = q.get('mode') === 'zoom'
const wantAudio = q.get('audio') !== '0'
class FormatError extends Error {}
const stamp = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0')
const post = async (path, body, type) => {
  const r = await fetch('./' + path, { method: 'POST', body, headers: { 'Content-Type': type } })
  if (!r.ok) throw new Error(path + ' ' + r.status)
}
const say = (body) => post('progress', JSON.stringify(body), 'application/json').catch(() => {})
const jpeg = (canvas, quality) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('jpeg'))), 'image/jpeg', quality))

const v = document.createElement('video')
v.muted = true
v.preload = 'auto'
v.playsInline = true
let failedSeeks = 0

// A seek that never reports back is a broken file, not a reason to wait for ever.
async function seek(s) {
  const at = Math.max(0, Math.min(s, v.duration - 0.05))
  if (Math.abs(v.currentTime - at) < 0.001 && v.readyState >= 2) return
  const ok = await new Promise((done) => {
    const timer = setTimeout(() => (v.removeEventListener('seeked', on), done(false)), 5000)
    const on = () => (clearTimeout(timer), done(true))
    v.addEventListener('seeked', on, { once: true })
    v.currentTime = at
  })
  failedSeeks = ok ? 0 : failedSeeks + 1
  if (failedSeeks >= 3) throw new FormatError('seek')
}

async function open() {
  v.src = './video'
  await new Promise((ok, no) => {
    const timer = setTimeout(() => no(new FormatError('open')), 30000)
    v.onloadeddata = () => (clearTimeout(timer), ok())
    v.onerror = () => (clearTimeout(timer), no(new FormatError('open')))
  })
  // A recording a browser made (MediaRecorder) carries no length: Chromium only learns it by going to the end.
  if (v.duration === Infinity) {
    await new Promise((ok) => {
      const timer = setTimeout(ok, 8000)
      v.ondurationchange = () => isFinite(v.duration) && (clearTimeout(timer), ok())
      v.currentTime = 1e9
    })
    v.ondurationchange = null
  }
  if (!v.videoWidth || !v.videoHeight || !isFinite(v.duration) || v.duration <= 0) throw new FormatError('empty')
}

const fit = (max) => {
  const k = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight))
  const c = document.createElement('canvas')
  c.width = Math.round(v.videoWidth * k)
  c.height = Math.round(v.videoHeight * k)
  return c
}

// n full frames spread over [from, to]: what the agent gets when it asks to look closer.
async function zoom() {
  const b = Math.min(+q.get('to') || v.duration, v.duration)
  const a = Math.max(0, Math.min(+q.get('from') || 0, b))
  const n = Math.max(1, Math.min(12, +q.get('n') || 3))
  const c = fit(1568)
  const x = c.getContext('2d')
  const frames = []
  for (let i = 0; i < n; i++) {
    const at = n === 1 ? a : a + ((b - a) * i) / (n - 1)
    await seek(at)
    x.drawImage(v, 0, 0, c.width, c.height)
    const file = 'zoom-' + i + '.jpg'
    await post('frame?name=' + file, await jpeg(c, 0.85), 'image/jpeg')
    frames.push({ at: v.currentTime, file })
  }
  return { frames }
}

// A tiny frame every ~2 s scores how much the picture changed; the moments that changed most (and
// are not neighbours) are the ones worth a full frame.
async function frames() {
  const N = Math.min(300, Math.max(20, Math.floor(v.duration / 2)))
  const sc = document.createElement('canvas')
  sc.width = 64
  sc.height = 36
  const sx = sc.getContext('2d', { willReadFrequently: true })
  const samples = []
  let prev
  let drawn = false
  for (let i = 0; i < N; i++) {
    const at = ((i + 0.5) * v.duration) / N
    await seek(at)
    sx.drawImage(v, 0, 0, 64, 36)
    const d = sx.getImageData(0, 0, 64, 36).data
    let diff = 0
    for (let k = 0; k < d.length; k += 4) {
      if (d[k + 3]) drawn = true
      if (prev) diff += Math.abs(d[k] - prev[k]) + Math.abs(d[k + 1] - prev[k + 1]) + Math.abs(d[k + 2] - prev[k + 2])
    }
    samples.push({ at, diff: prev ? diff / (64 * 36 * 3) : 255 })
    prev = d
    if (i % 5 === 0) say({ phase: 'frames', pct: Math.round((i / N) * 60), duration: v.duration })
  }
  // Nothing was ever painted: the file opened but its picture can't be decoded here.
  if (!drawn) throw new FormatError('no frames')
  const K = 12
  const gap = v.duration / (K * 3)
  const picked = []
  for (const s of [...samples].sort((a, b) => b.diff - a.diff)) if (picked.length < K && picked.every((p) => Math.abs(p.at - s.at) >= gap)) picked.push(s)
  picked.sort((a, b) => a.at - b.at)
  const fc = fit(1568)
  const fx = fc.getContext('2d')
  const cols = 4
  const tw = 480
  // Capped: Chromium refuses a canvas taller than its limit, so a very tall video gets a shorter cell.
  const th = Math.min(854, Math.round((480 * v.videoHeight) / v.videoWidth))
  const cs = document.createElement('canvas')
  cs.width = cols * tw
  cs.height = Math.ceil(picked.length / cols) * th
  const cx = cs.getContext('2d')
  cx.font = 'bold 22px sans-serif'
  const out = []
  for (const [i, p] of picked.entries()) {
    await seek(p.at)
    fx.drawImage(v, 0, 0, fc.width, fc.height)
    const file = 'frame-' + String(i).padStart(2, '0') + '.jpg'
    await post('frame?name=' + file, await jpeg(fc, 0.82), 'image/jpeg')
    out.push({ at: p.at, file })
    const x = (i % cols) * tw
    const y = Math.floor(i / cols) * th
    // The cell is black first and the picture fitted inside it, centred, so a capped cell does not stretch it.
    cx.fillStyle = '#000'
    cx.fillRect(x, y, tw, th)
    const k = Math.min(tw / v.videoWidth, th / v.videoHeight)
    cx.drawImage(v, x + (tw - v.videoWidth * k) / 2, y + (th - v.videoHeight * k) / 2, v.videoWidth * k, v.videoHeight * k)
    cx.fillStyle = 'rgba(0,0,0,.75)'
    cx.fillRect(x, y, 78, 30)
    cx.fillStyle = '#fff'
    cx.fillText(stamp(p.at), x + 8, y + 23)
    say({ phase: 'frames', pct: 60 + Math.round(((i + 1) / picked.length) * 40) })
  }
  await post('sheet', await jpeg(cs, 0.8), 'image/jpeg')
  return { frames: out, sheet: 'sheet.jpg' }
}

function wav(samples) {
  const head = new DataView(new ArrayBuffer(44))
  const text = (at, s) => [...s].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  head.setUint32(4, 36 + samples.length * 2, true)
  text(8, 'WAVEfmt ')
  head.setUint32(16, 16, true)
  head.setUint16(20, 1, true)
  head.setUint16(22, 1, true)
  head.setUint32(24, 16000, true)
  head.setUint32(28, 32000, true)
  head.setUint16(32, 2, true)
  head.setUint16(34, 16, true)
  text(36, 'data')
  head.setUint32(40, samples.length * 2, true)
  return new Blob([head, samples])
}

// The whole track as the 16 kHz mono WAV whisper takes. The file is fetched once, as the bytes
// decodeAudioData wants, after the picture is done with, so two copies are never held together.
// A video with no sound makes decodeAudioData reject: that is "no audio", not a failure.
async function audio() {
  v.removeAttribute('src')
  v.load()
  say({ phase: 'listening', pct: 0 })
  let decoded
  try {
    const bytes = await (await fetch('./video')).arrayBuffer()
    decoded = await new OfflineAudioContext(1, 16000, 16000).decodeAudioData(bytes)
  } catch {
    return false
  }
  const n = decoded.length
  if (!n) return false
  const chans = Array.from({ length: decoded.numberOfChannels }, (_, c) => decoded.getChannelData(c))
  const pcm = new Int16Array(n)
  for (let i = 0; i < n; i++) {
    let s = 0
    for (const c of chans) s += c[i]
    pcm[i] = Math.max(-1, Math.min(1, s / chans.length)) * 32767
  }
  await post('audio', wav(pcm), 'audio/wav')
  return true
}

let finished = false
async function done(result) {
  if (finished) return
  finished = true
  try {
    await post('done', JSON.stringify(result), 'application/json')
  } catch {}
}

async function run() {
  let result
  try {
    await open()
    const base = { duration: v.duration, width: v.videoWidth, height: v.videoHeight }
    await say({ phase: 'frames', pct: 0, duration: v.duration })
    if (zoomMode) result = { ...base, ...(await zoom()) }
    else {
      const got = await frames()
      result = { ...base, ...got, audio: wantAudio ? await audio() : false }
    }
  } catch (e) {
    result = { duration: v.duration || 0, width: v.videoWidth || 0, height: v.videoHeight || 0, frames: [], audio: false, error: e instanceof FormatError ? 'format' : 'other' }
  }
  await done(result)
}
// Whatever escapes, the job is told: a page that never says "done" only ends at the timeout.
addEventListener('unhandledrejection', () => done({ duration: 0, width: 0, height: 0, frames: [], audio: false, error: 'other' }))
addEventListener('error', () => done({ duration: 0, width: 0, height: 0, frames: [], audio: false, error: 'other' }))
run()
`

export const pageHtml = (): string => `<!doctype html><meta charset="utf-8"><title>video</title><body><script>${SCRIPT}</script></body>`
