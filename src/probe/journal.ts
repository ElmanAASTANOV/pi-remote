/** The log of the whole system, as journalctl writes it with -o json. */
import { partsOf } from './blocks'

export type Severity = 'bad' | 'warn' | 'info' | 'debug'

export interface LogLine {
  id: string
  /** Milliseconds since 1970. */
  at: number
  unit: string | null
  /** The program that wrote it, or "kernel". */
  from: string
  pid: number | null
  severity: Severity
  text: string
}

export interface LogFilter {
  unit: string
  /** Shows this and worse. */
  least: Severity
  since: string
  until: string
  /** The number journalctl gives a start: 0 is this one, -1 the one before. Empty for all. */
  boot: string
  kernel: boolean
  words: string
}
export const ALL_LOGS: LogFilter = { unit: '', least: 'debug', since: '', until: '', boot: '0', kernel: false, words: '' }

const LEVEL: Record<Severity, string> = { bad: '3', warn: '4', info: '6', debug: '' }

/** In the order journal.sh takes them. journalctl reads the words as a pattern, so signs lose their meaning here. */
export const journalArgs = (f: LogFilter, lines: number, live: boolean): string[] => [
  String(lines), f.unit, LEVEL[f.least], f.since, f.until, f.boot, f.kernel ? 'yes' : 'no', f.words.trim().replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'), live ? 'yes' : 'no',
]

export function readJournal(text: string): LogLine[] {
  const lines: LogLine[] = []
  for (const raw of text.split('\n')) {
    if (!raw.startsWith('{')) continue
    let j: Record<string, unknown>
    try {
      j = JSON.parse(raw)
    } catch {
      continue // cut off
    }
    const message = j.MESSAGE
    // Text that is not plain comes as numbers, one for each byte.
    const said = typeof message === 'string' ? message : Array.isArray(message) ? new TextDecoder().decode(Uint8Array.from(message as number[])) : ''
    const level = Number(j.PRIORITY ?? 6)
    lines.push({
      id: String(j.__CURSOR ?? lines.length),
      at: Number(j.__REALTIME_TIMESTAMP) / 1000,
      unit: typeof j._SYSTEMD_UNIT === 'string' ? j._SYSTEMD_UNIT : typeof j.UNIT === 'string' ? j.UNIT : null,
      from: String(j.SYSLOG_IDENTIFIER ?? j._SYSTEMD_UNIT ?? 'system'),
      pid: Number(j._PID) || null,
      severity: level <= 3 ? 'bad' : level === 4 ? 'warn' : level <= 6 ? 'info' : 'debug',
      text: said.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').trimEnd(),
    })
  }
  return lines
}

export interface JournalFacts {
  /** False if this user only sees their own lines. */
  all: boolean
  boots: { number: string; from: string; to: string }[]
  bytes: number | null
  /** They outlast a restart. */
  kept: boolean
  units: string[]
}

const SIZE: Record<string, number> = { B: 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 }

export function readJournalFacts(text: string): JournalFacts {
  const parts = partsOf(text)
  const size = /take up ([\d.]+)([BKMGT])/.exec(parts.usage ?? '')
  return {
    all: parts.all === 'yes',
    boots: (parts.boots ?? '').split('\n').flatMap((l) => {
      const m = /^\s*(-?\d+) [0-9a-f]{32} \w+ (\S+ \S+) \S+\s*(?:—|-| )\s*\w+ (\S+ \S+) \S+/.exec(l)
      return m ? [{ number: m[1]!, from: m[2]!, to: m[3]! }] : []
    }).reverse(),
    bytes: size ? Number(size[1]) * SIZE[size[2]!]! : null,
    kept: parts.kept === 'yes',
    units: (parts.units ?? '').split('\n').filter((u) => u.endsWith('.service')),
  }
}

/** How many lines fell into each of `count` equal parts of the time between the first and the last. */
export function heights(lines: LogLine[], count: number): { all: number; bad: number }[] {
  const out = Array.from({ length: count }, () => ({ all: 0, bad: 0 }))
  if (lines.length === 0) return out
  const [first, last] = [lines[0]!.at, lines.at(-1)!.at]
  for (const l of lines) {
    const slot = out[last === first ? count - 1 : Math.min(count - 1, Math.max(0, Math.floor(((l.at - first) / (last - first)) * count)))]!
    slot.all++
    if (l.severity === 'bad') slot.bad++
  }
  return out
}
