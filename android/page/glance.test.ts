import { expect, test } from 'vitest'

for (const name of ['localStorage', 'sessionStorage']) Object.assign(globalThis, { [name]: { getItem: () => null, setItem: () => {} } })
const { readGlance } = await import('./glance')

test('says how busy the processor is, not how many programs wait for it', () => {
  const first = readGlance('cpu  1000 0 500 8000 500 0 0 0 0 0|437468|209600|41868|5500000 24000000', null)!
  expect(first.cpu).toBeNull() // nothing to compare with yet
  expect(first).toMatchObject({ memory: { total: 437468 * 1024, available: 209600 * 1024 }, heat: 41.868, disk: { used: 5500000 * 1024, free: 24000000 * 1024 } })
  // 100 steps later: 60 worked, 30 idle, 10 waited for the card.
  expect(readGlance('cpu  1050 0 510 8030 510 0 0 0 0 0|437468|209600|41868|5500000 24000000', first)!.cpu).toBeCloseTo(0.6)
  // Never beyond all of it, however much there is to do.
  expect(readGlance('cpu  1900 0 900 8000 500 0 100 0 900 0|437468|1||', first)!.cpu).toBe(1)
})

test('takes devices that tell less', () => {
  expect(readGlance('cpu 1 2 3 4|||| ', null)).toMatchObject({ memory: null, heat: null, disk: null })
  expect(readGlance('sh: read: no such file', null)).toBeNull()
})
