import { expect, test } from 'vitest'
import { addReading, loadsOf, type FlueTarget, type Reading } from './flue'

const t = (address: string, requests: number, down = false): FlueTarget => ({ address, requests, down, millis: 0, active: 0, errors: 0 })

test('tells how much each copy has to do', () => {
  const first = addReading([], [t('a', 100), t('b', 50)], 0)
  expect(loadsOf(first, ['a'])).toEqual([{ down: false, pace: 0 }])
  expect(loadsOf(addReading(first, [t('a', 130), t('b', 60, true)], 2000), ['a', 'b', 'c'])).toEqual([{ down: false, pace: 15 }, { down: true, pace: 5 }, { down: false, pace: 0 }])
})

test('starts again when Flue did, and keeps only the last readings', () => {
  expect(addReading([{ at: 0, targets: [t('a', 100)] }], [t('a', 3)], 2000)).toHaveLength(1)
  let list: Reading[] = []
  for (let i = 0; i < 50; i++) list = addReading(list, [t('a', i)], i * 2000)
  expect(list).toHaveLength(6)
})
