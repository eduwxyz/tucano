// The panels' format (src/shared/panels.ts): what is read and what is refused, in which language, and which one is due.
import { describe, expect, it } from 'vitest'
import { TEMPLATES } from '../src/panels-page/templates'
import { duePanel, langsOf, PANEL_EVERY_MS, panelIn, readPanel, type PanelDoc, type PanelFacts, type PanelsSeen } from '../src/shared/panels'

const DAY = 86_400_000
const doc = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'celular', scene: 'praia', face: 'cloud', place: 'corner', who: {},
  steps: [
    { id: 'tem', title: { pt: 'Já tem no celular?' }, ask: { kind: 'choice', options: [{ id: 'sim', label: { pt: 'Já' }, go: 'fim' }, { id: 'nao', label: { pt: 'Não' } }] } },
    { id: 'baixe', title: { pt: 'Baixe' }, ask: { kind: 'qr', url: 'https://tucano.sh/' }, buttons: [{ label: { pt: 'Ver' }, do: 'open', to: 'https://tucano.sh/' }] },
    { id: 'fim', title: { pt: 'Valeu' } }
  ],
  ...over
})
const read = (over: Record<string, unknown> = {}): PanelDoc => readPanel(doc(over)).panel!
const step = (s: Record<string, unknown>): Record<string, unknown> => ({ steps: [{ id: 'a', title: { pt: 'Oi' }, ...s }] })
const facts = (over: Partial<PanelFacts> = {}): PanelFacts => ({ lang: 'pt', os: 'mac', surface: 'desktop', version: '0.9.3', firstVersion: '0.8.0', days: 10, sent: 30, phone: false, routines: false, failing: false, happy: false, ...over })

describe('reading one', () => {
  it('a whole one comes out as it went in', () => expect(readPanel(doc())).toEqual({ panel: doc(), errors: [] }))

  const refused: [string, Record<string, unknown>][] = [
    ['a kind of question this version does not know', step({ ask: { kind: 'hologram' } })],
    ['who it is for by something this version does not know', { who: { moon: 'full' } }],
    ['an address that is not https', step({ buttons: [{ label: { pt: 'Ver' }, do: 'open', to: 'http://tucano.sh' }] })],
    ['a script for an address', step({ buttons: [{ label: { pt: 'Ver' }, do: 'open', to: 'javascript:alert(1)' }] })],
    ['a file for a QR code', step({ ask: { kind: 'qr', url: 'file:///etc/passwd' } })],
    ['a screen the app does not have', step({ buttons: [{ label: { pt: 'Ver' }, do: 'screen', to: 'secrets' }] })],
    ['a picture that is an address', step({ ask: { kind: 'picture', data: 'https://x.y/a.png' } })],
    ['a picture that is an SVG', step({ ask: { kind: 'picture', data: 'data:image/svg+xml;base64,PHN2Zz4=' } })],
    ['a way to a step that is not there', step({ buttons: [{ label: { pt: 'Ir' }, do: 'next', to: 'nada' }] })],
    ['two steps with one name', { steps: [{ id: 'a', title: { pt: 'Um' } }, { id: 'a', title: { pt: 'Dois' } }] }],
    ['no steps', { steps: [] }],
    ['a step with no title', { steps: [{ id: 'a', title: {} }] }],
    ['three buttons', step({ buttons: ['a', 'b', 'c'].map((t) => ({ label: { pt: t }, do: 'close' })) })],
    ['a name with a path in it', { id: '../x' }],
    ['no language with every text', { steps: [{ id: 'a', title: { pt: 'Oi' } }, { id: 'b', title: { en: 'Hi' } }] }]
  ]
  for (const [what, over] of refused) it(`refuses ${what}`, () => expect(readPanel(doc(over)).panel).toBeUndefined())
  it('refuses what is not a panel at all', () => {
    for (const v of [null, 1, 'x', [], {}]) expect(readPanel(v).panel).toBeUndefined()
  })

  it('the ready ones could go on the air as they are, in both languages', () => {
    for (const t of TEMPLATES.slice(0, -1)) {
      expect(readPanel(t.panel)).toEqual({ panel: t.panel, errors: [] })
      expect(langsOf(t.panel)).toEqual(['pt', 'en'])
    }
  })
})

describe('in a language', () => {
  it('only the ones it is whole in', () => {
    expect(langsOf(read())).toEqual(['pt'])
    expect(duePanel([read()], facts({ lang: 'en' }), {}, 0)).toBeUndefined()
    expect(panelIn(read(), 'pt').steps[0]).toEqual({ id: 'tem', title: 'Já tem no celular?', ask: { kind: 'choice', options: [{ id: 'sim', label: 'Já', go: 'fim' }, { id: 'nao', label: 'Não' }] } })
  })
})

describe('who it is for', () => {
  const cases: [PanelDoc['who'], Partial<PanelFacts>, boolean][] = [
    [{ os: ['windows'] }, {}, false],
    [{ surface: ['desktop'] }, { surface: 'pro' }, false],
    [{ min: '0.9.4' }, {}, false],
    [{ min: '0.9.3', max: '0.9.3' }, {}, true],
    [{ max: '0.9.2' }, { version: '0.10.0' }, false],
    [{ firstBefore: '0.8.0' }, {}, false],
    [{ days: 11 }, {}, false],
    [{ sent: 30 }, {}, true],
    [{ phone: false }, { phone: true }, false],
    [{ routines: true }, { routines: true }, true],
    [{ failing: true }, {}, false],
    [{ failing: true }, { failing: true }, true],
    [{ happy: true }, {}, false],
    [{ answered: { panel: 'outro', choice: 'sim' } }, {}, false]
  ]
  for (const [who, f, due] of cases) it(`${JSON.stringify(who)} ${JSON.stringify(f)}: ${due}`, () => expect(!!duePanel([read({ who })], facts(f), {}, 0)).toBe(due))
  it('whoever said something in another one', () => {
    const seen: PanelsSeen = { outro: { shows: 1, at: 0, done: true, said: ['sim'] } }
    expect(duePanel([read({ who: { answered: { panel: 'outro', choice: 'sim' } } })], facts(), seen, 2 * DAY)?.id).toBe('celular')
  })
})

describe('when', () => {
  it('one a day, whichever', () => {
    const seen: PanelsSeen = { outro: { shows: 1, at: 0, done: true } }
    expect(duePanel([read()], facts(), seen, PANEL_EVERY_MS - 1)).toBeUndefined()
    expect(duePanel([read()], facts(), seen, PANEL_EVERY_MS)?.id).toBe('celular')
  })
  it('once, unless it says it comes back; then twice more, and never after an answer', () => {
    const at = (shows: number, done?: true): PanelsSeen => ({ celular: { shows, at: 0, ...(done ? { done } : {}) } })
    expect(duePanel([read()], facts(), at(1), 90 * DAY)).toBeUndefined()
    const back = read({ again: 14 })
    expect(duePanel([back], facts(), at(1), 13 * DAY)).toBeUndefined()
    expect(duePanel([back], facts(), at(2), 14 * DAY)?.id).toBe('celular')
    expect(duePanel([back], facts(), at(3), 14 * DAY)).toBeUndefined()
    expect(duePanel([back], facts(), at(1, true), 14 * DAY)).toBeUndefined()
  })
  it('the one that goes first goes first, whatever the order', () => expect(duePanel([read(), read({ id: 'urgente', first: true })], facts(), {}, 0)?.id).toBe('urgente'))
})
