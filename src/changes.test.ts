import { expect, test } from 'vitest'
import type { Entry } from './backend'
import { clashes, holdsUp, layOver, type Change, type Edit } from './changes'

const entry = (name: string, mode = '644') => ({ name, mode }) as Entry
const change = (edit: Edit, done: number | null = null, paths: string[] = []): Change => ({ id: 1, folder: '/a', edit, paths, done, settled: Promise.resolve() })
const names = (r: { entries: Entry[] }) => r.entries.map((e) => e.name)
const old = [entry('one'), entry('two')]

test('shows changes that are on their way', () => {
  const made = layOver(old, 5, [change({ kind: 'create', entry: entry('new') }), change({ kind: 'remove', names: ['one'] }), change({ kind: 'rename', from: 'two', to: 'three' }), change({ kind: 'mode', name: 'new', mode: '600' })])
  expect(names(made)).toEqual(['three', 'new'])
  expect(made.entries[1]!.mode).toBe('600')
  expect([...made.waiting].sort()).toEqual(['new', 'three'])
  expect(names({ entries: old })).toEqual(['one', 'two'])
})

test('a change that is done stays until a later listing has it, and is no longer marked', () => {
  const done = change({ kind: 'create', entry: entry('new') }, 7)
  expect(names(layOver(old, 5, [done]))).toEqual(['one', 'two', 'new'])
  expect(layOver(old, 5, [done]).waiting.size).toBe(0)
  expect(names(layOver(old, 8, [done]))).toEqual(['one', 'two'])
})

test('a listing that already has the change shows nothing twice', () => {
  expect(names(layOver([...old, entry('new')], 5, [change({ kind: 'create', entry: entry('new') })]))).toEqual(['one', 'two', 'new'])
  expect(names(layOver([entry('one'), entry('three')], 5, [change({ kind: 'rename', from: 'two', to: 'three' })]))).toEqual(['one', 'three'])
})

test('knows what has to wait for what', () => {
  const making = change({ kind: 'create', entry: entry('new') }, null, ['/a/new'])
  expect([holdsUp(making, '/a/new'), holdsUp(making, '/a/new/x'), holdsUp(making, '/a'), holdsUp(making, '/a/newer')]).toEqual([true, true, false, false])
  expect([clashes(making, ['/a']), clashes(making, ['/a/new/x']), clashes(making, ['/a/other'])]).toEqual([true, true, false])
  expect(holdsUp({ ...making, done: 3 }, '/a/new')).toBe(false)
})
