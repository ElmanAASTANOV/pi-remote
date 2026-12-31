/** The device's date and time: what it says about them, and the sums for a calendar. */
import { say } from '../language'
import { deviceTime } from '../format'
import { en } from '../texts/en'
import type { DeviceInfo } from './read'

export type Clock = DeviceInfo['clock']

export interface TimeFacts {
  /** `now` is in milliseconds since 1970, by the device's clock at the moment it answered. */
  clock: Clock
  /** If the device sets its time from the internet. Null if it has no program for that. */
  auto: boolean | null
  /** True once a time server has answered. */
  synced: boolean
  /** True if it has a clock that can go on without power. */
  ownClock: boolean
}

export function readTime(text: string): TimeFacts | null {
  const fact = (name: string) => text.match(new RegExp(`^${name}:(.*)$`, 'm'))?.[1]?.trim() ?? ''
  const [, seconds, sign, hours, minutes] = /^(\d+(?:\.\d+)?)\S* ([+-])(\d\d)(\d\d)$/.exec(fact('now')) ?? []
  if (!seconds) return null
  return {
    clock: { now: Math.round(Number(seconds) * 1000), offsetMinutes: (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) || 0, zone: fact('zone') || null },
    auto: fact('CanNTP') === 'yes' ? fact('NTP') === 'yes' : null,
    synced: fact('NTPSynchronized') === 'yes',
    ownClock: fact('rtc') === 'yes',
  }
}

export const readZones = (text: string) => [...text.matchAll(/^tz:(.+)$/gm)].map((m) => m[1]!.trim())

/** A day in a calendar. Months count from 0, as in a Date. */
export interface Day { year: number; month: number; day: number }

const two = (n: number) => String(n).padStart(2, '0')
export const sameDay = (a: Day | null, b: Day | null) => !!a && !!b && a.year === b.year && a.month === b.month && a.day === b.day

/** What the device's clock shows at a moment. */
export function onTheWall(at: number, clock: Clock): Day & { hour: number; minute: number; second: number; offset: number } {
  const text = deviceTime(at, clock, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
  const [day, month, year, hour, minute, second] = text.match(/\d+/g)!.map(Number) as [number, number, number, number, number, number]
  const offset = Math.round((Date.UTC(year, month - 1, day, hour, minute, second) - Math.floor(at / 1000) * 1000) / 60_000)
  return { year, month: month - 1, day, hour, minute, second, offset }
}

/** Six weeks around a month, so the calendar never changes its height. `first` is the day a week starts with, 1 for Monday to 7. */
export function monthDays(year: number, month: number, first: number): Day[] {
  const before = (new Date(Date.UTC(year, month, 1)).getUTCDay() - first + 7) % 7
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(Date.UTC(year, month, 1 - before + i))
    return { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() }
  })
}

const count = (d: Day) => Date.UTC(d.year, d.month, d.day) / 86_400_000

/** The number of the week, as calendars in Europe count: week 1 holds the first Thursday of the year. */
export function weekOf(d: Day): number {
  const thursday = new Date((count(d) + 3 - ((new Date(count(d) * 86_400_000).getUTCDay() + 6) % 7)) * 86_400_000)
  return Math.floor((thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / (7 * 86_400_000)) + 1
}

/** How far a day is from today, in words. */
export function distance(d: Day, today: Day): string {
  const days = count(d) - count(today)
  if (Math.abs(days) < 2) return [say('time.yesterday'), say('time.today'), say('time.tomorrow')][days + 1]!
  if (Math.abs(days) > 730) return days > 0 ? say('time.aboutYears', { years: Math.round(days / 365.25) }) : say('time.aboutYearsAgo', { years: Math.round(-days / 365.25) })
  return days > 0 ? say('time.inDays', { days }) : say('time.daysAgo', { days: -days })
}

/** As the device takes it: 2026-12-26 20:26:00 */
export const asText = (d: Day, hour: number, minute: number) => `${d.year}-${two(d.month + 1)}-${two(d.day)} ${two(hour)}:${two(minute)}:00`

/** UTC+1, UTC-3:30 */
export function utc(minutes: number): string {
  const size = Math.abs(minutes)
  return `UTC${minutes < 0 ? '-' : '+'}${Math.floor(size / 60)}${size % 60 ? `:${two(size % 60)}` : ''}`
}

const hours = (all: number) => {
  const [hours, minutes] = [Math.floor(all / 60), all % 60]
  return !hours ? say('time.min', { minutes }) : minutes ? say('time.hoursMinutes', { hours, minutes }) : say('time.hours', { hours })
}

/** How much earlier or later another zone is, in words. */
export const zoneGap = (minutes: number) => (minutes === 0 ? say('time.sameTime') : say(minutes > 0 ? 'time.ahead' : 'time.behind', { time: hours(Math.abs(minutes)) }))

/** Zones whose place or region holds all the words. Places that start with the text come first. */
export function findZones(zones: string[], search: string): string[] {
  const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('_', ' ')
  const text = plain(search.trim())
  const words = text.split(/[\s/,]+/).filter(Boolean)
  if (words.length === 0) return []
  const starts = (z: string) => (plain(placeOf(z).place).startsWith(text) ? 0 : 1)
  return zones.filter((z) => words.every((w) => plain(`${z} ${placeOf(z).region}`).includes(w))).sort((a, b) => starts(a) - starts(b) || a.localeCompare(b))
}

/** America/Argentina/Buenos_Aires is Buenos Aires in America, Argentina. */
export function placeOf(zone: string): { place: string; region: string } {
  const parts = zone.replaceAll('_', ' ').split('/')
  const place = parts.pop()!
  const region = `time.region${parts[0]}`
  return { place, region: [region in en ? say(region as 'time.regionEurope') : parts[0], ...parts.slice(1)].filter(Boolean).join(', ') }
}
