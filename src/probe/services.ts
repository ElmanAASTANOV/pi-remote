/** What Stoker says about services, and the words of the form that sets one up. Names follow stoker/src/protocol.rs. */

import { say } from '../language'
import { bytes, percent, rate } from '../format'
import type { Balance } from './flue'

export type Phase = 'stopped' | 'running' | 'waiting' | 'stopping' | 'failed'
export type Runner = 'node' | 'program'
export type Restart = 'always' | 'on-failure' | 'never'
export interface Forward { from: number; to: number }

export interface Service {
  /** Also the name of its folder. Stoker takes only small letters, digits and dashes. */
  name: string
  /** What people call it, if that differs. Stoker 0.1.0 does not send it. */
  title?: string | null
  user: string
  runner: Runner
  phase: Phase
  pid: number | null
  uptime_s: number | null
  retry_in_s: number | null
  restarts: number
  /** Why it is in this state, if there is more to say. */
  message: string | null
  ports: number[]
  forward: Forward[]
  autostart: boolean
  /** In bytes. */
  memory: number
  cpu_ms: number
  /** Bytes since it started. The last two are null if the device can't count them. */
  disk_read: number
  disk_write: number
  net_in: number | null
  net_out: number | null
  dir: string
  /** True if settings changed since it started. */
  changed: boolean
  /** Whether the signed-in user may change it. */
  mine: boolean
  /** The service itself and its copies, if it runs more than once. Stoker sends it since 0.2.0. */
  copies?: Copy[]
}

/** One of several copies. Its log goes by `service.port`, except for the first one. */
export interface Copy {
  port: number
  phase: Phase
  pid: number | null
  uptime_s: number | null
  retry_in_s: number | null
  restarts: number
  message: string | null
  memory: number
  cpu_ms: number
  disk_read: number
  disk_write: number
  net_in: number | null
  net_out: number | null
}

export interface ServiceList {
  services: Service[]
  /** Config files that can't be used, and why. */
  broken: [string, string][]
}

export interface ServiceConfig {
  name: string
  title?: string | null
  runner: Runner
  entry: string
  args: string[]
  user: string
  /** Null for a folder that Stoker makes. */
  dir?: string | null
  ports: number[]
  restart: Restart
  autostart: boolean
  memory_limit_mb?: number | null
  stop_seconds: number
  /** Only on devices without Flue, which does this better. */
  forward?: Forward[]
  env?: Record<string, string>
  /** The ports of further copies that run beside the first one. */
  copies?: number[]
}

/** A port that is in use. `by` is the name of a service, or of another program. */
export interface PortUse { port: number; by: string; service: boolean; free: number | null }

export const titleOf = (s: { name: string; title?: string | null }) => s.title || s.name

/** Where Stoker makes folders. */
export const APPS_FOLDER = '/var/lib/stoker/apps'
export const folderOf = (c: Pick<ServiceConfig, 'name' | 'dir'>) => c.dir || `${APPS_FOLDER}/${c.name}`

/** Files on this Mac that shall become a service. See src-tauri/src/parcel.rs. */
export interface Parcel {
  paths: string[]
  name: string
  files: number
  size: number
  entries: { path: string; runner: Runner; problem: string | null }[]
  warnings: string[]
}

/** What a service used between two readings. All but the memory is per second. */
export interface Sample {
  /** In seconds, by this Mac's clock. */
  at: number
  /** Percent of one processor core. */
  cpu: number
  memory: number
  read: number
  write: number
  /** Null if the device can't count it. */
  down: number | null
  up: number | null
}
export type History = Record<string, Sample[]>

/** Three minutes, at a reading every two seconds. */
const MOST_SAMPLES = 90

type Counted = Pick<Copy, 'pid' | 'cpu_ms' | 'memory' | 'disk_read' | 'disk_write' | 'net_in' | 'net_out'>

