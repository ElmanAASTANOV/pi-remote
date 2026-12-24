import type { DeviceInfo } from './probe/read'

/** 1000-based like macOS for disks, 1024-based for memory. */
export function bytes(n: number, base: 1000 | 1024 = 1000): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  while (n >= base && i < units.length - 1) {
    n /= base
    i++
  }
  return `${n < 10 && i > 0 ? n.toFixed(1) : Math.round(n)} ${units[i]}`
}

export function span(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'less than a minute'
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`
  const days = Math.floor(hours / 24)
  return `${days} ${days === 1 ? 'day' : 'days'}${days < 7 && hours % 24 ? ` ${hours % 24} h` : ''}`
}

export function age(ms: number): string {
  if (ms < 10_000) return 'just now'
  if (ms < 60_000) return `${Math.floor(ms / 10_000) * 10} s ago`
  return `${span(ms)} ago`
}

/** A time as the device's own clock shows it. */
export function deviceTime(at: number, clock: DeviceInfo['clock'], options: Intl.DateTimeFormatOptions): string {
  if (clock.zone) {
    try {
      return new Intl.DateTimeFormat('en-GB', { ...options, timeZone: clock.zone }).format(at)
    } catch {
      // a zone name this Mac does not know: use the offset below
    }
  }
  return new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(at + clock.offsetMinutes * 60_000)
}

export const rate = (n: number) => `${bytes(n)}/s`

/** Small values keep one place, so a quiet process does not look dead. */
export const percent = (n: number) => `${n > 0 && n < 9.95 ? n.toFixed(1) : Math.round(n)}%`
