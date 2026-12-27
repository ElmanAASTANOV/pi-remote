/** Reads cron schedules, puts them in plain words and works out the next run. */

export interface Schedule {
  minutes: Field
  hours: Field
  days: Field
  months: Field
  weekdays: Field
}

interface Field {
  raw: string
  values: number[]
  /** Cron treats a day field that starts with * as "any", even "*\/2". */
  star: boolean
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const NICKNAMES: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
}

function parseField(raw: string, min: number, max: number, names: string[] = [], firstName = 0): Field | null {
  const number = (word: string) => {
    const named = names.findIndex((n) => n.slice(0, 3).toLowerCase() === word.toLowerCase())
    if (named >= 0) return named + firstName
    return /^\d+$/.test(word) ? Number(word) : NaN
  }
  const values = new Set<number>()
  for (const part of raw.split(',')) {
    const [range = '', stepText, extra] = part.split('/')
    const step = stepText === undefined ? 1 : /^\d+$/.test(stepText) ? Number(stepText) : 0
    if (step < 1 || extra !== undefined) return null
    let from = min
    let to = max
    if (range !== '*') {
      const ends = range.split('-')
      if (ends.length > 2) return null
      from = number(ends[0]!)
      to = ends[1] === undefined ? (stepText === undefined ? from : max) : number(ends[1])
    }
    if (!(from >= min && to <= max && from <= to)) return null
    for (let v = from; v <= to; v += step) values.add(v)
  }
  return { raw, values: [...values].sort((a, b) => a - b), star: raw.startsWith('*') }
}

/** Returns null when cron itself would refuse the text, or for @reboot, which has no time. */
export function parseSchedule(text: string): Schedule | null {
  const parts = (NICKNAMES[text] ?? text).trim().split(/\s+/)
  if (parts.length !== 5) return null
  const minutes = parseField(parts[0]!, 0, 59)
  const hours = parseField(parts[1]!, 0, 23)
  const days = parseField(parts[2]!, 1, 31)
  const months = parseField(parts[3]!, 1, 12, MONTHS, 1)
  const weekdays = parseField(parts[4]!, 0, 7, WEEKDAYS)
  if (!minutes || !hours || !days || !months || !weekdays) return null
  weekdays.values = [...new Set(weekdays.values.map((d) => d % 7))].sort((a, b) => a - b)
  return { minutes, hours, days, months, weekdays }
}

const two = (n: number) => String(n).padStart(2, '0')

export function joinWords(words: string[], last = 'and'): string {
  if (words.length < 2) return words.join('')
  return `${words.slice(0, -1).join(', ')} ${last} ${words.at(-1)}`
}

const isRun = (v: number[]) => v.length > 2 && v.every((n, i) => i === 0 || n === v[i - 1]! + 1)
const stepOf = (f: Field) => Number(/^\*\/(\d+)$/.exec(f.raw)?.[1] ?? 0)

function describeTime({ minutes, hours }: Schedule): { text: string; fixed: boolean } {
  const m = minutes.values
  const h = hours.values
  const allHours = h.length === 24
  if (m.length * h.length <= 6) {
    const times = h.flatMap((hour) => m.map((minute) => `${two(hour)}:${two(minute)}`))
    return { text: `At ${joinWords(times)}`, fixed: true }
  }

  let every: string
  const step = stepOf(minutes)
  if (m.length === 60) every = 'Every minute'
  else if (step) every = `Every ${step} minutes`
  else {
    const past = m.length === 1 && m[0] === 0 ? 'on the hour' : `${joinWords(m.map(String))} minutes past`
    const hourStep = stepOf(hours)
    if (hourStep > 1) return { text: `Every ${hourStep} hours, ${past}`, fixed: false }
    every = `Every hour, ${past}`
  }
  if (allHours) return { text: every, fixed: false }
  if (isRun(h)) return { text: `${every}, from ${two(h[0]!)}:00 to ${two(h.at(-1)!)}:59`, fixed: false }
  return { text: `${every}, in the hours ${joinWords(h.map((x) => `${two(x)}:00`))}`, fixed: false }
}