/** What a program used between two readings. */
function sampleOf(old: Counted, now: Counted, at: number, seconds: number): Sample {
  // Processes that a service started may end and take their share with them.
  const each = (a: number, b: number) => Math.max(0, (b - a) / seconds)
  const net = (a: number | null, b: number | null) => (a === null || b === null ? null : each(a, b))
  return {
    at: at / 1000, cpu: each(old.cpu_ms, now.cpu_ms) / 10, memory: now.memory, read: each(old.disk_read, now.disk_read), write: each(old.disk_write, now.disk_write),
    down: net(old.net_in, now.net_in), up: net(old.net_out, now.net_out),
  }
}

/** Under which name the history of one copy is kept. The name of the service alone stands for all of them together. */
export const copyKey = (name: string, port: number) => `${name}.${port}`

/** Adds a reading. What does not run has no history, and what started again goes on with its old one. */
export function addReading(history: History, before: { services: Service[]; at: number } | null, now: Service[], at: number): History {
  const next: History = {}
  const seconds = before ? (at - before.at) / 1000 : 0
  const add = (key: string, old: Counted | undefined, is: Counted) => {
    const samples = history[key] ?? []
    next[key] = old && seconds > 0 ? [...samples, sampleOf(old, is, at, seconds)].slice(-MOST_SAMPLES) : samples
  }
  for (const s of now) {
    const was = before?.services.find((o) => o.name === s.name)
    // While the copies start again one by one, the others go on.
    if (s.pid !== null || s.copies?.some((c) => c.pid !== null)) add(s.name, was?.pid === s.pid ? was : undefined, s)
    for (const c of s.copies ?? []) {
      const same = was?.copies?.find((o) => o.port === c.port && o.pid === c.pid)
      if (c.pid !== null) add(copyKey(s.name, c.port), same, c)
      // Its line has a gap there, and goes on once it runs again.
      else if (history[copyKey(s.name, c.port)] && s.phase !== 'stopped') next[copyKey(s.name, c.port)] = history[copyKey(s.name, c.port)]!
    }
  }
  return next
}

/** The ports that all copies of a service listen on. A service that runs once has only its own. */
export const copyPorts = (s: Pick<Service, 'ports' | 'copies'>) => (s.copies?.length ? s.copies.map((c) => c.port) : s.ports)
export const MOST_COPIES = 20

export const phaseText = (s: Pick<Service, 'phase' | 'retry_in_s'>) =>
  s.phase === 'waiting' ? (s.retry_in_s === null ? say('services.waitsTurn') : s.retry_in_s ? say('services.startsAgainS', { retry_in_s: s.retry_in_s }) : say('services.startsAgain')) : { running: say('services.running'), stopped: say('services.stopped'), stopping: say('services.stopping'), failed: say('services.failed') }[s.phase]

/** The ports others can use, and the port inside if Stoker passes them on. */
export const doorsOf = (s: Pick<Service, 'ports' | 'forward'>): { port: number; inside: number | null }[] => [
  ...s.forward.map((f) => ({ port: f.from, inside: f.to })),
  ...s.ports.filter((p) => !s.forward.some((f) => f.to === p)).map((port) => ({ port, inside: null })),
]
export const portTexts = (s: Pick<Service, 'ports' | 'forward'>) => doorsOf(s).map((d) => (d.inside === null ? String(d.port) : `${d.port} → ${d.inside}`))

/** "less than a minute" is too long for a column. */
export function shortSpan(seconds: number): string {
  if (seconds < 60) return `${seconds} s`
  if (seconds < 3600) return say('services.min', { seconds: Math.floor(seconds / 60) })
  if (seconds < 172_800) return say('format.hours', { hours: Math.floor(seconds / 3600) })
  return say('services.days', { seconds: Math.floor(seconds / 86_400) })
}

// ---- the form ----

/** The fields as they are typed. */
export interface Draft {
  /** Set once the service is on the device. It then stays, whatever people call it. */
  id: string
  /** Any name. */
  name: string
  runner: Runner
  entry: string
  args: string
  env: string
  ports: string
  forward: string
  user: string
  dir: string
  restart: Restart
  autostart: boolean
  memory: string
  stopSeconds: number
  /** How often it runs, and the ports that further copies have already. */
  times: number
  copies: number[]
  /** How visitors are shared between them. */
  balance: Balance
}

