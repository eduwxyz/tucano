// The lists the usage data is held to (src/shared/usage-actions.ts), kept in step with the app: what is marked
// on a button is in them, what is in them is somewhere in the app, and docs/telemetry.md names each event.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NEEDS } from '../src/core/policy-people'
import { settingsPatchError } from '../src/core/settings-patch'
import { COUNTED, DOORS, FEATURES, LOST_SIGNS, SCREENS, USAGE_ACTIONS, USAGE_SETTINGS, WINDOWS } from '../src/shared/usage-actions'
import { cleanUsageEvent, CLIENT_EVENTS } from '../src/shared/usage-telemetry'

const ui = join(__dirname, '../src/renderer/src')
const files = (readdirSync(ui, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(join(ui, f), 'utf8'))
const source = files.join('\n')

describe('the lists', () => {
  it('say of every call to the core whether it counts', () => {
    expect(Object.keys(COUNTED).sort()).toEqual(Object.keys(NEEDS).sort())
    expect(USAGE_ACTIONS).toContain('saveRoutine')
    // Counted under an event of their own, or nothing a person did.
    for (const m of ['sendMessage', 'decideApproval', 'answerQuestion', 'updateSettings', 'markRead', 'typing', 'snapshot', 'browserInput', 'trackUsage']) expect(USAGE_ACTIONS).not.toContain(m)
  })

  it('name only settings there are', () => {
    for (const s of USAGE_SETTINGS) expect(settingsPatchError({ [s]: undefined }), s).toBeUndefined()
  })

  it('hold every button marked in the app, and nothing no button has', () => {
    const marked = [...source.matchAll(/data-use="([^"]+)"/g)].map((m) => m[1]!)
    for (const m of marked) expect(FEATURES, m).toContain(m)
    for (const f of FEATURES) expect(marked.includes(f) || source.includes(`'${f}'`), `${f} is never used`).toBe(true)
  })

  it('hold every window, and nothing no window is', () => {
    for (const w of WINDOWS) expect(source.includes(`usage="${w}"`) || source.includes(`window: '${w}'`) || source.includes(`openedWindow('${w}')`), `${w} is no window`).toBe(true)
  })

  it('are in the document people are pointed to', () => {
    const doc = readFileSync(join(__dirname, '../docs/telemetry.md'), 'utf8')
    for (const e of ['action_done', 'setting_changed', ...CLIENT_EVENTS]) expect(doc).toContain(`\`${e}\``)
    for (const x of [...DOORS, ...LOST_SIGNS]) expect(doc, x).toContain(x)
  })
})

describe('what leaves', () => {
  it('is an id from a list and a number, and anything else is dropped', () => {
    const e = cleanUsageEvent('screen_viewed', { screen: 'wiki_map', from: 'Segredo', door: 'sidebar', seconds: 12.4, used: true, mode: 'completo', id: 'c1', name: 'Ana' })
    expect(e).toEqual({ name: 'screen_viewed', properties: { screen: 'wiki_map', door: 'sidebar', seconds: 12, used: true, mode: 'completo' } })
    expect(cleanUsageEvent('action_done', { action: 'apagar tudo' })).toEqual({ name: 'action_done', properties: {} })
    expect(cleanUsageEvent('setting_changed', { setting: 'context', value: 'texto' })).toEqual({ name: 'setting_changed', properties: { setting: 'context' } })
    expect(cleanUsageEvent('lost_signal', { sign: 'search_nothing', screen: 'board', q: 'nota fiscal' })).toEqual({ name: 'lost_signal', properties: { sign: 'search_nothing', screen: 'board' } })
  })

  it('from a window is only what a window alone sees', () => {
    expect(CLIENT_EVENTS).not.toContain('action_done')
    expect(CLIENT_EVENTS).not.toContain('setting_changed')
    expect(SCREENS.length).toBe(new Set(SCREENS).size)
  })
})
