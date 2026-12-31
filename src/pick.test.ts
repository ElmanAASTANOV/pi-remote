import { expect, test } from 'vitest'
import { newEntry } from './folders'
import { fitsOf } from './pick'

const file = (name: string) => newEntry('file', name, 'pi', 0)
const all = [file('a.db'), file('B.SQLITE'), file('.hidden.db'), file('.db'), file('notes.txt'), newEntry('folder', 'x.db', 'pi', 0), newEntry('folder', '.config', 'pi', 0), { ...file('odd.db'), usable: false }]
const names = (hidden: boolean) => fitsOf(all, ['.db', '.sqlite'], hidden).map((e) => e.name)

test('shows folders and the files an app can take', () => {
  expect(names(false)).toEqual(['a.db', 'B.SQLITE', 'x.db'])
  expect(names(true)).toEqual(['a.db', 'B.SQLITE', '.hidden.db', 'x.db', '.config'])
})
