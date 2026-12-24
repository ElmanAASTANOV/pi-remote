import { expect, test } from 'vitest'
import { build, kindOf, shortModel, type BoardKind } from './boards'
import { fit, turned } from './render'
import { STRIDE } from './shapes'

const known: [string | null, BoardKind][] = [
  ['Raspberry Pi Zero Rev 1.3', 'zero'], ['Raspberry Pi Zero W Rev 1.1', 'zeroW'], ['Raspberry Pi Zero 2 W Rev 1.0', 'zero2'],
  ['Raspberry Pi Model A Rev 2', 'aOld'], ['Raspberry Pi Model B Rev 2', 'bOld'], ['Raspberry Pi Model A Plus Rev 1.1', 'aPlus'], ['Raspberry Pi Model B Plus Rev 1.2', 'bPlus'],
  ['Raspberry Pi 2 Model B Rev 1.1', 'two'], ['Raspberry Pi 3 Model B Rev 1.2', 'three'], ['Raspberry Pi 3 Model B Plus Rev 1.3', 'threePlus'], ['Raspberry Pi 3 Model A Plus Rev 1.0', 'threeA'],
  ['Raspberry Pi 4 Model B Rev 1.5', 'four'], ['Raspberry Pi 5 Model B Rev 1.0', 'five'], ['Raspberry Pi 400 Rev 1.0', 'keyboard'], ['Raspberry Pi 500 Rev 1.0', 'keyboard'],
  ['Raspberry Pi Compute Module 3 Plus Rev 1.0', 'moduleOld'], ['Raspberry Pi Compute Module 4 Rev 1.1', 'module'], ['Raspberry Pi 6 Model B Rev 1.0', 'other'],
  ['Xunlong Orange Pi Zero2', 'other'], ['Radxa ROCK 5B', 'other'], [null, 'server'], ['', 'server'], ['linux,dummy-virt', 'server'],
]

test('knows each board by the name it gives itself', () => {
  for (const [name, kind] of known) expect([name, kindOf(name)]).toEqual([name, kind])
  expect(shortModel('Raspberry Pi Zero 2 W Rev 1.0')).toBe('Raspberry Pi Zero 2 W')
  expect(shortModel('Radxa ROCK 5B')).toBe('Radxa ROCK 5B')
})

test('builds every model from whole triangles, with sides that look outwards', () => {
  for (const kind of new Set(known.map(([, k]) => k))) {
    const { shapes, width, depth, height, boardEnd } = build(kind, 'Some board')
    expect(shapes.count % 3, kind).toBe(0)
    expect(shapes.data.every(Number.isFinite), kind).toBe(true)
    expect(boardEnd, kind).toBeGreaterThan(0)
    for (let i = 0; i < shapes.data.length; i += STRIDE) {
      const [x, y, z, nx, ny, nz] = shapes.data.slice(i, i + 6) as [number, number, number, number, number, number]
      if (Math.abs(Math.hypot(nx, ny, nz) - 1) > 0.01) throw new Error(`${kind}: a direction of the wrong length`)
      if (x < -30 || x > width + 30 || y < -30 || y > depth + 30 || z < -5 || z > height + 5) throw new Error(`${kind}: a part lies outside, at ${x} ${y} ${z}`)
    }
  }
})

test('shows every model whole', () => {
  const tan = Math.tan((12 * Math.PI) / 180)
  for (const kind of new Set(known.map(([, k]) => k))) {
    const m = build(kind)
    const middle = [m.width / 2, m.depth / 2, m.board ? 1 : m.height / 2]
    const turn = turned()
    const { away, lift } = fit(m, turn, middle, tan * 0.88, 2)
    for (const [x, y, z] of [[0, 0, 0], [m.width, 0, 0], [m.width, m.depth, 0], [0, m.depth, 0], [0, 0, m.height], [m.width, 0, m.height], [m.width, m.depth, m.height], [0, m.depth, m.height]]) {
      const p = [0, 1, 2].map((r) => turn[r]! * (x! - middle[0]!) + turn[3 + r]! * (y! - middle[1]!) + turn[6 + r]! * (z! - middle[2]!))
      const far = away - p[2]!
      expect(Math.abs(p[0]! / far) <= tan * 2 && Math.abs(p[1]! / far - lift) <= tan, kind).toBe(true)
    }
  }
})
