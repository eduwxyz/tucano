// A captcha on a page: a box to tick or a puzzle to answer, where it is on the screen and whose it is.
// Found by the address of the frame it is drawn in, which is the vendor's own, and only then by the page's
// marks. Not the same as a wall (wall.ts), which is the whole page: most captchas sit in a sign-in form.

export const CAPTCHA_VENDORS = ['turnstile', 'recaptcha', 'hcaptcha', 'arkose', 'datadome', 'perimeterx', 'geetest', 'other'] as const
export type CaptchaVendor = (typeof CAPTCHA_VENDORS)[number]

export interface CaptchaBox {
  x: number // in the viewport, CSS pixels
  y: number
  w: number
  h: number
}

export interface CaptchaSeen {
  vendor: CaptchaVendor
  part: 'checkbox' | 'puzzle'
  box: CaptchaBox
}

// One thing the agent does on a puzzle, in pixels of the picture it was given.
export interface CaptchaMove {
  kind: 'click' | 'drag' | 'hold'
  x: number
  y: number
  x2?: number // where a drag ends
  y2?: number
  ms?: number // how long a hold lasts
  keep?: boolean // a drag that doesn't let go: the next one goes on from there
}

export const CAPTCHA_NAMES: Record<CaptchaVendor, string> = {
  turnstile: 'Cloudflare Turnstile',
  recaptcha: 'reCAPTCHA',
  hcaptcha: 'hCaptcha',
  arkose: 'Arkose',
  datadome: 'DataDome',
  perimeterx: 'HUMAN',
  geetest: 'GeeTest',
  other: 'captcha'
}

const under = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`)

// Which part of whose captcha a frame draws, by its address; undefined for any other frame. An invisible
// reCAPTCHA (its badge in the corner) is nothing to do anything about.
export function frameCaptcha(address: string): Pick<CaptchaSeen, 'vendor' | 'part'> | undefined {
  let u: URL
  try {
    u = new URL(address)
  } catch {
    return undefined
  }
  if (u.protocol !== 'https:') return undefined
  const host = u.hostname
  if (host === 'challenges.cloudflare.com') return { vendor: 'turnstile', part: 'checkbox' }
  if (['www.google.com', 'recaptcha.google.com', 'www.recaptcha.net', 'recaptcha.net'].includes(host)) {
    const m = /^\/recaptcha\/(?:api2|enterprise)\/(anchor|bframe)/.exec(u.pathname)
    if (!m || (m[1] === 'anchor' && u.searchParams.get('size') === 'invisible')) return undefined
    return { vendor: 'recaptcha', part: m[1] === 'anchor' ? 'checkbox' : 'puzzle' }
  }
  if (under(host, 'hcaptcha.com')) {
    const frame = new URLSearchParams(u.hash.slice(1)).get('frame')
    if (frame === 'checkbox') return { vendor: 'hcaptcha', part: 'checkbox' }
    return frame === 'challenge' ? { vendor: 'hcaptcha', part: 'puzzle' } : undefined
  }
  if (under(host, 'captcha-delivery.com')) return { vendor: 'datadome', part: 'puzzle' }
  if (under(host, 'arkoselabs.com') || under(host, 'funcaptcha.com')) return { vendor: 'arkose', part: 'puzzle' }
  return undefined
}

// A size a captcha really has: a frame of 1 pixel measures the visitor, and one as big as the page is the page.
export function captchaSized(part: CaptchaSeen['part'], b: CaptchaBox): boolean {
  if (part === 'checkbox') return b.w >= 120 && b.w <= 700 && b.h >= 40 && b.h <= 180
  return b.w >= 100 && b.w <= 900 && b.h >= 40 && b.h <= 800
}

// The one to deal with: a puzzle over the box that opened it.
export const captchaFirst = (all: CaptchaSeen[]): CaptchaSeen | undefined => all.find((c) => c.part === 'puzzle') ?? all[0]

// Where the box to tick is in a vendor's widget: at its left, halfway down.
export const checkboxAt = (b: CaptchaBox): { x: number; y: number } => ({ x: b.x + Math.min(30, b.w / 2), y: b.y + b.h / 2 })

const MOVES_MAX = 20
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined)

// What the agent asked for, checked against the picture's size: everything lands inside it, or nothing does.
export function readMoves(raw: unknown, size: { w: number; h: number }): CaptchaMove[] | undefined {
  if (!Array.isArray(raw) || !raw.length || raw.length > MOVES_MAX) return undefined
  const out: CaptchaMove[] = []
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r !== 'object') return undefined
    const x = num(r['x'])
    const y = num(r['y'])
    const x2 = num(r['x2'])
    const y2 = num(r['y2']) ?? (x2 === undefined ? undefined : y)
    const kind = r['kind'] === 'drag' || r['kind'] === 'hold' || r['kind'] === 'click' ? r['kind'] : x2 === undefined ? 'click' : 'drag'
    const inside = (px: number | undefined, py: number | undefined): boolean => px !== undefined && py !== undefined && px >= 0 && py >= 0 && px <= size.w && py <= size.h
    if (!inside(x, y) || (kind === 'drag' && !inside(x2, y2))) return undefined
    const ms = num(r['ms'])
    out.push({ kind, x: x!, y: y!, ...(kind === 'drag' ? { x2: x2!, y2: y2!, ...(r['keep'] === true ? { keep: true } : {}) } : {}), ...(kind === 'hold' ? { ms: Math.min(15_000, Math.max(200, ms ?? 3000)) } : {}) })
  }
  return out
}
