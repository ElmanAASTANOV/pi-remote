import { expect, test, vi } from 'vitest'
import { ALL } from './apps'
import { FIRST, freePlace, groupOf, itemAt, join, mend, moveTo, PLACES, rename, settle, split, takeOut, type Layout } from './places'

vi.hoisted(() => Object.assign(globalThis, { localStorage: { getItem: () => null, setItem: () => {} } }))

/** Every app lies at one place or in one group, and no two things share a place. */
function sound(l: Layout) {
  const places = Object.values(l.at)
  expect(new Set(places).size).toBe(places.length)
  expect(places.every((p) => p! >= 0 && p! < PLACES)).toBe(true)
  for (const app of ALL) expect(Number(l.at[app] !== undefined) + Object.values(l.groups).filter((g) => g.apps.includes(app)).length, app).toBe(1)
  for (const [g, { apps }] of Object.entries(l.groups)) { expect(apps.length).toBeGreaterThan(1); expect(l.at[g as 'g0']).toBeDefined() }
}

test('an app over an app makes a group, named by what is in it', () => {
  const l = join(FIRST, 'web', 'settings')!
  sound(l)
  const g = groupOf(l, 'web')!
  expect(l.groups[g]).toEqual({ name: 'My apps', apps: ['settings', 'web'] })
  expect(l.at[g]).toBe(FIRST.at.settings)
  expect(join(FIRST, 'services', 'monitor')!.groups.g1!.name).toBe('System')
  expect(FIRST.groups.g1).toBeUndefined() // the one before stays as it was
})

test('a group takes more, and ends once only one is left', () => {
  const three = join(FIRST, 'web', 'g0')!
  expect(three.groups.g0!.apps).toEqual(['backup', 'trash', 'web'])
  const two = takeOut(three, 'backup')
  sound(two)
  expect(two.groups.g0!.apps).toEqual(['trash', 'web'])
  const none = takeOut(two, 'web', 0)
  sound(none)
  expect(none.groups).toEqual({})
  expect(none.at).toMatchObject({ web: 0, trash: FIRST.at.g0 })
})

test('from one group into another', () => {
  const l = join(join(FIRST, 'web', 'settings')!, 'trash', 'g1')!
  sound(l)
  expect(l.groups).toEqual({ g1: { name: 'My apps', apps: ['settings', 'web', 'trash'] } })
  expect(l.at.backup).toBe(FIRST.at.g0)
  const last = join(FIRST, 'trash', 'backup')
  expect(last && Object.keys(last.groups)).toHaveLength(1)
})

test('two change places, and an empty place takes one', () => {
  const l = moveTo(FIRST, 'web', 12)
  sound(l)
  expect(l.at).toMatchObject({ web: 12, files: FIRST.at.web })
  expect(moveTo(FIRST, 'g0', 0).at.g0).toBe(0)
  expect(moveTo(FIRST, 'web', FIRST.at.web!)).toBe(FIRST)
})

test('all out of a group', () => {
  const l = split(join(FIRST, 'web', 'g0')!, 'g0')
  sound(l)
  expect(l.groups).toEqual({})
  expect(l.at.backup).toBe(FIRST.at.g0)
})

test('a name is short and never empty', () => {
  expect(rename(FIRST, 'g0', '   ')).toBe(FIRST)
  expect(rename(FIRST, 'g0', ' Things I rarely open ').groups.g0!.name).toBe('Things I rarely ')
})

test('makes sense of what was kept', () => {
  sound(mend(null))
  expect(mend(JSON.parse(JSON.stringify(FIRST)))).toEqual(FIRST)
  // two at one place, an app that is gone, one that is new, one in a group and at a place, a group of one
  const l = mend({ at: { files: 3, monitor: 3, chess: 1, web: 99, trash: 2, g0: 5, g1: 6, g7: 7 }, groups: { g0: { name: 'A', apps: ['trash', 'backup', 'chess'] }, g1: { name: 'B', apps: ['services', 'trash'] }, g7: 'no' } })
  sound(l)
  expect(l.at.files).toBe(3)
  // An app from the Store keeps its place until the device tells what it has.
  expect(l.groups).toEqual({ g0: { name: 'A', apps: ['trash', 'backup', 'chess'] } })
  expect(settle(l, {}, []).layout.groups).toEqual({ g0: { name: 'A', apps: ['trash', 'backup'] } })
  expect(l.at.services).toBe(6)
  for (const bad of [5, 'x', [], { at: 7 }, { at: { files: 'a' }, groups: 3 }]) sound(mend(bad))
})

test('there is room for all apps and no more than that', () => {
  let l = split(FIRST, 'g0')
  sound(l)
  expect(freePlace(l)).not.toBeNull()
  while (freePlace(l) !== null) l = { ...l, at: { ...l.at, [`g${90 + freePlace(l)!}`]: freePlace(l)! } }
  expect(moveTo(l, 'files', 0).at.files).toBe(0)
  expect(itemAt(l, 15)).toBe('terminal')
})

test('apps from the Store come, go and find their place again', () => {
  const one = settle(FIRST, { tasks: 4 }, ['tasks', 'notes'])
  sound(one.layout)
  expect([one.layout.at.tasks, one.layout.at.notes]).toEqual([4, 0])
  const moved = moveTo(one.layout, 'notes', 2)
  const other = settle(moved, one.away, [])
  expect(other.layout).toEqual(FIRST)
  expect(settle(other.layout, other.away, ['notes', 'tasks']).layout).toEqual(moved)
  // From a group it goes back into it, as long as there is one.
  const inside = join(moved, 'notes', 'g0')!
  const gone = settle(inside, {}, ['tasks'])
  expect(settle(gone.layout, gone.away, ['tasks', 'notes']).layout.groups.g0!.apps).toEqual(['backup', 'trash', 'notes'])
})

test('more apps than places share one', () => {
  const many = Array.from({ length: 9 }, (_, i) => `app-${i}`)
  const { layout } = settle(FIRST, {}, many)
  sound(layout)
  for (const app of many) expect(layout.at[app] !== undefined || groupOf(layout, app) !== null, app).toBe(true)
  expect(settle(layout, {}, many).layout).toEqual(layout)
})
