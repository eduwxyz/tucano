import { mkdir, open, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import type { Readable } from 'node:stream'

export class UploadTooLarge extends Error {}

// Reserve the name at open time. Only this request may unlink the file it acquired.
// Read one chunk at a time so a slow disk applies backpressure to the request.
export async function saveUpload(input: Readable, dir: string, name: string, limit: number): Promise<string> {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  for (let n = 1; ; n++) {
    const path = join(dir, n === 1 ? name : name.replace(/(\.[^.]*)?$/, ` (${n})$1`))
    const file = await open(path, 'wx', 0o600).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'EEXIST') return undefined
      throw err
    })
    if (!file) continue
    try {
      let size = 0
      try {
        for await (const chunk of input.iterator({ destroyOnReturn: false })) {
          size += chunk.length
          if (size > limit) throw new UploadTooLarge()
          await file.writeFile(chunk)
        }
      } finally {
        await file.close()
      }
      return path
    } catch (err) {
      await unlink(path).catch(() => {})
      throw err
    }
  }
}
