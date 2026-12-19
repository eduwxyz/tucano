// A long model label made the picker as wide as its text, so inside a grid it pushed past the card
// and covered the Save button next to it. The picker must be allowed to shrink below its content.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(__dirname, '../src/renderer/src/styles.css'), 'utf8')

describe('the model picker', () => {
  it('may shrink below its content so a long label is cut with an ellipsis', () => {
    expect(/\n\.model-picker \{([^}]*)\}/.exec(css)?.[1]).toMatch(/min-width:\s*0/)
    expect(/\.select__trigger__value \{([^}]*)\}/.exec(css)?.[1]).toMatch(/text-overflow:\s*ellipsis/)
  })

  it('shortens only the individual agent row and leaves the bulk controls alone', () => {
    expect(/\.agent-models__row \.model-picker \.select\.model-picker__engine \{([^}]*)\}/.exec(css)?.[1]).toMatch(/width:\s*77px/)
    expect(/\.agent-models__row \.model-picker \.select\.model-picker__effort \{([^}]*)\}/.exec(css)?.[1]).toMatch(/width:\s*74px/)
    expect(css).toContain('.lrow--wide .model-picker .select.model-picker__engine')
    expect(css).toContain('.select__tooltip[data-visible="true"]')
  })

  it('puts the exact model name input on the same line as its sibling pickers', () => {
    expect(/\.model-name \{([^}]*)\}/.exec(css)?.[1]).toMatch(/margin-top:\s*0/)
    expect(/\.model-name \{([^}]*)\}/.exec(css)?.[1]).toMatch(/font-family:\s*var\(--mono\)/)
  })
})
