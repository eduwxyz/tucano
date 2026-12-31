// The Christmas hat, worn: made for each head from the head's own outline, in the same strands as its fur (fur.js).
// The rim bows round the head, the head's fur comes up over the rim's lower edge, and what is just under it is in
// its shade.

/* global drawFur, VIEW */
/* exported drawHat */
// Where on the head the middle of the hat goes, and its tilt in degrees. The rest comes from the outline, unless a
// head needs its own: `w` how wide the rim is, `y` how low it sits.
const HATS = {
  'tucano-face': { x: 55, tilt: 9 },
  barbell: { x: 50, tilt: 0 },
  book: { x: 52, tilt: 5 },
  brain: { x: 54, tilt: 8 },
  bull: { x: 50, tilt: 0, w: 47 },
  bunny: { x: 50, tilt: 6, w: 37, y: 44 }, // between the ears
  camera: { x: 51, tilt: 5, w: 38 },
  cat: { x: 50, tilt: 0, w: 42 },
  chat: { x: 54, tilt: 8 },
  cloud: { x: 51, tilt: 6 },
  controller: { x: 52, tilt: 6 },
  ghost: { x: 52, tilt: 9 },
  lightbulb: { x: 51, tilt: 8 },
  magnifier: { x: 43, tilt: 6 },
  mug: { x: 44, tilt: 6 },
  'paint-brush': { x: 76, tilt: 18, w: 27 }, // on the tip
  palette: { x: 54, tilt: 7 },
  rocket: { x: 51, tilt: 7, w: 35 },
  shield: { x: 53, tilt: 7 },
  sprout: { x: 66, tilt: 12, w: 33 }, // on a leaf
  star: { x: 51, tilt: 7, w: 34, y: 25 },
  'watering-can': { x: 49, tilt: 4 },
  'witch-hat': { x: 62, tilt: 9, w: 38 }
}
const RED = { color: '#d22a26', tone: [0.235, 0.43, 0.66], under: '#6d1210' }
const WHITE = { color: '#fdf6ea', tone: [-0.02, 0.6, 0.95], under: '#cbbfae' }

// How far the rim's middle hangs below its ends, and half its thickness, in rim widths.
const SAG = 0.115
const THICK = 0.098
const rimAt = (u) => SAG * (0.5 - 4 * u * u)

function fit(id, path, eyes) {
  const at = HATS[id]
  if (!at) throw new Error(`${id} has no place for the hat: add it to HATS in hat.js`)
  const outline = new Path2D(path)
  const probe = document.createElement('canvas').getContext('2d')
  const inside = (x, y) => probe.isPointInPath(outline, x, y)
  let top = 0
  while (top < 90 && !inside(at.x, top)) top += 0.5
  let [left, right] = [at.x, at.x]
  while (inside(left - 0.5, top + 11)) left -= 0.5
  while (inside(right + 0.5, top + 11)) right += 0.5
  const head = right - left
  // A narrow head goes into the hat; on a wide one the hat sinks into the fur.
  const w = at.w ?? Math.max(26, Math.min(52, head > 52 ? head * 0.7 : head * 1.06 + 2))
  const own = id === 'bunny'
  return { w, x: own || head > 62 ? at.x : (left + right) / 2, y: at.y ?? Math.min(top + w * 0.15 + 1.5, eyes.y - 9.5 - w * 0.19), tilt: (at.tilt * Math.PI) / 180 }
}

