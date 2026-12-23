// Draws the plush pictures the app loads: a gray body and a Christmas hat for every character, and an eye.
//
//   node scripts/plush/make.mjs [all | id,id…] [where to write, instead of the app's assets]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { examples } from 'open-bot-avatar'
import { chromium } from 'playwright'
import { FACE } from '../../src/shared/felt.ts'

const here = (path) => fileURLToPath(new URL(path, import.meta.url))
const [ids = 'all', out = here('../../src/renderer/src/assets')] = process.argv.slice(2)
const gallery = JSON.parse(readFileSync(here('../../src/renderer/src/assets/bot-avatars.json'), 'utf8'))
const characters = [FACE, ...examples, ...gallery].filter((c) => ids === 'all' || ids.split(',').includes(c.id))
if (!characters.length) throw new Error(`no character called ${ids}`)
for (const folder of ['felt', 'hats']) mkdirSync(join(out, folder), { recursive: true })

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
page.on('pageerror', (error) => {
  throw error
})
for (const file of ['fur.js', 'hat.js']) await page.addScriptTag({ path: here(file) })
await page.evaluate(() => {
  const shrink = (from, [x, y, w, h], width, quality) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = Math.round((width * h) / w)
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(from, x, y, w, h, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/webp', quality)
  }
  const SIZE = 1024
  // The body fills the character's own picture; the hat's takes the room over it too (.agent-hat in styles.css).
  window.bodyPicture = (path) => shrink(drawFur([{ path, hairs: 100000, len: 7.4, under: '#383838' }], { size: SIZE }), [-VIEW.left * SIZE, -VIEW.top * SIZE, SIZE, SIZE], 512, 0.8)
  window.hatPicture = (id, path, eyes) => {
    const hat = drawHat(id, path, eyes, SIZE)
    return shrink(hat, [0, 0, hat.width, hat.height], 384, 0.8)
  }
  window.eyePicture = () => {
    const eye = { path: 'M50 8C64 8 71 20 71 34V66C71 80 64 92 50 92C36 92 29 80 29 66V34C29 20 36 8 50 8Z', hairs: 60000, len: 5.5, thick: 2, color: '#fbf4e6', tone: [-0.1, 0.52, 0.95], under: '#d9cfbd' }
    // To the ends of its fur: the capsule is 42 by 84 of the box, and a strand sticks out about 4.
    return shrink(drawFur([eye], { size: SIZE }), [(-VIEW.left + 0.5 - 0.5 * 0.947 * 0.5) * SIZE, (-VIEW.top + 0.5 - 0.5 * 0.947 * 0.92) * SIZE, 0.947 * 0.5 * SIZE, 0.947 * 0.92 * SIZE], 128, 0.88)
  }
})
const save = (path, url) => writeFileSync(join(out, path), Buffer.from(url.split(',')[1], 'base64'))
for (const { id, body, eyes } of characters) {
  save(`felt/${id}.webp`, await page.evaluate((path) => window.bodyPicture(path), body.path))
  save(`hats/${id}.webp`, await page.evaluate((a) => window.hatPicture(...a), [id, body.path, eyes]))
  console.log('drew', id)
}
if (ids === 'all') save('plush-eye.webp', await page.evaluate(() => window.eyePicture()))
await browser.close()
