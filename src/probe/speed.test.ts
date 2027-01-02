import { expect, test } from 'vitest'
import { readSpeed } from './speed'

test('how fast an app answers and what it uses', () => {
  expect(readSpeed('cpu 1.5\nmemory 2048\ntotal 8192\nanswer 0.040\nanswer 0.010\nanswer 0.100\nanswer 0.020\nanswer 0.030\nway 18.2\nerrors 3 1204\n')).toEqual({
    answer: { middle: 30, least: 10, most: 100 }, way: 18.2, cpu: 1.5, memory: 2048, total: 8192, errors: { bad: 3, all: 1204 },
  })
  expect(readSpeed('answer 0.5\nanswer -\n').answer).toBe('none')
  expect(readSpeed('')).toEqual({ answer: null, way: null, cpu: null, memory: null, total: null, errors: null })
})
