import { expect, test } from 'vitest'
import { amounts, readTraffic, statsOf, sum, today } from './traffic'

const now = Date.UTC(2027, 0, 2, 23, 30) / 1000
const hour = Math.floor(now / 3600)
const day = Math.floor(now / 86_400)
const text = [`now ${now}`, `h ${hour} a.example.com 3 100 2000`, `h ${hour - 23} a.example.com 4 10 20`, `h ${hour - 24} a.example.com 9 9 9`, `h ${hour} nas.example.com - 5 50`,
  `d ${day} a.example.com 7 110 2020`, `d ${day} nas.example.com - 5 50`, ''].join('\n')

test('the last 24 hours end with the one that runs now', () => {
  const t = readTraffic(text, 0)!
  const all = amounts(t, 'hours', ['a.example.com'])
  expect(all).toHaveLength(24)
  expect(all.at(-1)).toEqual({ at: hour, amount: { asks: 3, from: 100, to: 2000 } })
  expect(sum(all.map((b) => b.amount))).toEqual({ asks: 7, from: 110, to: 2020 })
  expect(today(t, 'a.example.com').asks).toBe(7)
  expect(today(t, 'new.example.com')).toEqual({ asks: 0, from: 0, to: 0 })
})
test('requests inside https are unknown, and so is a sum with them', () => {
  const t = readTraffic(text, 0)!
  expect(today(t, 'nas.example.com').asks).toBeNull()
  expect(amounts(t, 'days', ['a.example.com', 'nas.example.com']).at(-1)!.amount).toEqual({ asks: null, from: 115, to: 2070 })
})
test('the day is that of the user', () => {
  expect(readTraffic(text, 60)!.day).toBe(day + 1)
  expect(readTraffic(text, -60)!.day).toBe(day)
})
test('a device that does not count, and one that only tells root', () => {
  expect(readTraffic('off\n', 0)!.counts).toBe(false)
  expect(readTraffic('hidden\n', 0)).toBeNull()
})

test('the statistics of one address', () => {
  const t = readTraffic([`now ${now}`, `d ${day} a 4 0 400`, `d ${day - 1} a 10 0 1000`, `d ${day - 3} a 6 0 600`, `d ${day - 9} a 20 0 2000`, `d ${day - 40} a 99 0 9999`, `d ${day} b - 0 4000`].join('\n'), 0)!
  const s = statsOf(t, 'a', ['a', 'b'])
  expect([s.today.asks, s.yesterday.asks, s.week.asks, s.month.asks]).toEqual([4, 10, 20, 40])
  expect(s.busiest).toEqual({ at: day - 9, amount: { asks: 20, from: 0, to: 2000 } })
  expect(s.perDay).toEqual({ asks: 4, from: 0, to: 400 })
  expect(s.share).toBe(0.5)
  expect(statsOf(t, 'b', ['a', 'b']).busiest?.at).toBe(day)
  expect(statsOf(t, 'c', ['c'])).toMatchObject({ busiest: null, share: null, perDay: { asks: 0, from: 0, to: 0 } })
})