function describeWeekdays(values: number[]): string {
  const monday = values.map((d) => (d === 0 ? 7 : d)).sort((a, b) => a - b)
  const name = (d: number) => WEEKDAYS[d % 7]!
  return isRun(monday) ? `${name(monday[0]!)} to ${name(monday.at(-1)!)}` : joinWords(monday.map(name))
}

export function describeSchedule(text: string): string {
  if (text === '@reboot') return 'Every time the device starts'
  const s = parseSchedule(text)
  if (!s) return "Can't read this schedule"
  const time = describeTime(s)
  const anyDay = s.days.values.length === 31
  const anyWeekday = s.weekdays.values.length === 7
  const day = `day ${joinWords(s.days.values.map(String))} of the month`
  const weekday = describeWeekdays(s.weekdays.values)

  let when = ''
  if (!anyDay && !anyWeekday) {
    when = s.days.star || s.weekdays.star ? `on ${day}, if it is ${weekday}` : `on ${day} and on ${weekday}`
  } else if (!anyDay) when = `on ${day}`
  else if (!anyWeekday) when = `on ${weekday}`
  else if (time.fixed && s.months.values.length === 12) when = 'every day'
  const months = s.months.values.length === 12 ? '' : `in ${joinWords(s.months.values.map((m) => MONTHS[m - 1]!))}`
  return [time.text + (when && !time.fixed ? ',' : ''), when, months].filter(Boolean).join(' ')
}

/**
 * The next run after `now`. Both are the device's wall clock written as if it were UTC, so the Mac's
 * own time zone never gets in the way. Null if it never runs, such as on 30 February.
 */
export function nextRun(text: string, now: number): number | null {
  const s = parseSchedule(text)
  if (!s) return null
  const start = Math.floor(now / 60_000) * 60_000 + 60_000
  const day = new Date(start)
  day.setUTCHours(0, 0, 0, 0)
  // Eight years covers 29 February across a skipped leap year.
  for (let i = 0; i < 366 * 8; i++, day.setUTCDate(day.getUTCDate() + 1)) {
    if (!s.months.values.includes(day.getUTCMonth() + 1)) continue
    const dayFits = s.days.values.includes(day.getUTCDate())
    const weekdayFits = s.weekdays.values.includes(day.getUTCDay())
    if (s.days.star || s.weekdays.star ? !(dayFits && weekdayFits) : !(dayFits || weekdayFits)) continue
    for (const hour of s.hours.values) {
      for (const minute of s.minutes.values) {
        const at = day.getTime() + (hour * 60 + minute) * 60_000
        if (at >= start) return at
      }
    }
  }
  return null
}

export interface CronLine {
  schedule: string
  user: string | null
  command: string
  line: string
  /** Pi Remote put a mark in front of the line, so cron skips it. */
  paused: boolean
  /** Stands in a comment of its own above the line. */
  name: string | null
}

export const PAUSED = '#pi-remote-paused# '
/** cron takes this for a comment. The script cron.sh keeps it with its line. */
export const NAMED = '#pi-remote-name# '

/** Reads a crontab. Files in /etc name a user before the command, a user's own crontab does not. */
export function parseCrontab(text: string, namesUser: boolean): CronLine[] {
  const jobs: CronLine[] = []
  let above: string | null = null
  for (const raw of text.split('\n')) {
    const whole = raw.trim()
    const name: string | null = above
    above = whole.startsWith(NAMED) ? whole.slice(NAMED.length).trim() || null : null
    const paused = whole.startsWith(PAUSED)
    const line = paused ? whole.slice(PAUSED.length) : whole
    if (!line || line.startsWith('#') || /^["']?\w+["']?\s*=/.test(line)) continue
    const match = (line.startsWith('@') ? /^(@\w+)\s+(.*)$/ : /^((?:\S+\s+){4}\S+)\s+(.*)$/).exec(line)
    if (!match) continue
    let command = match[2]!
    let user: string | null = null
    if (namesUser) {
      const split = /^(\S+)\s+(.*)$/.exec(command)
      if (!split) continue
      user = split[1]!
      command = split[2]!
    }
    jobs.push({ schedule: match[1]!.replace(/\s+/g, ' '), user, command, line: whole, paused, name })
  }
  return jobs
}
