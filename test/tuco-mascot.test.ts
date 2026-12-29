// Tuco in the toucan's place: off until the person turns him on, and each person's own.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { settingsPatchError } from '../src/core/settings-patch'
import { Db } from '../src/core/db'
import { People } from '../src/core/people'
import { can } from '../src/core/policy-people'
import { dockIconFile } from '../src/shared/mascot'
import type { Settings } from '../src/shared/types'

describe('the switch', () => {
  it('is a yes or no setting, and null puts it back to off', () => {
    expect(settingsPatchError({ tucoMascot: true })).toBeUndefined()
    expect(settingsPatchError({ tucoMascot: null })).toBeUndefined()
    expect(settingsPatchError({ tucoMascot: 'on' })).toBeDefined()
  })

  it("is each person's own: the owner picking Tuco doesn't change a member's toucan, nor the other way around", () => {
    const db = new Db(':memory:')
    const people = new People(db)
    const ana = db.owner()
    const r = people.join(people.createInvite(ana, { role: 'member' }).code, 'Bia')
    if (!('person' in r)) throw new Error(r.error)
    const bia = r.person
    expect(can(bia, { kind: 'settings', keys: ['tucoMascot'] })).toBe(true)
    const base = { workspaceName: 'Ana', theme: 'light', language: 'pt', tucoMascot: true } as Settings
    expect(people.settingsFor(bia, base).tucoMascot).toBeUndefined()
    expect(people.takePrefs(bia, { tucoMascot: true })).toEqual({})
    expect(people.settingsFor(bia, { ...base, tucoMascot: false }).tucoMascot).toBe(true)
  })
})

describe("the Dock's icon", () => {
  it('is the one of the toucan picked, with the hat or without it', () => {
    expect(dockIconFile(false, false)).toBe('icon.png')
    expect(dockIconFile(false, true)).toBe('icon-natal.png')
    expect(dockIconFile(true, false)).toBe('icon-tuco.png')
    expect(dockIconFile(true, true)).toBe('icon-tuco-natal.png')
  })

  // The app keeps the icon it has when a file isn't there, and says nothing.
  it('ships with the app, whichever it is', () => {
    const root = join(import.meta.dirname, '..')
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { build: { extraResources: { from: string; to: string }[] } }
    for (const file of [dockIconFile(false, false), dockIconFile(false, true), dockIconFile(true, false), dockIconFile(true, true)]) {
      expect(existsSync(join(root, 'build', file)), file).toBe(true)
      expect(pkg.build.extraResources).toContainEqual({ from: `build/${file}`, to: file })
    }
  })
})
