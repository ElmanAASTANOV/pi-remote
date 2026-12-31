import { expect, it } from 'vitest'
import { azerbaijaniDates, azerbaijaniList } from './azerbaijani'

const at = Date.UTC(2026, 11, 3, 7, 5, 9)
const show = (o: Intl.DateTimeFormatOptions) => azerbaijaniDates({ timeZone: 'UTC', ...o }).format(at)

it('writes dates as Azerbaijani does, also where the browser does not know it', () => {
  expect(show({ day: 'numeric', month: 'long', year: 'numeric' })).toBe('3 dekabr 2026')
  expect(show({ weekday: 'long', day: 'numeric', month: 'long' })).toBe('3 dekabr, cümə axşamı')
  expect(show({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })).toBe('3 dek 07:05')
  expect(show({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })).toBe('03.12.2026 07:05:09')
  expect(show({ month: 'long', year: 'numeric' })).toBe('Dekabr 2026')
  expect(show({ weekday: 'short', hour: '2-digit', minute: '2-digit' })).toBe('C.a. 07:05')
  expect(show({ dateStyle: 'full', timeStyle: 'medium' })).toBe('3 dekabr 2026, cümə axşamı 07:05:09')
  expect(azerbaijaniDates({ hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Baku' }).format(at)).toBe('11:05')
})

it('puts the last of a list after a word, not after a comma', () => {
  expect([[], ['a'], ['a', 'b'], ['a', 'b', 'c']].map((w) => azerbaijaniList(w, 'və'))).toEqual(['', 'a', 'a və b', 'a, b və c'])
})
