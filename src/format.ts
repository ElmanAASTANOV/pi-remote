import { digits, LOCALE, say } from './language'
import type { DeviceInfo } from './probe/read'

/** 1000-based like macOS for disks, 1024-based for memory. */
export function bytes(n: number, base: 1000 | 1024 = 1000): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  while (n >= base && i < units.length - 1) {
    n /= base
    i++
  }
  return `${digits(n, n < 10 && i > 0 ? 1 : 0)} ${units[i]}`
}

/** How long something takes or has left. After words such as "for" and "ago", other languages may need another form: see `since`. */
export function span(ms: number, after = false): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return say('format.lessThanMinute')
  if (minutes < 60) return say('format.min', { minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return minutes % 60 ? say('format.hMin', { hours, minutes: minutes % 60 }) : say('format.hours', { hours })
  const n = Math.floor(hours / 24)
  if (n < 7 && hours % 24) return say(after ? 'format.sinceDaysHours' : 'format.daysHours', { n, hours: hours % 24 })
  return say(after ? 'format.sinceDays' : 'format.days', { n })
}
/** The same for texts such as "for 3 days", "in 3 days" and "3 days ago". */
export const since = (ms: number) => span(ms, true)

export function age(ms: number): string {
  if (ms < 10_000) return say('format.justNow')
  if (ms < 60_000) return say('format.sAgo', { seconds: Math.floor(ms / 10_000) * 10 })
  return say('format.ago', { span: since(ms) })
}

/** A time as the device's own clock shows it. */
export function deviceTime(at: number, clock: DeviceInfo['clock'], options: Intl.DateTimeFormatOptions): string {
  if (clock.zone) {
    try {
      return new Intl.DateTimeFormat(LOCALE, { ...options, timeZone: clock.zone }).format(at)
    } catch {
      // a zone name this Mac does not know: use the offset below
    }
  }
  return new Intl.DateTimeFormat(LOCALE, { ...options, timeZone: 'UTC' }).format(at + clock.offsetMinutes * 60_000)
}

export const rate = (n: number) => `${bytes(n)}/s`

/** 40% or 40 % */
export const whole = (n: number) => say('format.percent', { value: Math.round(n) })

/** Small values keep one place, so a quiet process does not look dead. */
export const percent = (n: number) => say('format.percent', { value: digits(n, n > 0 && n < 9.95 ? 1 : 0) })
