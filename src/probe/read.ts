import { say } from '../language'
import { shortName } from './command'
import { describeSchedule, nextRun, parseCrontab } from './cron'
import type { There } from '../apps'
import { splitSections, type Section } from './sections'
import { readThere } from './there'

export interface NetworkCard {
  name: string
  kind: 'wifi' | 'cable' | 'other'
  up: boolean
  mac: string | null
  ipv4: string[]
  ipv6: string[]
}

export interface Volume {
  mount: string
  source: string
  type: string
  size: number
  used: number
  free: number
}

export type DiskKind = 'card' | 'usb' | 'nvme' | 'ssd' | 'hdd' | 'disk'

export interface Part {
  name: string
  /** The name somebody gave it, such as "bootfs". */
  label: string | null
  size: number
  type: string | null
  mount: string | null
}

export interface Disk {
  name: string
  kind: DiskKind
  /** What it is, in words, such as "Memory card". */
  label: string
  /** Its maker and model, as far as it says. */
  model: string | null
  /** Month and year it was made, such as "03/2023". Only memory cards say this. */
  made: string | null
  readOnly: boolean
  size: number
  parts: Part[]
}

export type JobGroup = 'mine' | 'others' | 'system' | 'timers'

export interface Job {
  id: string
  group: JobGroup
  /** The name somebody gave it, or a short word for what it starts. */
  title: string
  name?: string | null
  /** What cron runs. Timers have none. */
  command?: string
  when: string
  user: string | null
  /** Where it is set, such as /etc/crontab. */
  source: string
  line: string | null
  scripts: string[]
  /** The cron schedule, or null for a system timer. */
  schedule: string | null
  /** Next run when the device was read, in milliseconds since 1970. Null when there is none. */
  next: number | null
  /** Missing in copies saved by older versions of the app. */
  paused?: boolean
}

export interface DeviceInfo {
  host: string
  user: string
  /** Null in copies saved by older versions of the app. */
  home: string | null
  model: string | null
  os: string
  kernel: string
  cores: number | null
  /** Bytes. */
  memory: { total: number; available: number } | null
  swap: { total: number; free: number } | null
  /** Degrees Celsius. */
  temperature: number | null
  load: number[]
  /** Milliseconds since 1970, by the device's clock. */
  bootedAt: number | null
  clock: { now: number; offsetMinutes: number; zone: string | null }
  network: { cards: NetworkCard[]; router: string | null; dns: string[]; wifi: { name: string; signal: number } | null } | null
  volumes: Volume[]
  disks: Disk[]
  jobs: Job[]
  /** False when the device would not let this user read other users' crontabs. */
  sawOtherUsers: boolean
  sawTimers: boolean
  /** What it has from the Store. Null in copies saved by older versions of the app. */
  there: There | null
}

type Json = any // what `ip`, `lsblk` and `systemctl` print. Every use below allows for missing fields.

