import { expect, test } from 'vitest'
import { layOut, settle } from './places'

const room = { col: 9.5, row: 6.5, rows: 3 }

test('lines items up from the top right, column by column', () => {
  expect([...layOut(['a', 'b', 'c', 'd'], {}, room).values()]).toEqual([{ col: 0, row: 0 }, { col: 0, row: 1 }, { col: 0, row: 2 }, { col: 1, row: 0 }])
})

test('keeps saved places and never puts a new item on one', () => {
  const places = layOut(['a', 'b', 'c'], { b: { col: 0.3, row: 0.4 } }, room)
  expect(places.get('b')).toEqual({ col: 0.3, row: 0.4 })
  expect(places.get('a')).toEqual({ col: 0, row: 2 })
  expect(places.get('c')).toEqual({ col: 1, row: 2 })
})

test('shows an item whose place is out of sight in a free one', () => {
  expect(layOut(['a', 'b'], { a: { col: 20, row: 1 }, b: { col: 0, row: 0 } }, room).get('a')).toEqual({ col: 0, row: 1 })
})

test('takes a file named like a part of every object for a new one', () => {
  expect(layOut(['constructor'], {}, room).get('constructor')).toEqual({ col: 0, row: 0 })
})

test('a moved item stays where it was put', () => {
  expect(settle({ col: 4.2, row: 1.7 }, [{ col: 0, row: 0 }], room)).toEqual({ col: 4.2, row: 1.7 })
})

test('a moved item stays on the desktop and goes next to one it would cover', () => {
  expect(settle({ col: -3, row: 99 }, [], room)).toEqual({ col: 0, row: 6.5 })
  expect(settle({ col: 2.1, row: 1.2 }, [{ col: 2, row: 1 }], room)).toEqual({ col: 2, row: 2 })
})
