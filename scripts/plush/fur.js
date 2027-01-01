// Plush, strand by strand, in the browser (make.mjs loads it into a page). `drawFur(parts, options)` paints the
// parts one over the other on a WebGL2 canvas and returns it.
//
// A part is an outline (an SVG path in the character's own 100-wide box) covered in strands:
//   hairs, len     how many, and how long in that box
//   color          its own color ('#rrggbb'); without one it comes out in gray, for the app to dye (src/renderer/src/felt.ts)
//   tone           the strand's light that is its darkest, its middle and its palest shade
//   puff           how far in from the edge the body stops rising (256ths of the picture)
//   thick          strand width, 1 by default
//   under          the color under the strands; none for a part that is only strands
//   shift          a part that reaches over the top of the box is worked out this much lower, then put back
//   only(x, y, r)  keeps the strands it says yes to; r is a random number for that strand
//   shade(x, y)    how much light to take off there
//   comb           [x, y, strength]: the way its strands are brushed

/* exported drawFur, VIEW */
// What the canvas shows, with the character's picture as 0 to 1: room at the sides, and over it for a hat.
const VIEW = { left: -0.1, top: -0.34, width: 1.2, height: 1.38 }
// The character's 100-wide box in its picture: the fur needs air around it (FELT_SCALE in felt.ts).
const SCALE = 0.947
const GRID = 256
const SEGMENTS = 5

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
const toBox = (n) => ((n / GRID) * 100 - 50) / SCALE + 50

// The same numbers every time, so the pictures only change when the recipe does.
function randomFrom(seed) {
  let s = seed
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296
}

// The outline as a mask, and the soft round body it makes: high in the middle, down to nothing at the edge.
function bodyOf(part) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = GRID * 2
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const k = (canvas.width / 100) * SCALE
  ctx.setTransform(k, 0, 0, k, GRID - 50 * k, GRID - 50 * k + k * (part.shift ?? 0))
  ctx.fillStyle = part.under ?? '#fff'
  ctx.fill(new Path2D(part.path))
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.width).data
  const inside = new Uint8Array(GRID * GRID)
  const depth = new Float32Array(GRID * GRID)
  for (let y = 0; y < GRID; y++)
    for (let x = 0; x < GRID; x++) {
      const i = y * GRID + x
      inside[i] = pixels[(y * 2 * canvas.width + x * 2) * 4 + 3] > 127 ? 1 : 0
      depth[i] = inside[i] ? 1e9 : 0
    }
  // How far in each point is: two passes, one from each corner.
  const at = (x, y) => (x < 0 || y < 0 || x >= GRID || y >= GRID ? 0 : depth[y * GRID + x])
  const sweep = (d) => {
    for (let j = 0; j < GRID; j++)
      for (let l = 0; l < GRID; l++) {
        const [x, y] = d > 0 ? [l, j] : [GRID - 1 - l, GRID - 1 - j]
        const i = y * GRID + x
        if (depth[i]) depth[i] = Math.min(depth[i], at(x - d, y) + 1, at(x, y - d) + 1, at(x - d, y - d) + Math.SQRT2, at(x + d, y - d) + Math.SQRT2)
      }
  }
  sweep(1)
  sweep(-1)
  const radius = Math.min(part.puff ?? 62, depth.reduce((a, b) => Math.max(a, b), 0))
  let height = depth.map((d) => Math.sqrt(Math.max(0, 1 - (1 - Math.min(1, d / radius)) ** 2)) * radius)
  const clamp = (n) => Math.min(GRID - 1, Math.max(0, n))
  for (let pass = 0; pass < 3; pass++)
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const soft = new Float32Array(GRID * GRID)
      for (let y = 0; y < GRID; y++)
        for (let x = 0; x < GRID; x++) {
          let sum = 0
          for (let e = -4; e <= 4; e++) sum += height[clamp(y + e * dy) * GRID + clamp(x + e * dx)]
          soft[y * GRID + x] = sum / 9
        }
      height = soft
    }
  const heightAt = (x, y) => {
    x = Math.min(GRID - 2, Math.max(0, x))
    y = Math.min(GRID - 2, Math.max(0, y))
    const [X, Y] = [x | 0, y | 0]
    const [u, v] = [x - X, y - Y]
    const i = Y * GRID + X
    return (height[i] * (1 - u) + height[i + 1] * u) * (1 - v) + (height[i + GRID] * (1 - u) + height[i + GRID + 1] * u) * v
  }
  return { canvas, inside, heightAt, radius }
}

