// The Wiki manager setting has one declaration in each place a workspace setting needs, and a real
// selector in Settings > Wiki that writes it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GENERAL_SETTINGS } from '../src/shared/workspaces'
import { NEEDS } from '../src/core/policy-people'
import { settingsPatchError } from '../src/core/settings-patch'

const root = join(__dirname, '..')
const read = (file: string): string => readFileSync(join(root, file), 'utf8')

describe('the default wiki manager', () => {
  it('is a workspace setting in every declaration', () => {
    expect(read('src/shared/types.ts')).toMatch(/wikiManager\?: string/)
    expect(settingsPatchError({ wikiManager: 'lia' })).toBeUndefined()
    expect(GENERAL_SETTINGS).toContain('wikiManager')
    expect(NEEDS).toHaveProperty('updateSettings')
  })

  it('has a labelled selector on the Wiki settings surface', () => {
    const source = read('src/renderer/src/components/Wiki.tsx')
    expect(source).toContain("value={s.wikiManager ?? ''}")
    expect(source).toContain("updateSettings({ wikiManager: e.target.value || undefined })")
    expect(source).toContain("aria-label={L('ui.wikiHandoff.handoffTitle')}")
  })
})
