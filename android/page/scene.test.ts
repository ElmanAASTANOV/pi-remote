import { expect, test } from 'vitest'
import { levelsFrom } from './scene'

const at = (cpu: number, heat: number, free: number) => ({ cpu, heat, memory: { total: 100, available: free }, disk: null, power: null, raw: { all: 0, idle: 0 } })
test('a picture that rests is drawn anew only for a change that shows', () => {
  const first = levelsFrom(at(.2, 65, 60), null)!
  expect(first).toMatchObject({ cpu: .2, heat: .5, mem: .4 })
  expect(levelsFrom(at(.35, 66, 57), first)).toBeNull()
  expect(levelsFrom(at(.9, 66, 57), first)).toMatchObject({ cpu: .9 })
  expect(levelsFrom(at(.2, 71, 60), first)).not.toBeNull()
})
