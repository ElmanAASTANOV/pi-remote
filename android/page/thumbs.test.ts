import { expect, it } from 'vitest'
import { insideOf } from './thumbs'

/** A photo as a camera writes it: the turn in the first list, the small picture in the second. */
function photo({ turn = 1, little = true, cut = 0 } = {}) {
  const small = [0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]
  const two = (n: number) => (little ? [n & 255, n >> 8] : [n >> 8, n & 255])
  const four = (n: number) => (little ? [...two(n & 65535), ...two(n >>> 16)] : [...two(n >>> 16), ...two(n & 65535)])
  const tag = (id: number, type: number, value: number) => [...two(id), ...two(type), ...four(1), ...(type === 3 ? [...two(value), 0, 0] : four(value))]
  const first = [...two(1), ...tag(0x0112, 3, turn), ...four(8 + 18)]
  const second = [...two(2), ...tag(0x0201, 4, 8 + 18 + 30), ...tag(0x0202, 4, small.length), ...four(0)]
  const tiff = [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...two(42), ...four(8), ...first, ...second, ...small]
  const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
  const all = [0xff, 0xd8, 0xff, 0xe0, 0, 4, 9, 9, 0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 255, ...exif, 0xff, 0xda, 0, 2]
  return new Uint8Array(all.slice(0, all.length - cut))
}

it('finds the small picture of a photo in both byte orders, and how it lies', () => {
  for (const little of [true, false]) expect(insideOf(photo({ turn: 6, little }))).toEqual({ bytes: new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]), turn: 90 })
  expect(insideOf(photo())!.turn).toBe(0)
})

it('gives up on anything else', () => {
  expect(insideOf(photo({ cut: 6 }))).toBeNull()
  expect(insideOf(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2, 5]))).toBeNull()
  expect(insideOf(new TextEncoder().encode('no picture at all'))).toBeNull()
  expect(insideOf(new Uint8Array())).toBeNull()
})
