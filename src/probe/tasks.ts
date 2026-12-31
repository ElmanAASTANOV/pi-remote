/** Jobs with a set time and scripts at startup that Pi Remote made, and the timers that came with the system. */
import { say } from '../language'
import { blocksOf, partsOf, sinceStart, type Block } from './blocks'
import { describeSchedule, NICKNAMES, nextRun, parseSchedule } from './cron'

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

/** When a job runs. `days` counts from Sunday, 0. */
export type When =
  | { every: 'minutes'; n: number }
  | { every: 'hours'; n: number; minute: number }
  | { every: 'day'; at: string }
  | { every: 'week'; days: number[]; at: string }
  | { every: 'month'; day: number; at: string }
  | { every: 'own'; text: string }

export interface Task {
  /** job-<name> or startup-<name> */
  id: string
  title: string
  user: string
  on: boolean
  running: boolean
  last: { at: number | null; ok: boolean; code: number } | null
  /** Waits for the network. Only for scripts at startup. */
  net: boolean
  when: When | null
  next: number | null
}

export interface SystemTimer {
  id: string
  title: string
  on: boolean
  when: string
  next: number | null
  last: number | null
  starts: string
}

const two = (n: number | string) => String(n).padStart(2, '0')

/** As systemd wants it. */
export function toCalendar(w: When): string {
  switch (w.every) {
    case 'minutes': return `*-*-* *:00/${two(w.n)}:00`
    case 'hours': return `*-*-* 00/${w.n}:${two(w.minute)}:00`
    case 'day': return `*-*-* ${w.at}:00`
    case 'week': return `${[...w.days].sort((a, b) => (a || 7) - (b || 7)).map((d) => DAYS[d]).join(',')} *-*-* ${w.at}:00`
    case 'month': return `*-*-${two(w.day)} ${w.at}:00`
    case 'own': return w.text.trim()
  }
}

/** Reads what systemd made of it. What the picker can't show stays as text. */
export function fromCalendar(text: string): When {
  const own: When = { every: 'own', text }
  const m = /^(?:([A-Z][A-Za-z.,]+) )?\*-\*-(\*|\d\d?) (\S+):00$/.exec(text.trim())
  if (!m) return own
  const [, days, day, time = ''] = m
  const minutes = /^\*:00?\/(\d+)$/.exec(time)
  const hours = /^(?:00?\/(\d+)|(\*)):(\d\d)$/.exec(time)
  const at = /^(\d\d):(\d\d)$/.test(time) ? time : null
  if (!days && day === '*' && minutes) return { every: 'minutes', n: Number(minutes[1]) }
  if (!days && day === '*' && hours) return { every: 'hours', n: hours[2] ? 1 : Number(hours[1]), minute: Number(hours[3]) }
  if (!at) return own
  if (days) {
    if (day !== '*') return own
    const all: number[] = []
    for (const part of days.split(',')) {
      const [from, to = from] = part.split('..').map((d) => DAYS.indexOf(d as (typeof DAYS)[number]))
      if (from === undefined || to === undefined || from < 0 || to < 0) return own
      for (let d = from; ; d = (d + 1) % 7) {
        all.push(d)
        if (d === to) break
      }
    }
    return { every: 'week', days: all, at }
  }
  return day === '*' ? { every: 'day', at } : { every: 'month', day: Number(day), at }
}

/** The same in cron's words, to name it and to work out the next runs. Null for a text of one's own. */
export function toCron(w: When): string | null {
  if (w.every === 'own') return null
  if (w.every === 'minutes') return w.n === 1 ? '* * * * *' : `*/${w.n} * * * *`
  if (w.every === 'hours') return `${w.minute} ${w.n === 1 ? '*' : `*/${w.n}`} * * *`
  const [h, m] = w.at.split(':').map(Number)
  if (w.every === 'day') return `${m} ${h} * * *`
  if (w.every === 'week') return `${m} ${h} * * ${[...w.days].sort().join(',')}`
  return `${m} ${h} ${w.day} * *`
}

/** The other way round. What the picker can't show stays as text. */
export function fromCron(text: string): When {
  const plain = NICKNAMES[text] ?? text
  const own: When = { every: 'own', text: plain }
  const [m = '', h = '', day = '', month, weekdays = '', ...more] = plain.split(' ')
  if (month !== '*' || more.length) return own
  const every = day === '*' && weekdays === '*'
  const minutes = /^\*(?:\/(\d+))?$/.exec(m)
  const step = (found: RegExpExecArray, most: number) => { const n = Number(found[1] ?? 1); return every && n >= 1 && n <= most ? n : null }
  if (minutes) { const n = h === '*' ? step(minutes, 59) : null; return n ? { every: 'minutes', n } : own }
  if (!/^\d+$/.test(m) || Number(m) > 59) return own
  const hours = /^\*(?:\/(\d+))?$/.exec(h)
  if (hours) { const n = step(hours, 23); return n ? { every: 'hours', n, minute: Number(m) } : own }
  if (!/^\d+$/.test(h) || Number(h) > 23) return own
  const at = `${two(Number(h))}:${two(Number(m))}`
  if (every) return { every: 'day', at }
  if (weekdays === '*') return /^\d+$/.test(day) && Number(day) >= 1 && Number(day) <= 31 ? { every: 'month', day: Number(day), at } : own
  const days = day === '*' ? parseSchedule(plain)?.weekdays.values : null
  return days ? { every: 'week', days, at } : own
}

export function sayWhen(w: When): string {
  const cron = toCron(w)
  return cron ? describeSchedule(cron) : say('tasks.ownTime', { time: w.every === 'own' ? w.text : '' })
}

