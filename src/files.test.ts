import { expect, test } from 'vitest'
import type { Entry } from './backend'
import { crumbs, flipRight, freeName, isWithin, fromBox, joinPath, lineEndsOf, modeText, parentOf, sortEntries, toBox, NOTHING, pick } from './files'

test('paths', () => {
  expect([joinPath('/', 'etc'), joinPath('/etc', 'cron.d')]).toEqual(['/etc', '/etc/cron.d'])
  expect([parentOf('/etc/cron.d'), parentOf('/etc'), parentOf('/')]).toEqual(['/etc', '/', '/'])
  expect(crumbs('/home/pi').map((c) => c.path)).toEqual(['/', '/home', '/home/pi'])
  expect(crumbs('/')).toHaveLength(1)
})

test.each([['644', 'rw-r--r--'], ['755', 'rwxr-xr-x'], ['000', '---------'], ['4755', 'rwsr-xr-x'], ['1777', 'rwxrwxrwt'], ['2640', 'rw-r-S---']])(
  'permission %s reads %s', (mode, text) => expect(modeText(mode)).toBe(text),
)

test('one right changes and the rest stays', () => {
  expect(flipRight('644', 'owner', 'run')).toBe('744')
  expect(flipRight('644', 'others', 'read')).toBe('640')
  expect(flipRight('4755', 'group', 'write')).toBe('4775')
  expect(flipRight('400', 'owner', 'read')).toBe('000')
})

test('folders and links to folders come first', () => {
  const entry = (name: string, kind: Entry['kind'], size = 0, targetKind: Entry['targetKind'] = null) => ({ name, kind, size, targetKind }) as Entry
  const all = [entry('b10', 'file', 1), entry('b9', 'file', 2), entry('z', 'link', 0, 'folder'), entry('A', 'folder'), entry('broken', 'link')]
  expect(sortEntries(all, 'name', false).map((e) => e.name)).toEqual(['A', 'z', 'b9', 'b10', 'broken'])
  expect(sortEntries(all, 'size', true).map((e) => e.name)).toEqual(['z', 'A', 'b9', 'b10', 'broken'])
})

test.each(['', 'a\nb\n', 'a\r\nb\r\n', 'no end'])('text %j survives the text box', (text) => {
  expect(fromBox(toBox(text), lineEndsOf(text))).toBe(text)
})

test('mixed line ends are noticed', () => {
  expect(['a\r\nb\n', 'a\rb', 'a\r\r\n'].map(lineEndsOf)).toEqual(['mixed', 'mixed', 'mixed'])
})

test('marks one, several and a range', () => {
  const order = ['a', 'b', 'c', 'd']
  const names = (p: { names: ReadonlySet<string> }) => [...p.names].join('')
  const b = pick(order, NOTHING, 'b', 'one')
  expect(names(b)).toBe('b')
  const range = pick(order, b, 'd', 'range')
  expect(names(range)).toBe('bcd')
  expect(names(pick(order, range, 'a', 'range'))).toBe('ab') // still counted from b
  const without = pick(order, range, 'c', 'toggle')
  expect(names(without)).toBe('bd')
  expect(names(pick(order, without, 'a', 'toggle'))).toBe('bda')
  expect(names(pick(order, NOTHING, 'c', 'range'))).toBe('c')
  expect(names(pick(['x', 'y'], b, 'y', 'range'))).toBe('y') // the start is no longer there
})

test('a name that is free', () => {
  expect(freeName('notes.txt', new Set(['notes.txt', 'notes 2.txt']))).toBe('notes 3.txt')
  expect([freeName('.bashrc', new Set()), freeName('photos', new Set())]).toEqual(['.bashrc 2', 'photos 2'])
})

test('knows what lies inside a folder', () => {
  expect([isWithin('/a/b', '/a'), isWithin('/a', '/a'), isWithin('/ab', '/a'), isWithin('/a', '/')]).toEqual([true, true, false, true])
})
