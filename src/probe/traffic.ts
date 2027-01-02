/** Reads what src-tauri/src/tools/tunnel-traffic.sh prints: how much went through the Cloudflare Tunnel to each app. */

/** What came in an hour or a day. `asks` counts requests, and is null where nobody can tell, such as inside https. */
export interface Amount { asks: number | null; /** Bytes from the visitors. */ from: number; /** Bytes to them. */ to: number }
export interface Traffic {
  /** False on a device that does not count yet. */
  counts: boolean
  /** The hour and the day there, since 1970. Its clock may differ from that of the user. */
  hour: number
  day: number
  /** By hour or day, then by address. */
  hours: Map<number, Map<string, Amount>>
  days: Map<number, Map<string, Amount>>
}
export type Span = 'hours' | 'days'
export const LENGTH: Record<Span, number> = { hours: 24, days: 30 }

/** `ahead` is how many minutes the clock of the user is ahead of UTC, as it was when asking. Null if only root may see it. */
export function readTraffic(out: string, ahead: number): Traffic | null {
  if (out.trim() === 'hidden') return null
  const t: Traffic = { counts: out.trim() !== 'off', hour: 0, day: 0, hours: new Map(), days: new Map() }
  for (const line of out.split('\n')) {
    const [kind, at, name, asks, from, to] = line.split(' ')
    if (kind === 'now') {
      t.hour = Math.floor(Number(at) / 3600)
      t.day = Math.floor((Number(at) + ahead * 60) / 86_400)
    } else if (to && (kind === 'h' || kind === 'd')) {
      const all = kind === 'h' ? t.hours : t.days
      const one = all.get(Number(at)) ?? new Map<string, Amount>()
      all.set(Number(at), one.set(name!, { asks: asks === '-' ? null : Number(asks), from: Number(from), to: Number(to) }))
    }
  }
  return t
}

const NONE: Amount = { asks: 0, from: 0, to: 0 }
/** One unknown number makes the sum unknown. */
const add = (a: Amount, b: Amount): Amount => ({ asks: a.asks === null || b.asks === null ? null : a.asks + b.asks, from: a.from + b.from, to: a.to + b.to })
export const sum = (all: Amount[]) => all.reduce(add, NONE)

/** The last hours or days with the one that runs now at the end, for these addresses together. */
export function amounts(t: Traffic, span: Span, names: string[]): { at: number; amount: Amount }[] {
  const last = span === 'hours' ? t.hour : t.day
  return Array.from({ length: LENGTH[span] }, (_, i) => last - LENGTH[span] + 1 + i).map((at) => {
    const then = t[span].get(at)
    return { at, amount: sum(names.flatMap((n) => then?.get(n) ?? [])) }
  })
}
/** What came today, for one address. */
export const today = (t: Traffic, name: string) => t.days.get(t.day)?.get(name) ?? NONE
/** When an hour or a day began. Days are to be shown in UTC, since the shift is in them already. */
export const began = (span: Span, at: number) => new Date(at * (span === 'hours' ? 3_600_000 : 86_400_000))

export interface Stats {
  today: Amount
  yesterday: Amount
  week: Amount
  month: Amount
  /** The day with the most requests, or with the most data where requests are unknown. */
  busiest: { at: number; amount: Amount } | null
  /** For each day since the first one in this month that has something. */
  perDay: Amount
  /** Its part of the data of all addresses, from 0 to 1. Null if there is only one address or no data. */
  share: number | null
}
const bytesOf = (a: Amount) => a.from + a.to
export function statsOf(t: Traffic, name: string, names: string[]): Stats {
  const days = amounts(t, 'days', [name])
  const last = (n: number) => sum(days.slice(-n).map((d) => d.amount))
  const month = last(30)
  const first = days.findIndex((d) => bytesOf(d.amount) > 0)
  const n = first < 0 ? 1 : days.length - first
  const size = (a: Amount) => (month.asks === null ? bytesOf(a) : a.asks!)
  const busiest = days.reduce((a, b) => (size(b.amount) > size(a.amount) ? b : a))
  const all = bytesOf(sum(amounts(t, 'days', names).map((d) => d.amount)))
  return {
    today: last(1), yesterday: days.at(-2)!.amount, week: last(7), month,
    busiest: size(busiest.amount) > 0 ? busiest : null,
    perDay: { asks: month.asks === null ? null : Math.round(month.asks / n), from: month.from / n, to: month.to / n },
    share: names.length > 1 && all > 0 ? bytesOf(month) / all : null,
  }
}
