import { expect, test } from 'vitest'
import { treemap } from './treemap'

test('each tile is as large as its value, and they fill the place without overlap', () => {
  const sizes = [60, 24, 90, 6, 12, 3, 1, 0]
  const tiles = treemap(sizes, (s) => s, 640, 300)
  expect(tiles).toHaveLength(7) // nothing to see of an empty one
  const each = (640 * 300) / 196
  for (const t of tiles) {
    expect(t.width * t.height).toBeCloseTo(t.item * each, 4)
    expect(t.x >= -1e-6 && t.y >= -1e-6 && t.x + t.width <= 640 + 1e-6 && t.y + t.height <= 300 + 1e-6).toBe(true)
    expect(Math.max(t.width / t.height, t.height / t.width)).toBeLessThan(4)
    for (const o of tiles) {
      if (o === t) continue
      const apart = o.x >= t.x + t.width - 1e-6 || t.x >= o.x + o.width - 1e-6 || o.y >= t.y + t.height - 1e-6 || t.y >= o.y + o.height - 1e-6
      expect(apart).toBe(true)
    }
  }
  expect(treemap([], Number, 10, 10)).toEqual([])
})
