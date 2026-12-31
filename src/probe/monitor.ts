/**
 * Turns the readings of src-tauri/src/monitor.rs into what the System Monitor shows. The device sends counters that
 * only go up, so all rates come from two readings and the time between them.
 */
import { say } from '../language'
import { busyWith, readChip, readGpu, readQueues, readScreens, readUsed, type Chip, type Gpu, type Queues } from './graphics'
import { readVolumes, type Volume } from './read'

export interface Port {
  number: number
  protocol: 'tcp' | 'udp'
  address: string
  /** False when only programs on the device itself can reach it. */
  open: boolean
}

export interface Process {
  pid: number
  parent: number
  /** In clock ticks after the device started. Tells apart two processes that got the same number. */
  start: number
  /** Seconds since it started. */
  age: number
  name: string
  command: string
  user: string | null
  state: string
  threads: number
  /** Percent of one core, so 400 at most with four cores. */
  cpu: number
  memory: number
  /** Bytes per second. Null when the device does not let us see it. */
  read: number | null
  write: number | null
  down: number
  up: number
  ports: Port[]
  folder: string | null
  service: { name: string; ofUser: boolean } | null
  container: string | null
  /** "link" keeps the app or SSH connected. "init" and "kernel" can't be ended. */
  kind: 'normal' | 'link' | 'init' | 'kernel'
  /** The latest values, the newest last. */
  past: { cpu: number[]; memory: number[] }
}

export interface Connection {
  key: string
  peer: string
  port: string
  pid: number | null
  down: number
  up: number
}

export interface Sample {
  /** Seconds since the device started. */
  at: number
  cpu: number
  cores: number[]
  temperature: number | null
  /** The speed of the fastest core in MHz. */
  clock: number | null
  /** The GPU: how busy it is in percent, and the speed of its 3D part and its core in MHz. */
  gpu: number | null
  v3d: number | null
  core: number | null
  memory: number
  swap: number
  down: number
  up: number
  read: number
  write: number
}

export interface Rate { name: string; in: number; out: number; totalIn: number; totalOut: number }

export interface Power { weakNow: boolean; slowNow: boolean; weakBefore: boolean; slowBefore: boolean }

export interface Observed {
  samples: Sample[]
  processes: Process[]
  connections: Connection[]
  /** Where the time of all cores went, in percent. */
  split: { programs: number; system: number; waiting: number }
  load: number[]
  /** In MHz, by core. */
  clocks: number[]
  sensors: { name: string; degrees: number }[]
  /** `cache` is in use for speed, but free as soon as a program needs it. */
  memory: { total: number; used: number; cache: number; free: number }
  swap: { total: number; used: number }
  disks: Rate[]
  cards: Rate[]
  volumes: Volume[]
  power: Power | null
  gpu: Gpu
  /** Null until the second reading. */
  chip: Chip | null
  /** Bytes of RAM that Linux may clear for the GPU, the camera and others. */
  sharedMemory: number
  uptime: number
  threads: number
  /** Counters of this reading, for the next one. */
  raw: Raw
}

interface Raw {
  self: number
  ticks: number
  page: number
  uptime: number
  cpu: number[][]
  cpuTicks: Map<string, number>
  disks: Map<string, [number, number]>
  cards: Map<string, [number, number]>
  /** When these two were read, since only some pages need them. 0 for never. */
  ioAt: number
  io: Map<number, [number, number]>
  socketsAt: number
  sockets: Map<string, [number, number]>
  queues: Queues
}

/** Ten minutes, at one reading a second. */
const MAX_SAMPLES = 610
const MAX_PAST = 60

/** The files that `head -v` names, by the part they belong to. */
const FILES: Record<string, string> = { stat: 'cpu', meminfo: 'mem', 'net/dev': 'net', diskstats: 'disk' }