// Smooth noise: what turns the strands into swirls and gathers them in tufts.
function noiseFrom(random) {
  const grid = new Float32Array(65536).map(() => random())
  const at = (x, y) => grid[(x & 255) + (y & 255) * 256]
  const ease = (t) => t * t * (3 - 2 * t)
  return (x, y) => {
    x += 100
    y += 100
    const [X, Y] = [Math.floor(x), Math.floor(y)]
    const [u, v] = [ease(x - X), ease(y - Y)]
    return (at(X, Y) * (1 - u) + at(X + 1, Y) * u) * (1 - v) + (at(X, Y + 1) * (1 - u) + at(X + 1, Y + 1) * u) * v
  }
}

// Sixteen numbers a strand: root, where it goes, length, bend, light, width, and its color and tone.
function strandsOf(part) {
  const random = randomFrom(7)
  const { canvas, inside, heightAt, radius } = bodyOf(part)
  const noise = noiseFrom(random)
  const roots = []
  for (let tries = 0; roots.length < part.hairs && tries < 4e6; tries++) {
    const [x, y] = [random() * GRID, random() * GRID]
    if (!inside[(y | 0) * GRID + (x | 0)] || (part.only && !part.only(toBox(x), toBox(y), random()))) continue
    const nx = (heightAt(x - 2, y) - heightAt(x + 2, y)) / 4
    const ny = (heightAt(x, y - 2) - heightAt(x, y + 2)) / 4
    const n = Math.hypot(nx, ny, 1)
    roots.push([x, y, nx / n, ny / n, 1 / n, heightAt(x, y) + random() * radius * 0.16])
  }
  // The edge first and the middle last: a strand lies over the roots of the ones further out.
  roots.sort((a, b) => a[5] - b[5])
  const unit = SCALE / 100
  const out = new Float32Array(roots.length * 16)
  const own = part.color ? [...rgb(part.color), ...part.tone] : [-1, 0, 0, 0, 0, 0]
  roots.forEach(([x, y, nx, ny, nz], i) => {
    const [u, v] = [x / GRID, y / GRID]
    const swirl = noise(u * 5.2, v * 5.2) * 9.42
    const wave = noise(u * 15 + 40, v * 15) - 0.5
    const tuft = noise(u * 34 + 9, v * 34 + 3)
    const rim = Math.min(1, Math.hypot(nx, ny) * 1.15)
    const loose = (1 - rim * 0.72) * 0.5
    // Outward, a little down, and turned by the swirl; at the edge, almost only outward.
    let dx = nx * 1.25 + Math.cos(swirl) * loose + (random() - 0.5) * 0.34
    let dy = ny * 1.25 + 0.26 + Math.sin(swirl) * loose + (random() - 0.5) * 0.34
    if (part.comb) {
      dx = dx * 0.5 + part.comb[0] * part.comb[2]
      dy = dy * 0.3 + part.comb[1] * part.comb[2]
    }
    const d = Math.hypot(dx, dy) || 1
    const length = part.len * unit * (0.42 + 0.5 * random() + 0.34 * tuft) * (0.72 + 0.34 * rim)
    const bend = (wave * 1.5 + (random() - 0.5) * 0.5) * 0.42
    // Lit from above and a little to the left.
    const lit = Math.max(0, nx * -0.28 + ny * -0.74 + nz * 0.61)
    const light = 0.3 + lit * 0.36 + (0.5 - v) * 0.16 + (tuft - 0.5) * 0.13 + (random() - 0.5) * 0.12 - wave * 0.04 - (part.shade?.(toBox(x), toBox(y)) ?? 0)
    const width = ((part.thick ?? 1) * (1.1 + random() * 0.85)) / 900
    out.set([u, v - (part.shift ?? 0) * unit, (dx / d) * length, (dy / d) * length, length, bend, light, width, rim, random(), ...own], i * 16)
  })
  return { out, canvas: part.under === null ? undefined : canvas, shift: (part.shift ?? 0) * unit }
}

const VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec2 at;      // along the strand, and which side of it
layout(location = 1) in vec4 root;    // root, direction and length
layout(location = 2) in vec4 body;    // length, bend, light, width
layout(location = 3) in vec2 more;    // how near the edge, a random number
layout(location = 4) in vec3 color;
layout(location = 5) in vec3 tone;
uniform float pixel;
out float along, light, side;
out vec3 dyeColor, dyeTone;
vec2 curve(float t) { return root.xy + root.zw * (t * 1.04 - t * t * .04) + vec2(-root.w, root.z) * body.y * t * t + vec2(0., .08 * t * t) * body.x; }
void main() {
  vec2 p = curve(at.x), n = normalize(curve(min(1., at.x + .1)) - curve(max(0., at.x - .1)) + 1e-6);
  p += vec2(-n.y, n.x) * at.y * max(body.w * (1.5 - 1.12 * at.x), .55 * pixel) * .5;
  along = at.x; side = at.y; light = body.z; dyeColor = color; dyeTone = tone;
  gl_Position = vec4((p.x - ${VIEW.left.toFixed(2)}) / ${VIEW.width.toFixed(2)} * 2. - 1., 1. - (p.y - (${VIEW.top.toFixed(2)})) / ${VIEW.height.toFixed(2)} * 2., 0., 1.);
}`
// Light to shade, 0 to 1 with the color itself at one half; then the color, as felt.ts dyes it.
const FRAGMENT = `#version 300 es
precision highp float;
in float along, light, side;
in vec3 dyeColor, dyeTone;
uniform vec3 gray;
out vec4 o;
float shadeOf(float g, vec3 tone) { return clamp(g < tone.y ? .06 + (g - tone.x) / (tone.y - tone.x) * .44 : .5 + (g - tone.y) / (tone.z - tone.y) * .46, 0., 1.); }
vec3 dye(float e, vec3 color) {
  vec3 deep = pow(color, vec3(1.5)) * .5, pale = (1. - color) * .4 + step(vec3(.35), color) * .06;
  return e < .5 ? deep + (color - deep) * pow(e * 2., .85) : color + pale * pow(e * 2. - 1., 1.15) * .75;
}
void main() {
  float g = light * (.6 + .6 * along);
  o = vec4(dyeColor.r < 0. ? vec3(shadeOf(g, gray)) : dye(shadeOf(g, dyeTone), dyeColor), (.88 - .42 * along) * (1. - .45 * side * side));
}`

/** `gray`: the tone of the parts without a color. `size`: the character's picture in pixels; the canvas is VIEW of that. */
function drawFur(parts, { gray = [0.248, 0.466, 0.819], size = 1024 } = {}) {
  const strands = parts.map(strandsOf)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(size * VIEW.width)
  canvas.height = Math.round(size * VIEW.height)
  const gl = document.createElement('canvas').getContext('webgl2', { antialias: true, preserveDrawingBuffer: true })
  if (!gl) throw new Error('no WebGL2 here')
  gl.canvas.width = canvas.width
  gl.canvas.height = canvas.height
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  gl.useProgram(program)
  gl.viewport(0, 0, canvas.width, canvas.height)
  gl.enable(gl.BLEND)
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.uniform1f(gl.getUniformLocation(program, 'pixel'), 1 / size)
  gl.uniform3fv(gl.getUniformLocation(program, 'gray'), gray)
  const ribbon = Array.from({ length: SEGMENTS + 1 }, (_, i) => [i / SEGMENTS, -1, i / SEGMENTS, 1]).flat()
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(ribbon), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  for (const [slot, count, from] of [[1, 4, 0], [2, 4, 16], [3, 2, 32], [4, 3, 40], [5, 3, 52]]) {
    gl.enableVertexAttribArray(slot)
    gl.vertexAttribPointer(slot, count, gl.FLOAT, false, 64, from)
    gl.vertexAttribDivisor(slot, 1)
  }
  const ctx = canvas.getContext('2d')
  for (const { out, canvas: under, shift } of strands) {
    // What shows between the strands.
    if (under) ctx.drawImage(under, -VIEW.left * size, (-VIEW.top - shift) * size, size, size)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.bufferData(gl.ARRAY_BUFFER, out, gl.STATIC_DRAW)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, ribbon.length / 2, out.length / 16)
    ctx.drawImage(gl.canvas, 0, 0)
  }
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return canvas
}
