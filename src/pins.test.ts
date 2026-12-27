import { expect, test } from 'vitest'
import { reorder, usualPins } from './pins'

test('starts with the desktop and the home folder', () => {
  expect(usualPins('/home/pi')).toEqual(['/home/pi/Desktop', '/home/pi', '/etc', '/var/log'])
  expect(usualPins('/')[0]).toBe('/Desktop')
  expect(usualPins(null)).toEqual(['/etc', '/var/log'])
})
test('moves a favourite up, down and past the ends', () => {
  expect(reorder(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
  expect(reorder(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
  expect(reorder(['a', 'b', 'c'], 1, 9)).toEqual(['a', 'c', 'b'])
  expect(reorder(['a', 'b', 'c'], 1, -4)).toEqual(['b', 'a', 'c'])
})