function json(text: string): Json {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export function readDevice(text: string): DeviceInfo {
  const sections = splitSections(text)
  const body = (name: string) => sections.find((s) => s.name === name)?.body ?? ''
  const clock = readClock(body('clock'), body('timezone'))
  const uptime = parseFloat(body('uptime'))
  const memory = keyValues(body('meminfo'), ':')
  const kb = (key: string) => (parseInt(memory[key] ?? '', 10) || 0) * 1024
  // The kernel gives thousandths (44546), vcgencmd gives temp=44.5'C.
  const heat = /^(temp=)?([\d.]+)/.exec(body('temperature'))
  const timers = json(body('timers'))
  return {
    host: body('hostname') || 'device',
    user: body('user'),
    home: body('home') || null,
    model: body('model') || null,
    os: unquote(keyValues(body('os'), '=')['PRETTY_NAME'] ?? 'Linux'),
    kernel: body('uname'),
    cores: parseInt(body('cpu'), 10) || null,
    memory: kb('MemTotal') ? { total: kb('MemTotal'), available: kb('MemAvailable') } : null,
    swap: kb('SwapTotal') ? { total: kb('SwapTotal'), free: kb('SwapFree') } : null,
    temperature: heat ? Number(heat[2]) / (heat[1] ? 1 : 1000) : null,
    load: body('loadavg').split(' ').slice(0, 3).map(Number).filter(Number.isFinite),
    bootedAt: Number.isNaN(uptime) ? null : clock.now - uptime * 1000,
    clock,
    network: readNetwork(body('addr'), body('route'), body('dns'), body('wifi')),
    volumes: readVolumes(body('df')),
    disks: readDisks(body('lsblk'), body('cards')),
    there: sections.some((s) => s.name === 'apps') ? readThere(body('apps')) : null,
    jobs: byNextRun([...readCron(sections, clock, body('user')), ...readTimers(timers)]),
    sawOtherUsers: body('cron-others') === 'allowed',
    sawTimers: Array.isArray(timers),
  }
}

export const byNextRun = (jobs: Job[]) =>
  jobs.toSorted((a, b) => (a.next ?? Infinity) - (b.next ?? Infinity) || a.title.localeCompare(b.title))

/** Moves cron jobs on to their next run after `now`, so a window left open stays right. */
export const jobsAt = (info: DeviceInfo, now: number) =>
  byNextRun(info.jobs.map((job) => (job.schedule && job.next !== null && job.next <= now ? { ...job, next: runAfter(job.schedule, now, info.clock) } : job)))

function runAfter(schedule: string, now: number, clock: DeviceInfo['clock']): number | null {
  const offset = clock.offsetMinutes * 60_000
  const next = nextRun(schedule, now + offset)
  return next === null ? null : next - offset
}

const unquote = (s: string) => s.replace(/^(["'])(.*)\1$/, '$2')

function keyValues(text: string, separator: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const at = line.indexOf(separator)
    if (at > 0) out[line.slice(0, at).trim()] = line.slice(at + 1).trim()
  }
  return out
}

function readClock(text: string, zone: string): DeviceInfo['clock'] {
  const [seconds, offset = '+0000'] = text.split(' ')
  const sign = offset.startsWith('-') ? -1 : 1
  return {
    now: Number(seconds) * 1000 || Date.now(),
    offsetMinutes: sign * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(3, 5))) || 0,
    zone: zone.replace(/^.*\/zoneinfo\//, '') || null,
  }
}

function readNetwork(addr: string, route: string, dns: string, wifi: string): DeviceInfo['network'] {
  const cards = json(addr)
  if (!Array.isArray(cards)) return null
  const routes = json(route)
  // nmcli prints yes:<signal>:<name>, with \: for a colon in the name.
  const connected = /^yes:(\d+):(.*)$/m.exec(wifi)
  return {
    cards: cards
      .filter((c) => c.link_type !== 'loopback')
      .map((c): NetworkCard => {
        const name = String(c.ifname ?? '?')
        const addresses: Json[] = c.addr_info ?? []
        const list = (family: string) => addresses.filter((a) => a.family === family).map((a) => String(a.local))
        return {
          name,
          kind: /^wl/.test(name) ? 'wifi' : /^(eth|en)/.test(name) ? 'cable' : 'other',
          up: c.operstate === 'UP' || (c.operstate === 'UNKNOWN' && addresses.length > 0),
          mac: c.link_type === 'ether' ? (c.address ?? null) : null,
          ipv4: list('inet'),
          ipv6: list('inet6'),
        }
      })
      .filter((c) => c.kind !== 'other' || c.ipv4.length + c.ipv6.length > 0),
    router: (Array.isArray(routes) && routes.find((r) => r.dst === 'default')?.gateway) || null,
    dns: [...new Set(dns.split('\n').map((l) => l.split(/\s+/)[1] ?? '').filter(Boolean))],
    wifi: connected ? { signal: Number(connected[1]), name: connected[2]!.replace(/\\(.)/g, '$1') } : null,
  }
}

export function readVolumes(df: string): Volume[] {
  const seen = new Set<string>()
  const volumes: Volume[] = []
  for (const line of df.split('\n').slice(1)) {
    const match = /^(.+?)\s+(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+\S+\s+(\/.*)$/.exec(line)
    if (!match) continue
    const [, source = '', type = '', size, used, free, mount = ''] = match
    // Leave out memory-backed folders, snap images and single files mounted into containers.
    const real = mount === '/' || (source.startsWith('/dev/') && !source.startsWith('/dev/loop') && !mount.startsWith('/etc/'))
    if (!real || seen.has(source)) continue
    seen.add(source)
    volumes.push({ mount, source, type, size: Number(size) * 1024, used: Number(used) * 1024, free: Number(free) * 1024 })
  }
  return volumes
}

const KINDS: Record<DiskKind, string> = { card: say('read.memoryCard'), usb: say('read.usbDrive'), nvme: say('read.nvmeDrive'), ssd: say('read.solidStateDrive'), hdd: say('read.hardDisk'), disk: say('read.disk') }
/** The makers of memory cards, by the number they put on them. */
const MAKERS: Record<string, string> = { '0x000001': 'Panasonic', '0x000002': 'Toshiba', '0x000003': 'SanDisk', '0x00001b': 'Samsung', '0x000027': 'Phison', '0x000028': 'Lexar', '0x000041': 'Kingston', '0x000074': 'Transcend', '0x00009f': 'Kingston', '0x0000ad': 'Longsys' }

/** A part may hold a locked or joined disk, and only that one is mounted. */
function mountOf(p: Json): string | null {
  if (p.mountpoint) return String(p.mountpoint)
  for (const c of p.children ?? []) {
    const mount = mountOf(c)
    if (mount) return mount
  }
  return null
}

export function readDisks(lsblk: string, cards: string): Disk[] {
  const devices: Json[] = json(lsblk)?.blockdevices ?? []
  const cardOf = (name: string) => {
    const [, type, made, maker, ...words] = cards.split('\n').map((l) => l.split(' ')).find((l) => l[0] === name) ?? []
    return type ? { made: made || null, model: [MAKERS[maker ?? ''], words.join(' ').trim()].filter(Boolean).join(' ') || null, fixed: type === 'MMC' } : null
  }
  return devices
    .filter((d) => d.type === 'disk' && Number(d.size) > 0 && !/^(zram|ram|nbd)/.test(d.name) && !/boot\d$/.test(d.name))
    .map((d): Disk => {
      const name = String(d.name)
      const card = cardOf(name)
      // Older versions of lsblk write "1" where newer ones write true.
      const yes = (v: Json) => v === true || v === '1' || v === 1
      const usb = d.tran === 'usb'
      const flash = d.rota === undefined ? null : !yes(d.rota) || /ssd/i.test(d.model ?? '')
      const kind: DiskKind = /^mmcblk/.test(name) ? 'card' : /^nvme/.test(name) ? 'nvme' : usb && yes(d.rm) ? 'usb'
        : !usb && d.tran !== 'sata' && d.tran !== 'ata' ? 'disk'
        // Many USB boxes say that the disk inside turns, even if it does not.
        : flash ? 'ssd' : usb || flash === null ? 'disk' : 'hdd'
      return {
        name, kind,
        label: card?.fixed ? say('read.builtMemory') : usb && kind === 'disk' ? say('read.usbDisk') : KINDS[kind],
        model: card?.model ?? ([d.vendor, d.model].map((w) => String(w ?? '').trim()).filter(Boolean).join(' ') || null),
        made: card?.made ?? null,
        readOnly: yes(d.ro),
        size: Number(d.size),
        parts: (d.children ?? []).map((p: Json): Part => ({ name: String(p.name), label: p.label ?? null, size: Number(p.size), type: p.fstype ?? null, mount: mountOf(p) })),
      }
    })
}

function readCron(sections: Section[], clock: DeviceInfo['clock'], me: string): Job[] {
  const jobs: Job[] = []
  const scripts = (sections.find((s) => s.name === 'cron-scripts')?.body ?? '')
    .split('\n')
    .map((l) => /^(\w+) (.+)$/.exec(l))
    .flatMap((m) => (m ? [{ period: m[1]!, path: m[2]! }] : []))

  const add = (text: string, group: JobGroup, source: string, owner: string | null) => {
    for (const cron of parseCrontab(text, owner === null)) {
      const folder = /run-parts\b.*\/etc\/cron\.(hourly|daily|weekly|monthly)\b/.exec(cron.command)?.[1]
      const inFolder = folder ? scripts.filter((s) => s.period === folder).map((s) => s.path) : []
      if (folder && inFolder.length === 0) continue // an empty folder runs nothing
      jobs.push({
        id: `${source}:${jobs.length}`,
        group,
        title: folder ? say(`read.${folder as 'hourly' | 'daily' | 'weekly' | 'monthly'}`) : cron.name ?? shortName(cron.command),
        name: cron.name,
        command: cron.command,
        when: describeSchedule(cron.schedule),
        user: cron.user ?? owner,
        source,
        line: cron.line,
        scripts: inFolder,
        schedule: cron.schedule,
        next: cron.paused ? null : runAfter(cron.schedule, clock.now, clock),
        paused: cron.paused,
      })
    }
  }
  for (const s of sections) {
    if (s.name === 'cron-user') add(s.body, 'mine', say('read.crontabOf', { me }), me)
    if (s.name === 'cron-of') add(s.body, 'others', say('read.crontabOf2', { detail: s.detail }), s.detail)
    if (s.name === 'cron-system') add(s.body, 'system', '/etc/crontab', null)
    if (s.name === 'cron-file') add(s.body, 'system', s.detail, null)
  }
  return jobs
}

function readTimers(timers: Json): Job[] {
  if (!Array.isArray(timers)) return []
  return timers.map((t) => ({
    id: `timer:${t.unit}`,
    group: 'timers' as const,
    title: String(t.unit).replace(/\.timer$/, ''),
    when: t.next ? say('read.setBySystemTimer') : say('read.timerWithNoNext'),
    user: null,
    source: String(t.unit),
    line: `starts ${t.activates}`,
    scripts: [],
    schedule: null,
    next: t.next ? t.next / 1000 : null,
  }))
}
