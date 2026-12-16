import { expect, test } from 'vitest'
import { placement } from '../src/main/window-placement'

const primary = { x: 0, y: 25, width: 1440, height: 875 }
const second = { ...primary, x: -1440 }
const window = { x: -1140, y: 80, width: 1024, height: 700 }

test('preserves a second monitor, including negative coordinates', () => {
  expect(placement(window, [primary, second])).toEqual(window)
})
test('keeps the title bar reachable after disconnecting or resizing a display', () => {
  expect(placement(window, [primary])).toEqual({ ...window, x: 0 })
  expect(placement({ ...window, y: -100, width: 3000, height: 2000 }, [primary])).toEqual(primary)
  expect(placement({ ...window, y: NaN }, [primary])).toBeUndefined()
})
