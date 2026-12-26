// The square a picked picture becomes, in a browser that writes WebP and in Safari, which answers a PNG
// instead. The canvas is a stand-in that keeps what was done to it, in order.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { squarePicture } from '../src/renderer/src/picture-file'
import { isPersonPicture, PERSON_PICTURE_MAX_CHARS } from '../src/shared/person-picture'
import { isWorkspacePicture, PICTURE_MAX_CHARS } from '../src/shared/workspace-picture'

const written = (type: string, chars: number): string => `data:${type};base64,${'A'.repeat(chars)}`

let write: (type: string) => string
let steps: string[]
beforeEach(() => {
  steps = []
  const context = {
    fillStyle: '#000000',
    globalCompositeOperation: 'source-over',
    drawImage: (_image: unknown, ...area: number[]) => void steps.push(`picture ${area.join(' ')}`),
    fillRect: (...area: number[]) => void steps.push(`${context.fillStyle} ${context.globalCompositeOperation} ${area.join(' ')}`)
  }
  const canvas = { width: 0, height: 0, getContext: () => context, toDataURL: (type: string) => (steps.push(type), write(type)) }
  vi.stubGlobal('document', { createElement: () => canvas })
  vi.stubGlobal('createImageBitmap', async () => ({ width: 4032, height: 3024, close: () => {} }))
})
afterEach(() => vi.unstubAllGlobals())

const photo = new File(['photo'], 'photo.jpg', { type: 'image/jpeg' })
const SQUARE = 'picture 504 0 3024 3024 0 0 128 128'
// Safari: a PNG for anything but a JPEG.
const safari = (png: number) => (type: string): string => (type === 'image/jpeg' ? written(type, 12_000) : written('image/png', png))

describe('a picked picture', () => {
  it('is a WebP where the browser writes one', async () => {
    write = (type) => written(type, 6_000)
    expect(await squarePicture(photo)).toMatch(/^data:image\/webp;/)
    expect(steps).toEqual([SQUARE, 'image/webp'])
  })

  it('stays the PNG Safari answers when it fits, with nothing painted behind it', async () => {
    write = safari(6_000)
    expect(await squarePicture(photo)).toMatch(/^data:image\/png;/)
    expect(steps).toEqual([SQUARE, 'image/webp'])
  })

  // The same square goes to a person, an agent or a workspace: it meets the shorter of the two limits.
  it.each([
    ['a person', PERSON_PICTURE_MAX_CHARS + 1],
    ['a workspace, though not for a person', PICTURE_MAX_CHARS + 1]
  ])('is a JPEG over white when the PNG is too long for %s', async (_whose, chars) => {
    write = safari(chars)
    const picture = await squarePicture(photo)
    expect(picture).toMatch(/^data:image\/jpeg;/)
    expect(isPersonPicture(picture)).toBe(true)
    expect(isWorkspacePicture(picture)).toBe(true)
    expect(steps).toEqual([SQUARE, 'image/webp', '#ffffff destination-over 0 0 128 128', 'image/jpeg'])
  })
})