export const newDraft = (user: string): Draft => ({
  id: '', name: '', runner: 'node', entry: '', args: '', env: '', ports: '', forward: '', user, dir: '', restart: 'always', autostart: true, memory: '', stopSeconds: 10, times: 1, copies: [], balance: 'turns',
})

/** Splits as a shell does: spaces part words, quotes keep them together. Null if a quote stays open. */
export function splitWords(text: string): string[] | null {
  const words: string[] = []
  let word: string | null = null
  let quote = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quote) {
      const escaped = c === '\\' && quote === '"' && /["\\]/.test(text[i + 1] ?? '')
      if (c === quote) quote = ''
      else word = (word ?? '') + (escaped ? text[++i]! : c)
    } else if (c === '"' || c === "'") {
      quote = c
      word ??= ''
    } else if (/\s/.test(c)) {
      if (word !== null) words.push(word)
      word = null
    } else word = (word ?? '') + (c === '\\' && i + 1 < text.length ? text[++i]! : c)
  }
  if (quote) return null
  return word === null ? words : [...words, word]
}

export const joinWords = (words: string[]) => words.map((w) => (/^[^\s"'\\]+$/.test(w) ? w : `"${w.replace(/["\\]/g, '\\$&')}"`)).join(' ')

/** Reads lines as in an .env file. Gives back what is wrong as text. */
export function readEnv(text: string): Record<string, string> | string {
  const env: Record<string, string> = {}
  for (const line of text.split('\n').map((l) => l.trim())) {
    if (!line || line.startsWith('#')) continue
    const [, name, value] = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line) ?? []
    if (!name) return say('services.writeVariablesAsName', { line })
    const quoted = /^(["'])(.*)\1$/.exec(value!)
    env[name] = !quoted ? value! : quoted[1] === "'" ? quoted[2]! : quoted[2]!.replace(/\\([n"\\])/g, (_, c: string) => (c === 'n' ? '\n' : c))
  }
  return env
}

export const writeEnv = (env: Record<string, string>) =>
  Object.entries(env).map(([name, value]) => `${name}=${/^\s|\s$|\n|^["']/.test(value) ? `"${value.replace(/["\\]/g, '\\$&').replaceAll('\n', '\\n')}"` : value}`).join('\n')

const isPort = (n: number) => Number.isInteger(n) && n > 0 && n < 65536
const items = (text: string) => text.split(/[\s,]+/).filter(Boolean)

const LETTERS: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ı: 'i', ə: 'e', þ: 'th' }

/** Makes the name that Stoker uses for the folder out of any name. `taken` holds those of other services. */
export function idFor(name: string, taken: string[] = []): string {
  const plain = name.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[ßæœøłđıəþ]/g, (c) => LETTERS[c]!)
  const id = plain.replace(/[^a-z0-9]+/g, '-').slice(0, 36).replace(/^-+|-+$/g, '') || 'service'
  for (let n = 1; ; n++) {
    const next = n === 1 ? id : `${id}-${n}`
    if (!taken.includes(next)) return next
  }
}

const first = (item: string) => parseInt(item)
const swap = (text: string, old: number, now: number) => text.split(/([\s,]+)/).map((item) => (first(item) === old ? item.replace(/^\d+/, String(now)) : item)).join('')

/** The ports in the form that have to be free on the device. Half-typed ones do not count. */
export const wantedPorts = (d: Pick<Draft, 'ports' | 'forward'>) => [...new Set([...items(d.ports), ...items(d.forward).map((f) => f.split(':')[0]!)].map(Number).filter(isPort))]

/** Takes another port, wherever the form speaks of the old one. */
export function movePort(d: Pick<Draft, 'ports' | 'forward'>, old: number, now: number): Pick<Draft, 'ports' | 'forward'> {
  const own = items(d.ports).some((p) => Number(p) === old)
  const forward = swap(d.forward, old, now)
  return { ports: swap(d.ports, old, now), forward: own ? forward.replace(new RegExp(`:${old}(?!\\d)`, 'g'), `:${now}`) : forward }
}

/** Checks what can be checked here. Gives back what is wrong as text. Stoker checks the rest. */
export function configOf(d: Draft, taken: string[] = []): ServiceConfig | string {
  const title = d.name.trim()
  if (!title) return say('services.giveName')
  if ([...title].length > 60) return say('services.nameTooLong60')
  const name = d.id || idFor(title, taken)
  if (!d.entry.trim()) return say('services.chooseFileStarts')
  const args = splitWords(d.args)
  if (!args) return say('services.quoteArgumentsNotClosed')
  const env = readEnv(d.env)
  if (typeof env === 'string') return env
  const ports = items(d.ports).map(Number)
  if (!ports.every(isPort)) return say('services.portNumberFrom1')
  const forward: Forward[] = []
  for (const item of items(d.forward)) {
    const [from, to = ports[0]] = item.split(':').map(Number)
    if (to === undefined) return say('services.fillPortServiceListens')
    if (!isPort(from!) || !isPort(to)) return say('services.portNumberFrom1')
    // The same port in and out: visitors reach the app itself, and nobody has to pass them on.
    if (from === to && d.times === 1) continue
    if (ports.includes(from!)) return d.times > 1 ? say('services.portCantBeVisitors', { from }) : say('services.appItselfListensPort', { from })
    forward.push({ from: from!, to })
  }
  if (d.times > 1 && ports.length !== 1) return say('services.onlyAppWithOne')
  const copies = d.copies.filter((p) => !ports.includes(p) && !forward.some((f) => f.from === p)).slice(0, d.times - 1)
  const memory = d.memory.trim() ? Number(d.memory) : null
  if (memory !== null && !(Number.isInteger(memory) && memory > 0)) return say('services.memoryLimitWholeNumber')
  const dir = d.dir.trim().replace(/(.)\/+$/, '$1')
  if (dir && !dir.startsWith('/')) return say('services.folderNeedsFullPath')
  return {
    name, title: title === name ? null : title, runner: d.runner, entry: d.entry.trim().replace(/^\.\//, ''), args, user: d.user, dir: dir || null, ports,
    restart: d.restart, autostart: d.autostart, memory_limit_mb: memory, stop_seconds: d.stopSeconds, forward, env, ...(copies.length > 0 && { copies }),
  }
}

/** True if a running app needs no new start for the change. */
export const sameRun = (a: ServiceConfig, b: ServiceConfig) => {
  const run = ({ title: _, copies: _c, forward: _f, ...rest }: ServiceConfig) => JSON.stringify(Object.entries(rest).sort())
  return run(a) === run(b)
}

export const draftOf = (c: ServiceConfig, balance: Balance = 'turns'): Draft => ({
  times: 1 + (c.copies?.length ?? 0), copies: c.copies ?? [], balance,
  id: c.name, name: titleOf(c), runner: c.runner, entry: c.entry, args: joinWords(c.args), env: writeEnv(c.env ?? {}), ports: c.ports.join(', '),
  forward: (c.forward ?? []).map((f) => (f.to === c.ports[0] ? f.from : `${f.from}:${f.to}`)).join(', '),
  user: c.user, dir: c.dir ?? '', restart: c.restart, autostart: c.autostart, memory: c.memory_limit_mb ? String(c.memory_limit_mb) : '', stopSeconds: c.stop_seconds,
})

/** The four things a service uses, in the order they show everywhere. Null where the device can't tell. */
export const USES = [
  { name: 'CPU', of: (s: Sample) => s.cpu, show: (s: Sample) => percent(s.cpu), atLeast: 5 },
  { name: say('services.memory'), of: (s: Sample) => s.memory, show: (s: Sample) => bytes(s.memory, 1024), atLeast: 1 },
  { name: say('services.network'), of: (s: Sample) => (s.down === null || s.up === null ? null : s.down + s.up), show: (s: Sample) => (s.down === null || s.up === null ? '–' : rate(s.down + s.up)), atLeast: 1000 },
  { name: say('services.disk'), of: (s: Sample) => s.read + s.write, show: (s: Sample) => rate(s.read + s.write), atLeast: 1000 },
] as const
export type Use = (typeof USES)[number]['name']
