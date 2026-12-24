// The plush finish ('felt' in the code, as it is saved): each character's body is a picture of long gray fur
// (assets/felt, drawn on the character's own outline by scripts/plush), dyed here in the agent's color. The
// eyes are not in it: Felt.tsx lays them on top, so they move.

// Inlined, not files: the desktop window is a file:// page, where a canvas can't read back a picture from a file.
const FUR = import.meta.glob<string>('./assets/felt/*.webp', { query: '?inline', import: 'default' })
const furOf = (id: string): (() => Promise<string>) | undefined => FUR[`./assets/felt/${id}.webp`]
export const hasFelt = (id: string): boolean => !!furOf(id)

const SMALL = 96 // enough for a list's face on a 2x screen; the full picture is 512
const LARGE = 512
const sizeFor = (size: number): number => (size <= 44 ? SMALL : LARGE)

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

// Gray to dyed fur, in place: the middle gray is the color itself, the shade between the fibers goes to a
// deep tone of it and the lit tips to a pale one. Each channel is a 256-step table, so a picture dyes in a blink.
export function dye(data: Uint8ClampedArray, color: string): void {
  const tables = channels(color).map((c) =>
    Uint8ClampedArray.from({ length: 256 }, (_, i) => {
      const g = i / 255
      const deep = c ** 1.5 * 0.5
      const pale = (1 - c) * 0.4 + (c > 0.35 ? 0.06 : 0)
      return 255 * (g < 0.5 ? deep + (c - deep) * (g * 2) ** 0.85 : c + pale * (g * 2 - 1) ** 1.15 * 0.75)
    })
  )
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) data[i + c] = tables[c]![data[i + c]!]!
}

const dyed = new Map<string, string>()
const dyeing = new Map<string, Promise<string>>()
const keyOf = (id: string, color: string, size: number): string => `${id} ${color.toLowerCase()} ${sizeFor(size)}`

/** The dyed body when it's ready, so a face already seen shows at once. */
export const feltNow = (id: string, color: string, size: number): string | undefined => dyed.get(keyOf(id, color, size))

/** The body of `id` dyed in `color`, as a data: address. One dyeing for all the faces that ask for the same. */
export function felt(id: string, color: string, size: number): Promise<string> {
  const key = keyOf(id, color, size)
  let job = dyeing.get(key)
  if (!job) {
    job = make(id, color, sizeFor(size)).then((url) => (dyed.set(key, url), url))
    // One that failed is tried again by the next face that asks.
    job.catch(() => dyeing.delete(key))
    dyeing.set(key, job)
  }
  return job
}

async function make(id: string, color: string, px: number): Promise<string> {
  const img = new Image()
  img.src = await furOf(id)!()
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = px
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, px, px)
  const picture = ctx.getImageData(0, 0, px, px)
  dye(picture.data, color)
  ctx.putImageData(picture, 0, 0)
  return canvas.toDataURL()
}

// An eye is a patch of cream felt, and a look is only its shape: width, height, tilt and a nudge, in hundredths
// of the character's box. Left, then right. No mouth: the eyes say it all.
type Eye = readonly [w: number, h: number, tilt: number, dx: number, dy: number]
const LOOKS = {
  calm: [[7.4, 16, 0, 0, 0], [7.4, 16, 0, 0, 0]],
  curious: [[8, 17, -9, 0, 0], [6.6, 12.5, -9, 0, -2]],
  wink: [[7.6, 16, 5, 0, 0], [13.5, 4, -7, 0, 1]],
  puzzled: [[7.4, 16, -6, 0, 0], [10, 6.6, 22, 0, 1]],
  noticing: [[9, 19, 0, 0, -1], [9, 19, 0, 0, -1]],
  excited: [[11.5, 15, -5, 0, 0], [11.5, 15, 8, 0, 0]],
  wide: [[11, 14, 8, 0, 0], [14, 14, 0, 1, -1]],
  sleepy: [[13, 4.4, 6, 0, 0], [13, 4.4, -6, 0, 0]]
} satisfies Record<string, readonly [Eye, Eye]>
export type Look = keyof typeof LOOKS

// How much of the picture the character's own 100-wide box takes: the fur needs a little air around it.
export const FELT_SCALE = 0.947

/** Where each eye goes, in percent of the picture. A small face gets larger eyes: at a list's size the usual ones vanish. */
export function eyesOf(eyes: { x: number; y: number; spacing: number; scale: number }, look: Look, size: number): { x: number; y: number; w: number; h: number; tilt: number }[] {
  const grow = size <= 20 ? 1.34 : size <= 34 ? 1.24 : size <= 44 ? 1.12 : 1
  const apart = Math.max(eyes.spacing, 17) * 1.12 * grow
  const scale = (eyes.scale / 1.12) * grow * FELT_SCALE
  return LOOKS[look].map(([w, h, tilt, dx, dy], i) => ({
    x: 50 + (eyes.x - 50 + ((i ? 1 : -1) * apart) / 2 + dx) * FELT_SCALE + 1.2,
    y: 50 + (eyes.y - 50 + dy) * FELT_SCALE,
    w: w * scale,
    h: h * scale,
    tilt
  }))
}

// The little things a resting face does now and then: a look, and how the body goes with it (styles.css, is-…).
export interface Moment {
  look: Look
  move: string
  ms: number
}
export const MOMENTS: readonly Moment[] = [
  { look: 'calm', move: 'glance-left', ms: 1500 },
  { look: 'calm', move: 'glance-right', ms: 1500 },
  { look: 'calm', move: 'blink', ms: 700 },
  { look: 'wink', move: 'tilt', ms: 1200 },
  { look: 'curious', move: 'tilt', ms: 1900 },
  { look: 'excited', move: 'hop', ms: 1100 },
  { look: 'sleepy', move: 'doze', ms: 2200 }
]
// Clicked, or just given a new look: it jumps, with one of these.
export const REACTIONS: readonly Moment[] = [
  { look: 'excited', move: 'jump', ms: 1000 },
  { look: 'wink', move: 'jump', ms: 1000 },
  { look: 'curious', move: 'jump', ms: 1000 }
]
export const CHEER_MS = 1500
