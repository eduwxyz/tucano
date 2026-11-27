import { afterEach, describe, expect, it } from 'vitest'
import { helperSection } from '../src/core/tuca'
import { setLang } from '../src/shared/lang'

describe('the Tuca for someone on Leve', () => {
  afterEach(() => setLang('pt'))

  it('links only to the screens Leve has, and says how Google and Microsoft connect', () => {
    setLang('pt')
    const leve = helperSection(true)
    expect(leve).toContain('modo Leve')
    expect(leve).toContain('[Abrir Serviços ligados](#abrir/connectors)')
    expect(leve).toContain('Composio')
    expect(leve).not.toContain('#abrir/settings/models')
    expect(leve).not.toContain('#abrir/skills')
    expect(leve).toContain('"colega" (não agente)')
    expect(leve).toContain('sem `código`')
  })

  it('leaves Completo as it was', () => {
    setLang('pt')
    const full = helperSection()
    expect(full).not.toContain('modo Leve')
    expect(full).toContain('#abrir/settings/models')
  })

  it('speaks English in an English workspace', () => {
    setLang('en')
    const leve = helperSection(true)
    expect(leve).toContain('Leve mode')
    expect(leve).toContain('[Open Connected services](#abrir/connectors)')
  })
})
