// A person's own picture, in place of their initials, and a server's picture at the top of the sidebar:
// each person sets only their own; only whoever looks after the Tucano sets the server's; an image is
// inline and small, and a picture shows wherever the person does.
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { Db } from '../src/core/db'
import { isPersonPicture } from '../src/shared/person-picture'
import type { Person, Settings } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { bootCore, type Client } from './helpers/core'

// A 1×1 WebP, as the app sends one after shrinking a photo.
const PIC = 'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA=='

// What the screen reads: Ana with no picture, Bia with one.
const fake = { you: 'ana', people: [{ id: 'ana', name: 'Ana Lima', role: 'owner', about: '' }, { id: 'bia', name: 'Bia Souza', role: 'member', about: '', picture: PIC }] } as unknown as State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select({ ...real.getState(), ...fake }) }
})

describe('what a person picture may be', () => {
  it('is a small inline image, never an address or anything else', () => {
    expect(isPersonPicture(PIC)).toBe(true)
    expect(isPersonPicture('data:image/png;base64,iVBORw0KGgo=')).toBe(true)
    expect(isPersonPicture('https://example.com/me.png')).toBe(false) // looking at it would tell that site who looked
    expect(isPersonPicture('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false) // an SVG can carry script
    expect(isPersonPicture(`data:image/webp;base64,${'A'.repeat(40_001)}`)).toBe(false)
    expect(isPersonPicture('')).toBe(false)
  })
})

describe('through the real core', () => {
  let owner: Client
  let member: Client
  let db: Db
  beforeAll(async () => {
    const core = await bootCore()
    owner = core.connect()
    db = new Db(join(core.dataDir, 'tucano.db'))
    db.addPerson({ id: 'bia', name: 'Bia', role: 'member', about: '' })
    member = core.connect('bia')
  }, process.platform === 'win32' ? 60_000 : 30_000)

  it('each person sets and takes off their own picture, and everyone sees it', async () => {
    await member.call('setMyPicture', { picture: PIC })
    const seen = (await owner.call<{ people: Person[] }>('snapshot')).people.find((p) => p.id === 'bia')
    expect(seen?.picture).toBe(PIC)
    await member.call('setMyPicture', {})
    expect((await owner.call<{ people: Person[] }>('snapshot')).people.find((p) => p.id === 'bia')?.picture).toBeUndefined()
  })

  it('refuses what is not a small inline image', async () => {
    await expect(member.call('setMyPicture', { picture: 'https://example.com/me.png' })).rejects.toThrow(/imagem/i)
    await expect(member.call('setMyPicture', { picture: 'data:image/svg+xml;base64,PHN2Zz4=' })).rejects.toThrow(/imagem/i)
  })

  it("a server's picture is set by whoever looks after it, never by a member, and only as a safe image", async () => {
    await owner.call('updateSettings', { patch: { workspacePicture: PIC } })
    expect((await owner.call<{ settings: Settings }>('snapshot')).settings.workspacePicture).toBe(PIC)
    await expect(member.call('updateSettings', { patch: { workspacePicture: PIC } })).rejects.toThrow()
    await expect(owner.call('updateSettings', { patch: { workspacePicture: 'http://192.168.0.1/logo.png' } })).rejects.toThrow(/imagem|image/i)
    await owner.call('updateSettings', { patch: { workspacePicture: null } })
    expect((await owner.call<{ settings: Settings }>('snapshot')).settings.workspacePicture ?? undefined).toBeUndefined()
  })
})

describe('on screen', () => {

  it('shows the picture in the circle where the initials were, in Leve and in Completo', async () => {
    const { PersonFace } = await import('../src/renderer/src/components/leve/team/bits')
    const { PersonAvatar } = await import('../src/renderer/src/components/PersonPicture')
    expect(renderToStaticMarkup(<PersonFace id="bia" />)).toContain(`<img class="lvt-face__photo" src="${PIC}"`)
    expect(renderToStaticMarkup(<PersonFace id="ana" name="Ana Lima" />)).toContain('>AL<')
    expect(renderToStaticMarkup(<PersonAvatar id="bia" initials="BS" />)).toContain(`<img class="avatar__photo" src="${PIC}"`)
    expect(renderToStaticMarkup(<PersonAvatar id="ana" initials="AL" />)).toContain('>AL<')
  })
})