function hatParts(id, path, eyes) {
  const { x, y, w, tilt } = fit(id, path, eyes)
  const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)]
  // The hat is drawn flat, one rim wide, and laid on the head.
  const onHead = ([u, v]) => `${(x + (u * cos - v * sin) * w).toFixed(2)} ${(y + (u * sin + v * cos) * w).toFixed(2)}`
  const shape = (points) => `M${points.map(onHead).join('L')}Z`
  const toHat = (px, py) => {
    const [a, b] = [(px - x) / w, (py - y) / w]
    return [a * cos + b * sin, b * cos - a * sin]
  }
  const steps = Array.from({ length: 25 }, (_, i) => i / 24 - 0.5)
  const half = (u) => THICK * Math.sqrt(Math.max(0, 1 - (2 * u) ** 10))
  const rim = [...steps.map((u) => [u, rimAt(u) - half(u) - 0.01]), ...steps.toReversed().map((u) => [u, rimAt(u) + half(u)])]
  const bezier = (a, b, c, d) =>
    Array.from({ length: 15 }, (_, i) => {
      const [t, q] = [i / 14, 1 - i / 14]
      return [0, 1].map((k) => q ** 3 * a[k] + 3 * q * q * t * b[k] + 3 * q * t * t * c[k] + t ** 3 * d[k])
    })
  const cap = [...bezier([-0.42, -0.07], [-0.46, -0.36], [-0.26, -0.6], [0.03, -0.6]), ...bezier([0.03, -0.6], [0.3, -0.6], [0.49, -0.36], [0.6, -0.04]), [0.56, 0.05], [0.46, 0.01], [0, 0.06], [-0.36, -0.02]]
  const bobble = Array.from({ length: 30 }, (_, i) => [0.53 + 0.15 * Math.cos((i * Math.PI) / 15), 0.015 + 0.15 * Math.sin((i * Math.PI) / 15)])
  // How far below the rim a point of the head is, in the character's box.
  const below = (px, py) => {
    const [u, v] = toHat(px, py)
    const out = Math.abs(u) - 0.46
    return out > 0 ? Math.hypot(out, Math.max(0, Math.abs(v - rimAt(0.46)) - THICK * 0.7)) * w + 1.5 : (v - rimAt(u) - THICK) * w
  }
  const k = w / 48
  const len = Math.min(1.1, k)
  return {
    below,
    cap: { ...RED, path: shape(cap), shift: 30, hairs: Math.round(30000 * k), len: 4.6 * len, puff: 40 },
    rim: { ...WHITE, path: shape(rim), shift: 30, hairs: Math.round(24000 * k), len: 2.9 * len, puff: 18 },
    bobble: { ...WHITE, path: shape(bobble), shift: 30, hairs: Math.round(13000 * k), len: 4.8 * len, puff: 24 },
    // The head's fur that comes up over the rim.
    fringe: {
      path,
      under: null,
      hairs: Math.round(5600 * k),
      len: 4.6,
      comb: [sin, -cos, 0.75],
      only: (px, py, r) => {
        const d = below(px, py)
        const [u] = toHat(px, py)
        return d > 0.3 && d < 9 && r < Math.exp(-Math.max(0, d - 3.6) / 1.7) && u > -0.46 && u < 0.5
      }
    }
  }
}

/** The hat alone, to lay over the character: gone where the head's fur covers it, and with the shade it throws. */
function drawHat(id, path, eyes, size) {
  const { below, cap, rim, bobble, fringe } = hatParts(id, path, eyes)
  const hat = drawFur([cap, rim], { size })
  const ctx = hat.getContext('2d')
  const layer = (operation, picture) => {
    ctx.globalCompositeOperation = operation
    ctx.drawImage(picture, 0, 0, hat.width, hat.height)
  }
  layer('destination-out', drawFur([fringe], { size }))
  layer('source-over', drawFur([bobble], { size }))
  const shade = document.createElement('canvas')
  shade.width = 240
  shade.height = 276
  const pen = shade.getContext('2d')
  const pixels = pen.createImageData(shade.width, shade.height)
  const toBox = (n) => (n * 100 - 50) / 0.947 + 50
  for (let y = 0; y < shade.height; y++)
    for (let x = 0; x < shade.width; x++) {
      const d = below(toBox((x / shade.width) * VIEW.width + VIEW.left), toBox((y / shade.height) * VIEW.height + VIEW.top))
      pixels.data[(y * shade.width + x) * 4 + 3] = d > -8 && d < 14 ? 105 * Math.exp(-Math.max(0, d) / 3.6) : 0
    }
  pen.putImageData(pixels, 0, 0)
  // Only on the head, never on what is behind it.
  const onHead = drawFur([{ path, hairs: 60000, len: 5 }], { size })
  const on = onHead.getContext('2d')
  on.globalCompositeOperation = 'source-in'
  on.imageSmoothingQuality = 'high'
  on.drawImage(shade, 0, 0, onHead.width, onHead.height)
  layer('destination-over', onHead)
  return hat
}
