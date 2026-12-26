import { expect, test } from 'vitest'
import { asText, distance, findZones, monthDays, onTheWall, placeOf, readTime, readZones, utc, weekOf, zoneGap } from './time'

const berlin = { now: 0, offsetMinutes: 60, zone: 'Europe/Berlin' }

test('reads what the device says about its time', () => {
  const text = 'CanNTP:yes\nNTP:no\nNTPSynchronized:no\ntz:Europe/Berlin\ntz:UTC\nrtc:yes\nzone:America/St_Johns\nnow:1798313765.110189916 -0330\n'
  expect(readTime(text)).toEqual({ clock: { now: 1798313765110, offsetMinutes: -210, zone: 'America/St_Johns' }, auto: false, synced: false, ownClock: true })
  expect(readZones(text)).toEqual(['Europe/Berlin', 'UTC'])
})

test('a small system has no parts of a second, and no program that sets the time', () => {
  expect(readTime('zone:\nnow:1798313765.%N +0000')).toEqual({ clock: { now: 1798313765000, offsetMinutes: 0, zone: null }, auto: null, synced: false, ownClock: false })
  expect(readTime('sh: something else')).toBeNull()
})

test('shows a moment as the clock on the device does', () => {
  expect(onTheWall(Date.UTC(2026, 11, 31, 23, 30, 5), berlin)).toEqual({ year: 2027, month: 0, day: 1, hour: 0, minute: 30, second: 5, offset: 60 })
  expect(onTheWall(Date.UTC(2026, 6, 1, 22, 0, 0) + 999, berlin)).toMatchObject({ month: 6, day: 2, hour: 0, offset: 120 })
  expect(onTheWall(0, { now: 0, offsetMinutes: -210, zone: null })).toMatchObject({ year: 1969, day: 31, hour: 20, minute: 30, offset: -210 })
})

test('fills six weeks', () => {
  const days = monthDays(2026, 11, 1) // 1 December 2026 is a Tuesday
  expect(days).toHaveLength(42)
  expect(days[0]).toEqual({ year: 2026, month: 10, day: 30 })
  expect(days[1]).toEqual({ year: 2026, month: 11, day: 1 })
  expect(monthDays(2026, 11, 7)[0]).toEqual({ year: 2026, month: 10, day: 29 })
  expect(monthDays(2026, 1, 7)[0]).toEqual({ year: 2026, month: 1, day: 1 }) // starts on the first day of the week
  expect(monthDays(2028, 1, 1).some((d) => d.month === 1 && d.day === 29)).toBe(true)
})

test('writes times and distances', () => {
  expect(asText({ year: 2026, month: 0, day: 5 }, 7, 8)).toBe('2026-01-05 07:08:00')
  expect([utc(60), utc(-210), utc(0)]).toEqual(['UTC+1', 'UTC-3:30', 'UTC+0'])
  expect([zoneGap(480), zoneGap(-210), zoneGap(45), zoneGap(0)]).toEqual(['8 h ahead of', '3 h 30 min behind', '45 min ahead of', 'the same time'])
})

test('finds zones by place or region', () => {
  const zones = ['America/New_York', 'America/Argentina/Buenos_Aires', 'Europe/Berlin', 'Europe/York', 'UTC']
  expect(findZones(zones, 'new y')).toEqual(['America/New_York'])
  expect(findZones(zones, 'york')).toEqual(['Europe/York', 'America/New_York'])
  expect(findZones(zones, 'europe/ber')).toEqual(['Europe/Berlin'])
  expect(findZones(zones, ' ')).toEqual([])
  expect(placeOf('America/Argentina/Buenos_Aires')).toEqual({ place: 'Buenos Aires', region: 'America, Argentina' })
})

test('counts weeks and days', () => {
  const day = (year: number, month: number, day: number) => ({ year, month: month - 1, day })
  expect([day(2026, 1, 1), day(2026, 12, 26), day(2027, 1, 3), day(2027, 1, 4), day(2024, 12, 30)].map(weekOf)).toEqual([1, 52, 53, 1, 1])
  const today = day(2026, 12, 26)
  expect([day(2026, 12, 25), today, day(2026, 12, 27), day(2027, 1, 1), day(2025, 12, 26), day(2031, 5, 17)].map((d) => distance(d, today))).toEqual(['yesterday', 'today', 'tomorrow', 'in 6 days', '365 days ago', 'in about 4 years'])
})