/** Every run in the next `hours`, on the device's own clock as in nextRun. Stops at `most`. */
export function runsWithin(cron: string, now: number, hours: number, most = 300): number[] {
  const runs: number[] = []
  for (let at = nextRun(cron, now); at !== null && at <= now + hours * 3_600_000 && runs.length < most; at = nextRun(cron, at)) runs.push(at)
  return runs
}

/** "Night copy" becomes "night-copy", or the next one that is free. */
export function idFor(kind: 'job' | 'startup', title: string, taken: ReadonlySet<string>): string {
  const plain = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'task'
  let id = `${kind}-${plain}`
  for (let n = 2; taken.has(id); n++) id = `${kind}-${plain}-${n}`
  return id
}

const calendarOf = (b: Block | undefined) => /OnCalendar=([^;]*?) ;/.exec(b?.TimersCalendar ?? '')?.[1] ?? null

function timerWhen(b: Block): string {
  const calendars = [...(b.TimersCalendar ?? '').matchAll(/OnCalendar=([^;]*?) ;/g)].map((m) => {
    const w = fromCalendar(m[1]!)
    return w.every === 'own' ? w.text : sayWhen(w)
  })
  const rest = [...(b.TimersMonotonic ?? '').matchAll(/On(\w+?)USec=([^;]*?) ;/g)].map(([, what, time]) =>
    what === 'Boot' || what === 'Startup' ? say('tasks.afterStart', { time }) : say('tasks.every', { time }))
  return [...calendars, ...rest].join(', ') || say('tasks.noSetTime')
}

export function readTasks(text: string, now: number): { tasks: Task[]; timers: SystemTimer[] } {
  const parts = partsOf(text)
  const up = parseFloat(parts.up ?? '0')
  let list: { unit?: string; next?: number | null; last?: number | null }[] = []
  try {
    const found = JSON.parse(parts.next || '[]')
    if (Array.isArray(found)) list = found
  } catch {
    // An older systemd prints no JSON. Then there are no times.
  }
  const times = new Map(list.map((t) => [t.unit, { next: t.next ? t.next / 1000 : null, last: t.last ? t.last / 1000 : null }]))
  const timers = blocksOf(parts.timers)
  const tasks = blocksOf(parts.tasks).flatMap((b): Task[] => {
    const id = /^pi-remote-((?:job|startup)-.+)\.service$/.exec(b.Id ?? '')?.[1]
    if (!id) return []
    const timer = timers.find((t) => t.Id === `pi-remote-${id}.timer`)
    const time = times.get(`pi-remote-${id}.timer`)
    const running = b.ActiveState === 'active' || b.ActiveState === 'activating'
    const began = sinceStart(b.ExecMainStartTimestampMonotonic, up, now)
    const calendar = calendarOf(timer)
    return [{
      id,
      title: b.Description || id,
      user: b.User || 'root',
      on: (timer ?? b).UnitFileState === 'enabled',
      running,
      last: began === null ? (time?.last ? { at: time.last, ok: true, code: 0 } : null) : { at: began, ok: running || b.Result === 'success', code: Number(b.ExecMainStatus) || 0 },
      net: / ?network-online\.target/.test(b.After ?? ''),
      when: calendar ? fromCalendar(calendar) : null,
      next: time?.next ?? null,
    }]
  })
  return {
    tasks: tasks.sort((a, b) => (a.next ?? Infinity) - (b.next ?? Infinity) || a.title.localeCompare(b.title)),
    timers: timers.filter((b) => !b.Id?.startsWith('pi-remote-')).map((b) => ({
      id: b.Id ?? '',
      title: b.Description && b.Description !== b.Id ? b.Description : (b.Id ?? '').replace(/\.timer$/, ''),
      on: b.ActiveState === 'active',
      when: timerWhen(b),
      next: times.get(b.Id)?.next ?? null,
      last: times.get(b.Id)?.last ?? null,
      starts: b.Unit ?? '',
    })).sort((a, b) => Number(b.on) - Number(a.on) || (a.next ?? Infinity) - (b.next ?? Infinity)),
  }
}

/** "1min 2.5s" in seconds. */
export function secondsOf(text: string): number {
  const units: Record<string, number> = { h: 3600, min: 60, s: 1, ms: 0.001, us: 0.000001 }
  return [...text.matchAll(/([\d.]+)(h|min|ms|us|s)\b/g)].reduce((all, [, n, unit]) => all + Number(n) * units[unit!]!, 0)
}

export interface BootTimes {
  /** Parts of the last start, in order. */
  parts: { name: string; seconds: number }[]
  slowest: { name: string; seconds: number }[]
  /** Lines of /etc/rc.local that do something. */
  rc: string[]
}

export function readBoot(text: string): BootTimes {
  const parts = partsOf(text)
  const names: Record<string, string> = { firmware: say('tasks.firmware'), loader: say('tasks.bootLoader'), kernel: 'Linux', initrd: say('tasks.firstDisk'), userspace: say('tasks.services') }
  return {
    parts: [...(/Startup finished in ([^\n]*)/.exec(parts.time ?? '')?.[1] ?? '').matchAll(/([\d.a-z ]+?) \((\w+)\)/g)].map((m) => ({ name: names[m[2]!] ?? m[2]!, seconds: secondsOf(m[1]!) })),
    slowest: (parts.blame ?? '').split('\n').flatMap((l) => {
      const m = /^\s*(.+?) (\S+\.(?:service|mount|device|socket))$/.exec(l)
      return m ? [{ name: m[2]!, seconds: secondsOf(m[1]!) }] : []
    }),
    rc: (parts.rc ?? '').split('\n').map((l) => l.trim()).filter(Boolean),
  }
}
