// Tuco in the toucan's place: off until the person turns him on, and each person's own.
import { describe, expect, it } from 'vitest'
import { settingsPatchError } from '../src/core/settings-patch'
import { Db } from '../src/core/db'
import { People } from '../src/core/people'
import { can } from '../src/core/policy-people'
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