/** Splits a reading into its parts. A part starts with a line "@name" and maybe more words, or with the name of a file. */
function parts(text: string): Map<string, string[]> {
  const found = new Map<string, string[]>()
  let lines: string[] = []
  for (const line of text.split('\n')) {
    const start = /^@([a-z]+)( .*)?$/.exec(line)
    const file = /^==> \/proc\/(\S+) <==$/.exec(line)?.[1]
    if (start) found.set(start[1]!, (lines = start[2] ? [start[2].trim()] : []))
    else if (file) {
      const name = FILES[file] ?? 'procs'
      lines = found.get(name) ?? []
      found.set(name, lines)
    }
    else if (line) lines.push(line)
  }
  return found
}

const numbers = (line: string) => line.trim().split(/\s+/).map(Number)
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

/** "[::]:22" and "0.0.0.0%wlan0:68" into address and port. */
function address(text: string): [string, string] {
  const at = text.lastIndexOf(':')
  return [text.slice(0, at).replace(/^\[|\]$/g, '').replace(/%.*$/, ''), text.slice(at + 1)]
}
const isLocal = (a: string) => a === '::1' || /^(::ffff:)?127\./.test(a)
const pidsIn = (text: string) => [...text.matchAll(/pid=(\d+)/g)].map((m) => Number(m[1]))

const RUNNERS = /^(python[\d.]*|node|nodejs|perl|ruby|php[\d.]*|java|sh|bash|dash|zsh)$/

