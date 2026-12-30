// The rule for cutting a text is written twice: for the app, and as the source
// of a function for code that runs outside it. Both have to cut the same.
import { runInNewContext } from 'node:vm'
import { expect, test } from 'vitest'
import { cut, CUT_SOURCE } from '../src/shared/cut'
import { keptAt, longAt } from './helpers/cuts'

const MOST = 10

test('cuts the same inside the app and in the code it sends out', () => {
  const texts = [...longAt(MOST), '', 'short', 'x'.repeat(MOST)]
  const sent = texts.map((text): unknown => runInNewContext(`(${CUT_SOURCE})(text, ${MOST})`, { text }))
  expect(sent).toStrictEqual(texts.map((text) => cut(text, MOST).text))
  expect(sent).toStrictEqual([...keptAt(MOST), '', 'short', 'x'.repeat(MOST)])
})
