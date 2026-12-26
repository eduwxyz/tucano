import { isPersonPicture } from '../../shared/person-picture'
import { isWorkspacePicture } from '../../shared/workspace-picture'

// A picked photo as a square of 128 px, cut from its middle: enough for any place a face shows, and
// small enough to travel with every snapshot (an agent's picture, a person's).
// As WebP where the browser writes it. Safari doesn't: asked for one, it answers a PNG without a word, and a
// photo in PNG is longer than a person's or a workspace's picture may be. That goes as JPEG, which every
// browser writes and which leaves a photo of this size far under both limits. A drawing in PNG that fits is
// kept, with what it has transparent.
export async function squarePicture(file: File): Promise<string> {
  const image = await createImageBitmap(file)
  const side = Math.min(image.width, image.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const context = canvas.getContext('2d')!
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 128, 128)
  image.close()
  const picture = canvas.toDataURL('image/webp', 0.85)
  if (isPersonPicture(picture) && isWorkspacePicture(picture)) return picture
  // JPEG has no transparency: white goes behind, or what is transparent would turn black.
  context.globalCompositeOperation = 'destination-over'
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, 128, 128)
  return canvas.toDataURL('image/jpeg', 0.85)
}