/** A short name a person would use, such as "python3 server.py". */
export function nameOf(command: string, short: string): string {
  if (!command) return short
  // Programs that set their own title, such as "nginx: worker process".
  if (/^[\w./-]+: /.test(command)) {
    const title = command.replace(/ \(?\/.*$/, '').replace(/:$/, '')
    return title.length > 48 ? `${title.slice(0, 47)}…` : title
  }
  const words = command.split(' ')
  const last = (path: string) => path.slice(path.lastIndexOf('/') + 1)
  const program = last(words[0]!).replace(/^-/, '') || short
  if (!RUNNERS.test(program)) return program
  const script = words[1]
  return script && !script.startsWith('-') ? `${program} ${last(script)}` : program
}

export function serviceOf(cgroup: string): Pick<Process, 'service' | 'container'> {
  const container = /docker[-/]([0-9a-f]{12,64})/.exec(cgroup)?.[1] ?? null
  const names = cgroup.split('/').filter((p) => p.endsWith('.service'))
  const name = names.at(-1) ?? null
  if (!name || name.startsWith('user@')) return { service: null, container }
  return { service: { name, ofUser: names.some((n) => n.startsWith('user@')) }, container }
}

export function readPower(text: string): Power | null {
  const bits = /throttled=0x([0-9a-f]+)/i.exec(text)
  if (!bits) return null
  const n = parseInt(bits[1]!, 16)
  // 0 too little voltage, 1 clock held down, 2 slowed, 3 soft heat limit. From bit 16 on: the same since the start.
  return { weakNow: !!(n & 1), slowNow: !!(n & 0b1110), weakBefore: !!(n & 0x10000), slowBefore: !!(n & 0xe0000) }
}

export function observe(before: Observed | null, text: string): Observed {
  const part = parts(text)
  const lines = (name: string) => part.get(name) ?? []
  const [self = before?.raw.self ?? 0, ticks = before?.raw.ticks ?? 100, page = before?.raw.page ?? 4096] = part.has('start') ? numbers(lines('start')[0]!) : []
  const uptime = Number(lines('time')[0]?.split(' ')[0]) || 0
  // After a break, or when the device started again, the old counters mean nothing.
  const passed = before ? uptime - before.raw.uptime : 0
  const old = before && passed > 0 && passed < 60 ? before : null
  const over = (seconds: number) => (now: number, then: number | undefined) => (old && seconds > 0 && then !== undefined ? Math.max(0, now - then) / seconds : 0)
  const perSecond = over(passed)
  // These two do not come with each reading. Until they do, the last ones count.
  const [hasIo, hasSockets] = [part.has('io'), part.has('sockets')]
  const ioPerSecond = over(old?.raw.ioAt ? uptime - old.raw.ioAt : 0)
  const socketsPerSecond = over(old?.raw.socketsAt ? uptime - old.raw.socketsAt : 0)

  // ---- processor
  const cpu = lines('cpu').filter((l) => l.startsWith('cpu')).map((l) => numbers(l.replace(/^cpu\S*/, '')).slice(0, 8))
  const busy = cpu.map((now, i) => {
    const then = old?.raw.cpu[i]
    const change = then ? now.map((n, k) => Math.max(0, n - then[k]!)) : now
    const total = sum(change) || 1
    const [user = 0, nice = 0, system = 0, idle = 0, waiting = 0, irq = 0, soft = 0] = change
    const share = (n: number) => (n / total) * 100
    return { all: 100 - share(idle + waiting), programs: share(user + nice), system: share(system + irq + soft), waiting: share(waiting) }
  })

  // ---- memory
  const mem = new Map(lines('mem').map((l) => [l.slice(0, l.indexOf(':')), (parseInt(l.slice(l.indexOf(':') + 1)) || 0) * 1024]))
  const total = mem.get('MemTotal') ?? 0
  const free = mem.get('MemFree') ?? 0
  const available = mem.get('MemAvailable') ?? free
  const memory = { total, used: total - available, cache: Math.max(0, available - free), free: Math.min(free, available) }
  const swap = { total: mem.get('SwapTotal') ?? 0, used: (mem.get('SwapTotal') ?? 0) - (mem.get('SwapFree') ?? 0) }

  // ---- disks and network cards
  const disks = new Map<string, [number, number]>()
  for (const l of lines('disk')) {
    const f = l.trim().split(/\s+/)
    if (/^(mmcblk\d+|sd[a-z]+|vd[a-z]+|hd[a-z]+|nvme\d+n\d+)$/.test(f[2] ?? '')) disks.set(f[2]!, [Number(f[5]) * 512, Number(f[9]) * 512])
  }
  const cards = new Map<string, [number, number]>()
  for (const l of lines('net')) {
    const m = /^\s*(\S+?):\s*(.*)$/.exec(l)
    if (!m || m[1] === 'lo') continue
    const f = numbers(m[2]!)
    cards.set(m[1]!, [f[0]!, f[8]!])
  }
  const rates = (now: Map<string, [number, number]>, then?: Map<string, [number, number]>): Rate[] =>
    [...now].map(([name, [a, b]]) => ({ name, in: perSecond(a, then?.get(name)?.[0]), out: perSecond(b, then?.get(name)?.[1]), totalIn: a, totalOut: b }))
  const diskRates = rates(disks, old?.raw.disks)
  const real = (name: string) => /^(eth|en|wl|usb|ww)/.test(name)
  const cardRates = rates(cards, old?.raw.cards).filter((c) => real(c.name) || c.totalIn + c.totalOut > 0)
  // Bridges and tunnels carry the same bytes a second time, so only real cards count.
  const counted = cardRates.some((c) => real(c.name)) ? cardRates.filter((c) => real(c.name)) : cardRates

  // ---- connections
  const sockets = new Map<string, [number, number]>()
  const connections: Connection[] = []
  const traffic = new Map<number, [number, number]>()
  const socketLines = lines('sockets')
  socketLines.forEach((l, i) => {
    if (/^\s/.test(l)) return
    const f = l.trim().split(/\s+/)
    const about = /^\s/.test(socketLines[i + 1] ?? '') ? socketLines[i + 1]! : ''
    if (f.length < 5) return
    const [host, port] = address(f[4]!)
    if (isLocal(host)) return
    const key = `${f[3]} ${f[4]}`
    const got = Number(/bytes_received:(\d+)/.exec(about)?.[1] ?? 0)
    const sent = Number(/bytes_(?:sent|acked):(\d+)/.exec(about)?.[1] ?? 0)
    sockets.set(key, [got, sent])
    // One that is new since the last reading moved all its bytes since then.
    const then = old ? (old.raw.sockets.get(key) ?? [0, 0]) : undefined
    const down = socketsPerSecond(got, then?.[0])
    const up = socketsPerSecond(sent, then?.[1])
    // Parent and child often share a connection. The child does the work, and it has the higher number.
    const pids = pidsIn(l)
    const pid = pids.length ? Math.max(...pids) : null
    if (pid !== null) {
      const so = traffic.get(pid) ?? [0, 0]
      traffic.set(pid, [so[0] + down, so[1] + up])
    }
    connections.push({ key, peer: host.replace(/^::ffff:/, ''), port: address(f[3]!)[1] + ' to ' + port, pid, down, up })
  })

  // ---- processes
  const io = new Map<number, [number, number]>()
  for (const l of lines('io')) {
    const m = /^\/proc\/(\d+)\/io:(read|write)_bytes: (\d+)/.exec(l)
    if (!m) continue
    const pair = io.get(Number(m[1])) ?? [0, 0]
    pair[m[2] === 'read' ? 0 : 1] = Number(m[3])
    io.set(Number(m[1]), pair)
  }
  const names = new Map<number, { user: string; command: string }>()
  for (const l of lines('names')) {
    const m = /^\s*(\d+) (\S+) *(.*)$/.exec(l)
    if (m) names.set(Number(m[1]), { user: m[2]!, command: m[3]!.trim() })
  }
  const ports = new Map<number, Port[]>()
  for (const l of lines('ports')) {
    const f = l.trim().split(/\s+/)
    if (f.length < 5) continue
    const [host, port] = address(f[4]!)
    for (const pid of new Set(pidsIn(l))) {
      const own = ports.get(pid) ?? []
      const same = own.find((p) => p.number === Number(port) && p.protocol === f[0])
      // The same port on IPv4 and IPv6 is one port to a person.
      if (same) same.open ||= !isLocal(host)
      else own.push({ number: Number(port), protocol: f[0] as Port['protocol'], address: host, open: !isLocal(host) })
      ports.set(pid, own)
    }
  }
  const tail = (name: string, pattern: RegExp) =>
    new Map(lines(name).flatMap((l) => { const m = pattern.exec(l); return m ? [[Number(m[1]), m[2]!] as const] : [] }))
  const folders = tail('places', /^\/proc\/(\d+) (.*)$/)
  const units = tail('units', /^\/proc\/(\d+)\/cgroup:\d+:[^:]*:(.*)$/)

  const oldOnes = new Map(old?.processes.map((p) => [p.pid, p]))
  const cpuTicks = new Map<string, number>()
  const all: Process[] = []
  for (const l of lines('procs')) {
    // The name stands in brackets and may hold spaces and brackets itself.
    const open = l.indexOf('(')
    const close = l.lastIndexOf(')')
    if (open < 0 || close < 0) continue
    const pid = Number(l.slice(0, open))
    const f = l.slice(close + 2).split(' ')
    const [parent, spent, start] = [Number(f[1]), Number(f[11]) + Number(f[12]), Number(f[19])]
    const key = `${pid}:${start}`
    cpuTicks.set(key, spent)
    const same = oldOnes.get(pid)
    const was = same?.start === start ? same : undefined
    const short = l.slice(open + 1, close)
    const said = names.get(pid)
    const command = said?.command.startsWith('[') ? '' : (said?.command ?? was?.command ?? '')
    const kernel = pid === 2 || parent === 2
    const spentBefore = was ? old!.raw.cpuTicks.get(key) : 0
    const load = old ? (perSecond(spent, spentBefore) / ticks) * 100 : 0
    const moved = io.get(pid)
    const movedBefore = was ? old?.raw.io.get(pid) : undefined
    const net = traffic.get(pid)
    const size = Number(f[21]) * page
    all.push({
      pid, parent, start, age: Math.max(0, uptime - start / ticks),
      name: kernel ? short : nameOf(command, short), command: command || short,
      user: said?.user ?? was?.user ?? null, state: f[0]!, threads: Number(f[17]),
      cpu: load, memory: size,
      ...(hasIo ? { read: moved ? ioPerSecond(moved[0], movedBefore?.[0]) : null, write: moved ? ioPerSecond(moved[1], movedBefore?.[1]) : null } : { read: was?.read ?? null, write: was?.write ?? null }),
      ...(hasSockets ? { down: net?.[0] ?? 0, up: net?.[1] ?? 0 } : { down: was?.down ?? 0, up: was?.up ?? 0 }),
      ports: (part.has('ports') ? ports.get(pid) : was?.ports)?.toSorted((a, b) => a.number - b.number) ?? [],
      folder: (part.has('places') ? folders.get(pid) : was?.folder) || null,
      ...(units.has(pid) ? serviceOf(units.get(pid)!) : { service: was?.service ?? null, container: was?.container ?? null }),
      kind: pid === 1 ? 'init' : kernel ? 'kernel' : 'normal',
      past: { cpu: [...(was?.past.cpu ?? []), load].slice(-MAX_PAST), memory: [...(was?.past.memory ?? []), size].slice(-MAX_PAST) },
    })
  }
  const byPid = new Map(all.map((p) => [p.pid, p]))
  for (let p = byPid.get(self); p && p.pid > 1; p = byPid.get(p.parent)) p.kind = 'link'
  // The helpers of the reading script are gone by the time you see them.
  const processes = all.filter((p) => p.parent !== self)

  const sensors = lines('temp').map((l) => {
    const said = /^temp=([\d.]+)/.exec(l) // from vcgencmd, when the kernel has no sensor file
    if (said) return { name: 'cpu', degrees: Number(said[1]) }
    const [value = '', ...name] = l.split(' ')
    return { name: name.join(' ').replace(/[-_]thermal$/, ''), degrees: Number(value) / 1000 }
  })
  const heat = sensors.find((s) => /cpu|soc|pkg/.test(s.name)) ?? sensors[0]
  const clocks = lines('clock').map(numbers).sort((a, b) => a[0]! - b[0]!).map((c) => c[1]! / 1000)
  const queues = readQueues(lines('gpustats'))
  const said = readGpu(lines('gpu'))
  const gpu: Gpu = {
    // Most pages get only the speed of the 3D part.
    clocks: { ...before?.gpu.clocks, ...said.clocks }, volts: said.volts ?? before?.gpu.volts ?? null,
    ...busyWith(queues, old?.raw.queues),
    used: part.has('pictures') ? readUsed(lines('pictures')) : (before?.gpu.used ?? null),
    screens: part.has('screens') ? readScreens(lines('screens')) : (before?.gpu.screens ?? []),
  }
  const sample: Sample = {
    clock: clocks.length ? Math.max(...clocks) : null, gpu: gpu.busy, v3d: gpu.clocks.v3d ?? null, core: gpu.clocks.core ?? null,
    at: uptime, cpu: busy[0]?.all ?? 0, cores: busy.slice(1).map((b) => b.all), temperature: heat?.degrees ?? null,
    memory: memory.used, swap: swap.used,
    down: sum(counted.map((c) => c.in)), up: sum(counted.map((c) => c.out)), read: sum(diskRates.map((d) => d.in)), write: sum(diskRates.map((d) => d.out)),
  }
  return {
    // The first reading has nothing to compare with, so it makes no point in the charts.
    samples: old ? [...old.samples, sample].slice(-MAX_SAMPLES) : [],
    processes, connections: hasSockets ? connections.sort((a, b) => b.down + b.up - a.down - a.up) : (old?.connections ?? []),
    split: busy[0] ?? { programs: 0, system: 0, waiting: 0 },
    load: numbers(lines('load')[0] ?? '').slice(0, 3),
    clocks, gpu, chip: part.has('chip') ? readChip(lines('chip')) : (before?.chip ?? null), sharedMemory: mem.get('CmaTotal') ?? 0,
    sensors, memory, swap, disks: diskRates, cards: cardRates,
    volumes: part.has('df') ? readVolumes(lines('df').join('\n')) : (before?.volumes ?? []),
    power: part.has('power') ? readPower(lines('power').join('')) : (before?.power ?? null),
    uptime, threads: sum(processes.map((p) => p.threads)),
    raw: {
      self, ticks, page, uptime, cpu, cpuTicks, disks, cards, queues,
      ...(hasIo || !old ? { io, ioAt: hasIo ? uptime : 0 } : { io: old.raw.io, ioAt: old.raw.ioAt }),
      ...(hasSockets || !old ? { sockets, socketsAt: hasSockets ? uptime : 0 } : { sockets: old.raw.sockets, socketsAt: old.raw.socketsAt }),
    },
  }
}

// ---- one process

export interface Details {
  program: string | null
  folder: string | null
  args: string[]
  memoryPeak: number | null
  swap: number | null
  read: number | null
  written: number | null
  files: string[]
  connections: string[]
  /** Files it writes its output or its log to. */
  logs: string[]
}

export function readDetails(text: string): Details {
  const part = parts(text)
  const lines = (name: string) => part.get(name) ?? []
  const value = (name: string, key: string, unit = 1) => {
    const l = lines(name).find((x) => x.startsWith(`${key}:`))
    return l ? parseInt(l.slice(key.length + 1)) * unit : null
  }
  const files = lines('files').map((l) => ({ number: Number(l.slice(0, l.indexOf(' '))), path: l.slice(l.indexOf(' ') + 1) }))
  const isLog = (f: { number: number; path: string }) => f.number === 1 || f.number === 2 || /\.(log|out|err)$|^\/var\/log\//.test(f.path)
  const real = files.filter((f) => !f.path.endsWith(' (deleted)') && !f.path.startsWith('/proc/') && !f.path.startsWith('/sys/'))
  return {
    program: lines('exe')[0] ?? null, folder: lines('cwd')[0] ?? null, args: lines('args'),
    memoryPeak: value('status', 'VmHWM', 1024), swap: value('status', 'VmSwap', 1024),
    read: value('io', 'read_bytes'), written: value('io', 'write_bytes'),
    files: [...new Set(real.map((f) => f.path))].sort(),
    connections: lines('links').map((l) => l.trim().split(/\s+/)).filter((f) => f[1] !== 'LISTEN' && f[1] !== 'UNCONN' && f.length > 5).map((f) => say('monitor.to', { name: f[4], name2: f[5] })),
    logs: [...new Set(real.filter(isLog).map((f) => f.path))].filter((p) => !p.startsWith('/dev/') && !p.startsWith('/var/log/journal/')),
  }
}

export interface LogSource { kind: 'unit' | 'user-unit' | 'process' | 'container' | 'file'; name: string; label: string }

/** Where this process may have written something, the best guess first. */
export function logSources(p: Process, details: Details | null): LogSource[] {
  return [
    ...(p.container ? [{ kind: 'container' as const, name: p.container, label: say('monitor.container', { value: p.container.slice(0, 12) }) }] : []),
    ...(details?.logs ?? []).map((path) => ({ kind: 'file' as const, name: path, label: path })),
    ...(p.service ? [{ kind: p.service.ofUser ? ('user-unit' as const) : ('unit' as const), name: p.service.name, label: say('monitor.journalOf', { name: p.service.name }) }] : []),
    { kind: 'process', name: String(p.pid), label: say('monitor.journalOnlyProcess') },
  ]
}
