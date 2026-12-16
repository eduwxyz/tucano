import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { saveUpload, UploadTooLarge } from '../src/server/upload'
import { MessageDraft } from '../src/renderer/src/components/Attachments'
import { MAX_FILE_BYTES } from '../src/shared/types'

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'tucano-upload-')) })
afterEach(() => { vi.restoreAllMocks(); rmSync(root, { force: true, recursive: true }) })

it('reserves same-name uploads independently and cleans only an interrupted upload', async () => {
  const save = (data: string) => saveUpload(Readable.from([Buffer.from(data)]), root, 'a.txt', 4)
  const paths = await Promise.all([save('one'), save('two')])
  expect(paths.map((p) => readFileSync(p, 'utf8'))).toEqual(['one', 'two'])
  await expect(save('too long')).rejects.toThrow(UploadTooLarge)
  const input = Readable.from((async function* () { yield Buffer.from('x'); throw new Error('cancel') })())
  await expect(saveUpload(input, root, 'a.txt', 4)).rejects.toThrow('cancel')
  expect(readdirSync(root)).toHaveLength(2)
})

it('propagates a failed write and closes the file before removing it', async () => {
  const probe = await open(join(root, 'probe'), 'w')
  const proto = Object.getPrototypeOf(probe)
  await probe.close()
  vi.spyOn(proto, 'writeFile').mockRejectedValueOnce(new Error('ENOSPC'))
  await expect(saveUpload(Readable.from([Buffer.from('x')]), root, 'a', 10)).rejects.toThrow('ENOSPC')
  expect(readdirSync(root)).toEqual(['probe'])
})

it('keeps two pending batches in the original draft, retains partial errors and waits for send confirmation', async () => {
  const draft = new MessageDraft()
  const other = new MessageDraft()
  draft.setText('hello')
  const big = { name: 'big', type: 'application/pdf', size: MAX_FILE_BYTES + 1 } as File
  let finish!: (path: string) => void
  const first = draft.add([big], () => new Promise((resolve) => { finish = resolve }))
  const second = draft.add([big], async () => { throw new Error('offline') })
  const deliver = vi.fn(async () => false)
  await second
  expect(draft.read().pending).toBe(1)
  await draft.send(deliver)
  expect(deliver).not.toHaveBeenCalled()
  finish('/ok.pdf')
  await first
  expect(draft.read().text).toContain('/ok.pdf')
  expect(draft.read().note).toContain('offline')
  expect(other.read().text).toBe('')
  await draft.send(deliver)
  expect(draft.read().text).toContain('hello')
  await draft.send(async () => true)
  expect(draft.read().text).toBe('')
})
