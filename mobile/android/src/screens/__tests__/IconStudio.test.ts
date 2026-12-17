import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import layers from '../iconLayers.json'

test('each Tuca style and beak uses the same artwork on both phones', () => {
  for (let i = 0; i < 9; i++) {
    for (const group of ['Base', 'Beak', 'Extra']) {
      const id = 'Art' + group + i
      const paths = layers[id as keyof typeof layers]
      if (id === 'ArtExtra0') {
        expect(paths).toEqual([])
        continue
      }
      expect(paths.length).toBeGreaterThan(0)
      const svg = readFileSync('../ios/Tucano/Assets.xcassets/' + id + '.imageset/layer.svg', 'utf8')
      expect(svg.match(/<path /g)).toHaveLength(paths.length)
      for (const { d, fill } of paths) {
        expect(svg).toContain('d="' + d + '"')
        expect(svg).toContain('fill="' + fill + '"')
      }
    }
  }
})

test('the launcher and Xcode agree on all 729 studio identifiers', () => {
  const { names } = require('../../../plugins/studioIcons') as { names: string[] }
  const spec = readFileSync('../ios/project.yml', 'utf8')
  const alternates = spec.match(/\bTuca[0-8]{3}\b/g) ?? []
  expect(new Set(names).size).toBe(729)
  expect(alternates).toEqual(names)
})
