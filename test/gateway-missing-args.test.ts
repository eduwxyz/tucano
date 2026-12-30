// A call without what its tool requires says which, what was sent, and the tool's parameters, so the
// model can call again with the right names. A harness that keeps tools behind a search (Grok's
// use_tool) lets the model call one by a name it read without its schema, and it guesses.
import { describe, expect, it } from 'vitest'
import { missingArgs, type ToolDef } from '../src/core/gateway'
import { resultText } from '../src/core/runs'
import { setLang } from '../src/shared/lang'
import { keptAt, longAt } from './helpers/cuts'

setLang('pt')
const tool: ToolDef = { name: 'docs_search', description: 'Busca.', inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'O que buscar.' }, folder: { type: 'string' } }, required: ['query'] } }

describe('a call missing what its tool requires', () => {
  it('says what is missing, what was sent, and the parameters', () => {
    const r = missingArgs(tool, { busca: 'proposta' })!
    expect(r.isError).toBe(true)
    const text = (r.content[0] as { text: string }).text
    expect(text).toContain('Faltou "query" em docs_search. Nada foi feito.')
    expect(text).toContain('Você mandou: busca.')
    expect(text).toContain('- query (string, obrigatório): O que buscar.')
    expect(text).toContain('- folder (string)')
  })

  it('cuts a long description with no half of an emoji', () => {
    const shown = longAt(160).map((description) => {
      const r = missingArgs({ ...tool, inputSchema: { type: 'object', properties: { query: { type: 'string', description } }, required: ['query'] } }, {})!
      return resultText(r).split('- query (string, obrigatório): ')[1]?.split('\n')[0]
    })
    expect(shown).toStrictEqual(keptAt(160))
  })

  it('lets a complete call through, and a tool with nothing required', () => {
    expect(missingArgs(tool, { query: 'x' })).toBeUndefined()
    expect(missingArgs({ ...tool, inputSchema: { type: 'object' } }, {})).toBeUndefined()
  })

  it('misses one named as something every object has', () => {
    const named: ToolDef = { ...tool, inputSchema: { type: 'object', required: ['constructor'] } }
    expect(missingArgs(named, {})).toMatchObject({ isError: true })
    expect(missingArgs(named, { constructor: 'x' })).toBeUndefined()
  })

  it('says so when nothing was sent', () => {
    expect((missingArgs(tool, {})!.content[0] as { text: string }).text).toContain('Você não mandou nenhum parâmetro.')
  })
})
