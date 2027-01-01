// The captcha of a page, over the DevTools protocol: finding it, ticking its box, answering its puzzle and
// taking its picture (shared/captcha.ts says what one is). The agent never gets a free hand here: every press
// lands on the captcha itself, checked on the page right before, so this can't become a way to click something
// that would have asked first. Nothing goes to a service that solves them.
import { captchaFirst, captchaSized, checkboxAt, frameCaptcha, type CaptchaBox, type CaptchaMove, type CaptchaSeen } from '../shared/captcha'

// What chrome.ts lends of the tab it drives.
export interface CaptchaTab {
  cmd(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>
  send(method: string, params?: Record<string, unknown>, session?: string): Promise<Record<string, unknown>>
  run<T>(code: string): Promise<T>
  context(): Promise<number>
  press(at: { x: number; y: number }, o?: { hold?: number }): Promise<void>
  drag(from: { x: number; y: number }, to: { x: number; y: number }, o?: { keep?: boolean }): Promise<void>
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

// A captcha drawn in the page itself, with no frame of its vendor's: the smallest visible element that is all of it.
const IN_PAGE = `[
  ['perimeterx', '#px-captcha'],
  ['geetest', '.geetest_box, .geetest_panel_box, .geetest_popup_box, .geetest_holder, .geetest_radar_btn'],
  ['other', '[class*="slider-captcha" i], [class*="slidercaptcha" i], [id*="captcha" i], [class*="captcha" i], img[src*="captcha" i]']
]`

// The ones a widget answers with: filled in, the captcha passed, whatever its frame still shows.
const PASSED = `[...document.querySelectorAll("textarea[name='g-recaptcha-response'], textarea[name='h-captcha-response'], input[name='cf-turnstile-response']")]`

const LOOK = `(() => {
  const tokens = ${PASSED}
  const seen = (el) => { const r = el.getBoundingClientRect(); return el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? null : { x: r.x, y: r.y, w: r.width, h: r.height } }
  let inPage = null
  for (const [vendor, sel] of ${IN_PAGE}) {
    for (const el of document.querySelectorAll(sel)) {
      if (el.matches('iframe, textarea, input, script, .g-recaptcha, .h-captcha, .cf-turnstile, .grecaptcha-badge, .grecaptcha-badge *') || el.querySelector('iframe') || el.closest('[class*="geetest_lock_success"], [class*="geetest_success"]')) continue
      // Only a name says so here: there has to be a picture big enough to be the question, and no vendor's widget inside.
      if (vendor === 'other' && (el.querySelector('[class*="geetest_"]') || ![el, ...el.querySelectorAll('img, canvas, svg')].some((p) => { const r = p.getBoundingClientRect(); return p.matches('img, canvas, svg') && r.width >= 80 && r.height >= 30 }))) continue
      const b = seen(el)
      if (!b || b.w < 100 || b.h < 40 || b.w > 900 || b.h > 800) continue
      if (!inPage || b.w * b.h > inPage.box.w * inPage.box.h) inPage = { vendor, part: vendor === 'geetest' && b.h <= 80 ? 'checkbox' : 'puzzle', box: b }
    }
    if (inPage) break
  }
  return { passed: tokens.some((t) => t.value), inPage, w: innerWidth, h: innerHeight }
})()`

type Looked = { passed: boolean; inPage: CaptchaSeen | null; w: number; h: number }
export type Found = CaptchaSeen & { frame?: string } // the frame it is drawn in, by id: none in the page itself

const BOX = `function () {
  const r = this.getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height, seen: !this.checkVisibility || this.checkVisibility({ opacityProperty: true, visibilityProperty: true }) }
}`
const INTO_VIEW = `function () { this.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }) }`
// Whether every point lands on this frame and on nothing drawn over it. Its own root is asked: Turnstile's is a closed one.
const HITS = `function (points) { const root = this.getRootNode(); return points.every((p) => root.elementFromPoint(p.x, p.y) === this) }`
// The same for one drawn in the page: on the captcha's own element (not another in the same place), and never on
// what sends a form or leaves the page. A button inside one of no known vendor's is for browser_click, which
// judges it by its words: any page can call a part of itself a captcha.
const HITS_IN_PAGE = ({ box, vendor }: CaptchaSeen, points: { x: number; y: number }[]): string => `(() => {
  const b = ${JSON.stringify(box)}, sel = ${IN_PAGE}.find((v) => v[0] === '${vendor}')[1], near = (p, q) => Math.abs(p - q) < 2
  const own = [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); return near(r.x, b.x) && near(r.y, b.y) && near(r.width, b.w) && near(r.height, b.h) })
  return ${JSON.stringify(points)}.every((p) => { const hit = document.elementFromPoint(p.x, p.y); return !!hit && own.some((e) => e.contains(hit)) && !hit.closest('[type=submit], a[href]:not([href^="#"]):not([href^="javascript:"])${vendor === 'other' ? ', button, [role=button], input' : ''}') })
})()`

async function onFrame<T>(tab: CaptchaTab, frameId: string, fn: string, args: unknown[] = []): Promise<T | undefined> {
  try {
    const { backendNodeId } = await tab.cmd('DOM.getFrameOwner', { frameId })
    const { object } = (await tab.cmd('DOM.resolveNode', { backendNodeId, executionContextId: await tab.context() })) as { object: { objectId: string } }
    const r = (await tab.cmd('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: fn, arguments: args.map((value) => ({ value })), returnByValue: true })) as { result?: { value?: T } }
    return r.result?.value
  } catch {
    return undefined // a frame that went, or one of another tab
  }
}

// Asks something inside a vendor's own frame, which only ever answers yes or no.
async function inFrame(tab: CaptchaTab, frameId: string, expression: string): Promise<boolean | undefined> {
  const said = (r: Record<string, unknown>): boolean | undefined => (r as { result?: { value?: boolean } }).result?.value
  try {
    const { executionContextId } = await tab.cmd('Page.createIsolatedWorld', { frameId, worldName: 'tucano' })
    return said(await tab.cmd('Runtime.evaluate', { expression, contextId: executionContextId, returnByValue: true }))
  } catch {}
  // Not in the page's process: the frame is a target of its own.
  try {
    const { sessionId } = (await tab.send('Target.attachToTarget', { targetId: frameId, flatten: true })) as { sessionId: string }
    const value = said(await tab.send('Runtime.evaluate', { expression, returnByValue: true }, sessionId))
    await tab.send('Target.detachFromTarget', { sessionId })
    return value
  } catch {
    return undefined
  }
}
const SHOWS = (sel: string): string => `[...document.querySelectorAll('${sel}')].some((e) => e.getBoundingClientRect().height > 0 && getComputedStyle(e).display !== 'none')`

// Whether reCAPTCHA says the last answer was wrong. A new picture alone doesn't say it: the right answer to one of
// several brings the next, and nor does "check the new images too", which only says it was handed in too soon.
// Undefined where there is no telling.
const refused = async (tab: CaptchaTab, c: Found): Promise<boolean | undefined> =>
  c.vendor === 'recaptcha' && c.part === 'puzzle' && c.frame
    ? inFrame(tab, c.frame, SHOWS('.rc-imageselect-incorrect-response, .rc-imageselect-error-select-more, .rc-imageselect-error-select-something'))
    : undefined

type FrameTree = { frame: { id: string; url: string; urlFragment?: string }; childFrames?: FrameTree[] }

// The captcha that wants an answer, if there is one. One that was passed, or that nobody can see, isn't.
export async function findCaptcha(tab: CaptchaTab): Promise<Found | undefined> {
  // A frame of another site runs in a process of its own, and is a target; the others are in the page's tree.
  // Asked together: while a check runs it keeps the page so busy that each answer can take a second.
  const [look, { frameTree }, { targetInfos }] = (await Promise.all([tab.run<Looked>(LOOK), tab.cmd('Page.getFrameTree'), tab.send('Target.getTargets', { filter: [{ type: 'iframe' }] })])) as unknown as [
    Looked,
    { frameTree: FrameTree },
    { targetInfos: { targetId: string; url: string }[] }
  ]
  const frames = new Map<string, string>()
  // Straight under the page only: what a vendor's frame holds inside it is its own business.
  for (const c of frameTree.childFrames ?? []) frames.set(c.frame.id, c.frame.url + (c.frame.urlFragment ?? ''))
  for (const t of targetInfos) frames.set(t.targetId, t.url || frames.get(t.targetId) || '')
  const found: Found[] = []
  for (const [frame, address] of frames) {
    const what = frameCaptcha(address)
    if (!what) continue
    const b = await onFrame<CaptchaBox & { seen: boolean }>(tab, frame, BOX)
    if (!b?.seen) continue
    let box = { x: b.x, y: b.y, w: b.w, h: b.h }
    // DataDome's frame is the whole page: a slider in it is a captcha, and with none it is only a refusal.
    if (what.vendor === 'datadome') {
      if (!(await inFrame(tab, frame, SHOWS('[class*="slider" i], canvas')))) continue
      const x = Math.max(0, box.x)
      const y = Math.max(0, box.y)
      box = { x, y, w: Math.min(look.w, box.x + box.w) - x, h: Math.min(look.h, box.y + box.h) - y }
      found.push({ ...what, box, frame })
      continue
    }
    // A widget that grows into its puzzle keeps the address of its box.
    const part = what.part === 'checkbox' && b.h > 180 ? 'puzzle' : what.part
    // One far off the page is hidden there by its vendor until it's wanted.
    if (!captchaSized(part, box) || box.x + box.w < 0 || box.y < -2000) continue
    found.push({ ...what, part, box, frame })
  }
  // The box still shows once it's ticked: what says it passed is the answer it left in the page.
  if (look.passed && !found.some((f) => f.part === 'puzzle')) return undefined
  return (captchaFirst(found) as Found | undefined) ?? (look.inPage && !look.passed ? look.inPage : undefined)
}

// Brought where it can be pressed, when part of it is off the screen.
async function inView(tab: CaptchaTab, c: Found): Promise<Found> {
  const { w, h } = await tab.run<{ w: number; h: number }>('({ w: innerWidth, h: innerHeight })')
  const b = c.box
  if (b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h) return c
  if (c.frame) await onFrame(tab, c.frame, INTO_VIEW)
  else await tab.run(`scrollBy({ top: ${Math.round(b.y + b.h / 2 - h / 2)}, behavior: 'instant' })`)
  await wait(250)
  return (await findCaptcha(tab)) ?? c
}

async function hits(tab: CaptchaTab, c: Found, points: { x: number; y: number }[]): Promise<boolean> {
  return (c.frame ? await onFrame<boolean>(tab, c.frame, HITS, [points]) : await tab.run<boolean>(HITS_IN_PAGE(c, points))) === true
}

// Waits while `still` holds, looking again every so often; what it last found is the answer.
async function until(tab: CaptchaTab, ms: number, still: (c: Found | undefined) => boolean): Promise<Found | undefined> {
  const end = Date.now() + ms
  for (;;) {
    const c = await findCaptcha(tab).catch(() => undefined) // a page on its way somewhere else
    if (!still(c) || Date.now() >= end) return c
    await wait(250)
  }
}

const PASSES_ALONE_MS = 3000 // a Turnstile often does in 1 or 2 s, and pressing it before that looks like a robot
const TICKED_MS = 8000

// A Turnstile some sites show only when it wants an answer goes away while it thinks one over. Refused, it is back in
// some 2 s, unticked (measured 2026-12-30): away is not passed until that long has gone by, unless the page has its
// answer or has moved on.
const BACK_MS = 4500
const pageOf = async (tab: CaptchaTab): Promise<string> => ((await tab.cmd('Page.getFrameTree').catch(() => ({}))) as { frameTree?: { frame: { loaderId?: string } } }).frameTree?.frame.loaderId ?? ''
async function backAgain(tab: CaptchaTab, here: string): Promise<Found | undefined> {
  for (const end = Date.now() + BACK_MS; Date.now() < end; await wait(250)) {
    const c = await findCaptcha(tab).catch(() => undefined)
    if (c) return c
    if ((await pageOf(tab)) !== here || (await tab.run<Looked>(LOOK).catch(() => undefined))?.passed) return undefined
  }
  return undefined
}

// Ticks the box, once: many pass with that. Gives back what is left: nothing, the puzzle that opened, or the box still there.
export async function tick(tab: CaptchaTab): Promise<{ was?: Found; left?: Found }> {
  const was = await findCaptcha(tab)
  if (!was) return {}
  const here = await pageOf(tab)
  const gone = async (x: Found | undefined): Promise<Found | undefined> => x ?? (was.vendor === 'turnstile' ? await backAgain(tab, here) : undefined)
  let c = await gone(await until(tab, PASSES_ALONE_MS, (x) => x?.vendor === 'turnstile'))
  if (c?.part === 'checkbox') {
    c = await inView(tab, c)
    // Once; a Turnstile that thought about it and came back unticked, once more (it passes then as often as not).
    for (let n = c.vendor === 'turnstile' ? 2 : 1; n > 0 && c?.part === 'checkbox'; n--) {
      const at = c.frame ? checkboxAt(c.box) : { x: c.box.x + c.box.w / 2, y: c.box.y + c.box.h / 2 } // one in the page is a button, pressed in its middle
      if (!(await hits(tab, c, [at]))) break
      await tab.press(at)
      c = await gone(await until(tab, TICKED_MS, (x) => x?.part === 'checkbox'))
    }
  }
  return { was, ...(c ? { left: c } : {}) }
}

const LOADS_MS = 3000
const SETTLES_MS = 5000 // reCAPTCHA fades a tile out and another in, over some 3 s
const CHANGES_MS = 8000 // and longer on a slow line: the tile stays blank until its picture is here
const CHANGING = '.rc-imageselect-dynamic-selected' // a reCAPTCHA tile on its way from one picture to another, see-through
const PLAIN = 0.045 // bytes a pixel: hCaptcha's empty frame has 0.03, a puzzle with its pictures twice that or more
export const PICTURE_SIDE = 1000 // the picture's longest side: small tiles come out readable, and a page's worth of pixels doesn't

// The captcha alone, in a picture whose pixels the agent answers in.
export async function picture(tab: CaptchaTab, found: Found): Promise<{ found: Found; picture?: { data: string; w: number; h: number } }> {
  const c = await inView(tab, found)
  const scale = pictureScale(c.box)
  const scroll = await tab.run<{ x: number; y: number }>('({ x: scrollX, y: scrollY })')
  const w = Math.round(c.box.w * scale)
  const h = Math.round(c.box.h * scale)
  const shot = async (): Promise<string | undefined> =>
    ((await tab.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80, clip: { x: c.box.x + scroll.x, y: c.box.y + scroll.y, width: c.box.w, height: c.box.h, scale } }).catch(() => ({}))) as { data?: string }).data
  // A blank tile holds as still as a whole one: here reCAPTCHA itself says when it is done.
  if (c.vendor === 'recaptcha' && c.part === 'puzzle' && c.frame)
    for (const end = Date.now() + CHANGES_MS; Date.now() < end && (await inFrame(tab, c.frame, SHOWS(CHANGING))); ) await wait(250)
  let data = await shot()
  // It opens empty and its pictures come after, fading in: an empty one is plain, and a plain JPEG is small.
  const empty = (): boolean => !!data && (data.length * 0.75) / (w * h) < PLAIN
  for (const end = Date.now() + LOADS_MS; empty() && Date.now() < end; data = (await shot()) ?? data) await wait(300)
  // And then until it holds still: a tile caught half changed costs the agent another look. Two pictures of the same
  // thing weigh the same.
  for (const end = Date.now() + SETTLES_MS; data && Date.now() < end; ) {
    await wait(450)
    const next = await shot()
    const still = !next || Math.abs(next.length - data.length) < data.length * 0.004
    data = next ?? data
    if (still) break
  }
  return { found: c, ...(data ? { picture: { data, w, h } } : {}) }
}
export const pictureScale = (b: CaptchaBox): number => Math.min(2, PICTURE_SIDE / Math.max(b.w, b.h))

// Does what the agent asked on the puzzle. False: something would have landed outside it, and nothing was done.
export async function answer(tab: CaptchaTab, moves: CaptchaMove[], final = false): Promise<{ done: boolean; was?: Found; left?: Found; wrong?: boolean }> {
  const found = await findCaptcha(tab)
  // Gone since the picture: it passed, or timed out and left its box to tick again.
  if (found?.part !== 'puzzle') return { done: true, ...(found ? { left: found } : {}) }
  const scale = pictureScale(found.box)
  const at = (x: number, y: number): { x: number; y: number } => ({ x: found.box.x + Math.min(x / scale, found.box.w - 1), y: found.box.y + Math.min(y / scale, found.box.h - 1) })
  if (!(await hits(tab, found, moves.map((m) => at(m.x, m.y))))) return { done: false, left: found }
  for (const m of moves) {
    if (m.kind === 'drag') await tab.drag(at(m.x, m.y), at(m.x2!, m.y2!), { keep: m.keep === true })
    else await tab.press(at(m.x, m.y), m.kind === 'hold' ? { hold: m.ms ?? 3000 } : {})
    await wait(150)
  }
  // The next picture, once the tiles have faded in or the answer was taken.
  await wait(1200)
  // An answer handed in is checked, and shown as right for a moment before the puzzle closes.
  const left = await until(tab, final ? 2500 : 1500, (c) => (final ? !!c : c?.part === 'checkbox'))
  const wrong = final && left ? await refused(tab, left) : undefined
  return { done: true, was: found, ...(left ? { left } : {}), ...(wrong === undefined ? {} : { wrong }) }
}
