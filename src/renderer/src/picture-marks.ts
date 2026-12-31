// A picture with the person's numbered marks on it, as one image: what goes with their message, so the agent sees
// exactly where each one is, whatever model reads it.
import { MAX_IMAGE_BYTES, type Artifact, type ImageUpload } from '../../shared/types'
import { toPromptImage } from './image-menu'
import { artifactUrl } from './store'

export interface PictureMark {
  x: number // 0 to 1, from the left
  y: number // from the top
  text: string
}

const LONGEST = 2_000 // the side a model still reads whole

export async function markedPicture(a: Artifact, marks: readonly PictureMark[]): Promise<ImageUpload | undefined> {
  const got = await toPromptImage(artifactUrl(a), a.title)
  if (!got) return undefined
  const img = new Image()
  img.src = `data:${got.mime};base64,${got.data}`
  try {
    await img.decode()
  } catch {
    return undefined
  }
  const [w, h] = [img.naturalWidth || 1000, img.naturalHeight || 1000]
  const scale = Math.min(1, LONGEST / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const c = canvas.getContext('2d')
  if (!c) return undefined
  c.fillStyle = '#fff' // under a picture with no background
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.drawImage(img, 0, 0, canvas.width, canvas.height)
  const r = Math.max(13, Math.round(Math.max(canvas.width, canvas.height) / 46))
  marks.forEach((m, i) => {
    const [x, y] = [m.x * canvas.width, m.y * canvas.height]
    c.beginPath()
    c.arc(x, y, r, 0, Math.PI * 2)
    c.fillStyle = '#ff8c24'
    c.fill()
    c.lineWidth = Math.max(2, r / 6)
    c.strokeStyle = '#fff'
    c.stroke()
    c.fillStyle = '#1d1207'
    c.font = `700 ${Math.round(r * 1.15)}px Inter, system-ui, sans-serif`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(String(i + 1), x, y + r * 0.06)
  })
  const name = `${a.title || a.name}`.replace(/\.[a-z0-9]{2,5}$/i, '')
  for (const [mime, quality] of [['image/png', undefined], ['image/jpeg', 0.9], ['image/jpeg', 0.7]] as const) {
    const data = canvas.toDataURL(mime, quality).split(',')[1] ?? ''
    if (data && data.length * 0.75 <= MAX_IMAGE_BYTES) return { name: `${name}.${mime === 'image/png' ? 'png' : 'jpg'}`, mime, data, marks: a.id }
  }
  return undefined
}
