// A tall picture grew the box around a workspace's picture and stuck out of the rounded square: a grid's
// `auto` cell takes the picture's own shape, and the picture's 100% height follows the cell.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = ['styles.css', 'completo.css'].map((file) => readFileSync(join(__dirname, '../src/renderer/src', file), 'utf8')).join('\n')

describe('a workspace picture that is not square', () => {
  it.each(['.workspace__logo', '.ws-menu__logo', '.workspace-manager__pic', '.ws-page__pic'])('stays inside %s', (name) => {
    const rule = new RegExp(`\\n\\${name} \\{([^}]*)\\}`).exec(css)?.[1]
    expect(rule).toMatch(/grid-template:\s*100% \/ 100%/)
  })
})
