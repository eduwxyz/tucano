// An image made to fit (a big screenshot of this computer, on its way to a server it's lent to): the same
// picture, first as it is and as a JPEG, then smaller, until it takes no more than was asked.
export interface Picture {
  isEmpty(): boolean
  getSize(): { width: number; height: number }
  resize(o: { width: number; quality: 'good' }): Picture
  toPNG(): Buffer
  toJPEG(quality: number): Buffer
}

export function shrinkPicture(image: Picture, max: { bytes: number; side: number }): Buffer | undefined {
  if (image.isEmpty()) return undefined
  const { width, height } = image.getSize()
  const fits = Math.min(1, max.side / Math.max(width, height))
  for (const part of [1, 0.75, 0.5, 0.35]) {
    const scale = fits * part
    const img = scale < 1 ? image.resize({ width: Math.max(1, Math.floor(width * scale)), quality: 'good' }) : image
    if (part === 1) {
      const png = img.toPNG() // text stays sharp
      if (png.length <= max.bytes) return png
    }
    for (const quality of [88, 72]) {
      const jpg = img.toJPEG(quality)
      if (jpg.length <= max.bytes) return jpg
    }
  }
  return undefined
}
