import { expect, test } from 'vitest'
import { arrange, type GroupKey } from './arrange'
import type { Entry } from './backend'
import { mountOf, sortEntries } from './files'
import { keyName } from './keys'
import { kindOf, kindOfName, pictureType } from './kinds'

const file = (name: string, more: Partial<Entry> = {}) => ({ name, kind: 'file', targetKind: null, mode: '644', size: 0, modified: 0, ...more }) as Entry
const shown = (entries: Entry[], group: GroupKey, now = 0, offset = 0) =>
  arrange(entries, { key: 'name', down: false }, group, true, now, offset).map((g) => `${g.name}: ${g.entries.map((e) => e.name).join(' ')}`)

test.each([
  ['a.JPG', '644', 'JPG picture', 'JPG'], ['backup.tar.gz', '644', 'GZ archive', 'GZ'], ['Makefile', '644', 'Code', null], ['.bashrc', '644', 'Settings', null],
  ['.hidden', '644', 'File', null], ['run-me', '755', 'Program', null], ['odd.x y', '644', 'File', null], ['end.', '644', 'File', null],
])('%s is known by its name', (name, mode, kind, tag) => expect(kindOfName(name, mode)).toMatchObject({ name: kind, tag }))

test('links say where they lead', () => {
  const link = (name: string, targetKind: Entry['targetKind']) => kindOf(file(name, { kind: 'link', targetKind, mode: '777' })).name
  expect([link('a', 'folder'), link('b', null), link('c', 'file'), link('d.png', 'file')]).toEqual(['Link to a folder', 'Link to nothing', 'Link to a file', 'Link to a PNG picture'])
  expect([pictureType('A.PNG'), pictureType('a.txt'), pictureType('png')]).toEqual(['image/png', null, null])
})

test('groups by kind put folders first and the unknown last', () => {
  expect(shown([file('odd'), file('b.png'), file('a.py'), file('c.jpg'), file('z', { kind: 'folder' })], 'kind')).toEqual(['Folders: z', 'Code: a.py', 'Pictures: b.png c.jpg', 'Other files: odd'])
})

test('groups by size', () => {
  expect(shown([file('a', { size: 1e9 }), file('b', { size: 1e9 - 1 }), file('c'), file('d', { kind: 'folder', size: 4096 })], 'size')).toEqual(['Folders: d', 'Over 1 GB: a', '100 MB to 1 GB: b', 'Under 100 KB: c'])
})

test("groups by day follow the device's own clock", () => {
  const at = (text: string) => Date.parse(text)
  const now = at('2026-03-10T23:30:00Z')
  const all = [file('now', { modified: now }), file('late', { modified: at('2026-03-10T21:30:00Z') }), file('week', { modified: at('2026-03-05T12:00:00Z') }), file('month', { modified: at('2026-02-20T12:00:00Z') }), file('january', { modified: at('2026-01-05T12:00:00Z') }), file('old', { modified: at('2024-05-05T12:00:00Z') }), file('older', { modified: at('2020-05-05T12:00:00Z') }), file('ahead', { modified: now + 9e8 })]
  expect(shown(all, 'modified', now)).toEqual(['Today: ahead late now', 'Last 7 days: week', 'Last 30 days: month', 'January: january', '2024: old', '2020: older'])
  // Two hours ahead it is already the 11th there, and 21:30 was still the 10th.
  expect(shown(all.slice(0, 2), 'modified', now, 120)).toEqual(['Today: now', 'Yesterday: late'])
})

test('sorts by kind, and folders may go among the files', () => {
  const all = [file('b.txt'), file('a.zip'), file('c.png'), file('m', { kind: 'folder' })]
  expect(sortEntries(all, 'name', false, false).map((e) => e.name)).toEqual(['a.zip', 'b.txt', 'c.png', 'm'])
  expect(sortEntries(all, 'kind', false).map((e) => e.name)).toEqual(['m', 'c.png', 'b.txt', 'a.zip'])
})

test('finds the disk a path lies on', () => {
  const disks = ['/', '/mnt/disk', '/mnt']
  expect(['/home/pi', '/mnt/disk/a', '/mnt/disk2', '/mnt/disk'].map((p) => mountOf(p, disks))).toEqual(['/', '/mnt/disk', '/mnt', '/mnt/disk'])
  expect(mountOf('/home', [])).toBe('/')
})

test('names of keys', () => {
  const press = (key: string, code: string, more = {}) => keyName({ key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...more })
  expect(press('N', 'KeyN', { metaKey: true, shiftKey: true })).toBe('cmd+shift+n')
  expect(press('√', 'KeyV', { metaKey: true, altKey: true })).toBe('cmd+alt+v')
  expect(press(':', 'Period', { metaKey: true, shiftKey: true })).toBe('cmd+shift+.')
  expect([press(' ', 'Space'), press('Enter', 'Enter')]).toEqual(['Space', 'Enter'])
})
