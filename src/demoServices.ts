/** A made-up Stoker for the browser demo. ?stoker starts with it on the device, and three services in it. */
import type { Backend, SshError, StokerState } from './backend'
import type { DemoApp } from './demoFirewall'
import { demoFlue, type DemoFlue } from './demoFlue'
import { FLUE } from './probe/flue'
import { APPS_FOLDER, folderOf, sameRun, type PortUse, type Service, type ServiceConfig } from './probe/services'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const failWith = (kind: SshError['kind'], message: string) => Promise.reject({ kind, message } satisfies SshError)
const stamp = () => new Date().toISOString().slice(0, 19).replace('T', ' ')

interface Fake { config: ServiceConfig; active: ServiceConfig; phase: Service['phase']; pid: number | null; since: number; restarts: number; message: string | null; cpu: number; log: string[]; used: { cpu: number; memory: number; read: number; write: number; down: number; up: number } }

/** `makeFolder` puts a folder on the made-up disk. */
export function demoServices(mayBeRoot: () => boolean, makeFolder: (path: string, owner: string) => void, stopped: (upload: number) => boolean): Pick<Backend, 'stokerState' | 'stokerUninstall' | 'stokerCall' | 'stokerWatch' | 'stokerLogs' | 'chooseFiles' | 'lookAtFiles' | 'folderSize' | 'openWeb'> & DemoFlue & { /** What the Store brought. */ take(name: string, version: string, http: number, https: number): Promise<void>; stopServiceWatch(watch: number): void; apps(): DemoApp[] } {
  const query = new URLSearchParams(location.search)
  const stoker: StokerState = { machine: 'armv6l', version: query.has('stoker') ? (query.get('stoker') === 'old' ? '0.1.0' : '0.2.2') : null, running: query.has('stoker'), problem: null }
  const withFlue = query.has('flue') && query.get('flue') !== 'busy'
  const services = new Map<string, Fake>()
  const stops = new Map<number, () => void>()
  let nextPid = 4200
  const base: Omit<ServiceConfig, 'name' | 'runner' | 'entry'> = { args: [], user: 'pi', ports: [], restart: 'always', autostart: true, stop_seconds: 10 }
  const add = (config: ServiceConfig, part: Partial<Fake>) => services.set(config.name, { config, active: config, phase: 'stopped', pid: null, since: Date.now(), restarts: 0, message: null, cpu: 0, log: [], used: { cpu: 0, memory: config.runner === 'node' ? 46e6 : 3.1e6, read: 0, write: 0, down: 0, up: 0 }, ...part })
  if (stoker.version) {
    add({ ...base, name: 'water-plants', title: 'Water the plants 🌱', runner: 'node', entry: 'server.js', args: ['--every', '6 h'], ports: [3000], ...(withFlue ? { copies: Array.from({ length: Number(new URLSearchParams(location.search).get('copies') ?? 3) - 1 }, (_, i) => 3001 + i) } : { forward: [{ from: 80, to: 3000 }] }), env: { NODE_ENV: 'production' } }, { phase: 'running', pid: 4101, since: Date.now() - 93 * 3600_000, cpu: 6.4, log: [`${stamp()} [stoker] Started as process 4101`, `${stamp()} Listening on 3000`] })
    add({ ...base, name: 'door-bell', runner: 'program', entry: 'door-bell', user: 'anna', ports: [9001] }, { phase: 'running', pid: 4102, since: Date.now() - 25 * 60_000, restarts: 3, cpu: 1.1, log: [`${stamp()} [stoker] Started as process 4102`, `${stamp()} warning: no camera found, going on without`] })
    add({ ...base, name: 'photo-frame', runner: 'node', entry: 'index.js' }, { phase: 'waiting', restarts: 4, message: 'It ended with code 1', log: [`${stamp()} [stoker] Started as process 4150`, `${stamp()} Error: Cannot find module 'sharp'`, `${stamp()} [stoker] It ended with code 1`] })
  }
  /** Copies start again one after the other, so that there is always one that answers. */
  const GAP = 1600
  /** Each copy has a rhythm of its own. */
  const shares = (f: Fake, i: number) => {
    const n = 1 + f.config.copies!.length
    const of = (all: number, much: number) => (all * (1 + 0.35 * Math.cos(i * 2))) / n + much * (1 + Math.sin(Date.now() / 6500 + i * 2.1))
    return { cpu_ms: of(f.used.cpu, 120), disk_read: of(f.used.read, 0), disk_write: of(f.used.write, 9000), net_in: of(f.used.down, 9000), net_out: of(f.used.up, 30_000) }
  }
  const copiesOf = (f: Fake): Service['copies'] => f.config.copies?.length ? [f.config.ports[0]!, ...f.config.copies].map((port, i) => {
    const up = f.pid !== null && Date.now() > f.since + i * GAP
    return { port, phase: f.pid === null ? f.phase : up ? 'running' : 'waiting', pid: up ? f.pid! + i * 7 : null, uptime_s: up ? Math.floor((Date.now() - f.since - i * GAP) / 1000) : null, retry_in_s: null, restarts: i === 0 ? f.restarts : 0, message: null, memory: up ? f.used.memory * (1 - i * 0.04) : 0, ...shares(f, i) }
  }) : undefined
  const status = (f: Fake, as: string): Service => ({
    name: f.config.name, title: f.config.title, user: f.config.user, runner: f.config.runner, phase: f.phase, pid: f.pid, uptime_s: f.pid ? Math.floor((Date.now() - f.since) / 1000) : null,
    retry_in_s: f.phase === 'waiting' ? 8 : null, restarts: f.restarts, message: f.message, ports: f.config.ports, forward: f.config.forward ?? [], autostart: f.config.autostart,
    copies: copiesOf(f),
    memory: (f.pid ? f.used.memory : 0) * (1 + (f.config.copies?.length ?? 0)), cpu_ms: f.used.cpu, disk_read: f.used.read, disk_write: f.used.write, net_in: f.used.down, net_out: f.used.up, dir: folderOf(f.config),
    changed: f.pid !== null && f.active !== f.config, mine: as === 'root' || as === f.config.user,
  })
  const say = (f: Fake, text: string) => f.log.push(`${stamp()} ${text}`)
  const end = (f: Fake) => Object.assign(f, { phase: 'stopped', pid: null, message: null })
  function start(f: Fake) {
    f.active = f.config
    // "fail" as an argument shows what a service that does not start looks like.
    if (f.config.args.includes('fail')) {
      say(f, 'Error: listen EADDRINUSE: address already in use'); say(f, '[stoker] It ended with code 1')
      return Object.assign(f, { phase: 'waiting', pid: null, message: 'It ended with code 1', restarts: f.restarts + 1 })
    }
    Object.assign(f, { phase: 'running', pid: nextPid++, since: Date.now(), message: null, cpu: 4 })
    say(f, `[stoker] Started as process ${f.pid}`)
    if (f.config.ports[0]) say(f, `Listening on ${f.config.ports[0]}`)
  }
  /** Moves the counters on, with a rush now and then. */
  setInterval(() => {
    for (const f of services.values()) {
      if (!f.pid) continue
      const rush = 1 + 5 * Math.max(0, Math.sin(Date.now() / 7000 + f.pid)) ** 6 + Math.random() * 0.6
      f.used.cpu += f.cpu * 5 * rush
      f.used.memory = Math.max(2e6, f.used.memory + (Math.random() - 0.48) * f.used.memory * 0.012)
      f.used.down += f.cpu * 700 * rush; f.used.up += f.cpu * 2600 * rush
      if (Math.random() < 0.3) f.used.write += f.cpu * 4000 * rush
    }
  }, 500)
  const listens = (f: Fake) => [...f.config.ports, ...(f.config.copies ?? []), ...(f.config.forward ?? []).map((x) => x.from)]
  const flue = demoFlue({
    mayBeRoot, hasStoker: () => !!stoker.version,
    answers: (port) => [...services.values()].some((f) => copiesOf(f)?.some((c) => c.port === port && c.phase === 'running') ?? (f.pid !== null && f.config.ports.includes(port))),
    holder: (port) => [...services.values()].find((f) => f.config.name !== FLUE && listens(f).includes(port))?.config.name ?? null,
    add: () => add({ ...base, name: FLUE, title: 'Flue', runner: 'program', entry: 'flue', args: ['serve'], user: 'flue' }, { phase: 'running', pid: nextPid++, cpu: 0.4, log: [`${stamp()} [stoker] Started as process ${nextPid - 1}`, `${stamp()} Flue 0.1.0 is ready`] }),
    remove: () => services.delete(FLUE),
    makeFolder, stopped: (upload) => () => stopped(upload),
  })
  const root = (as: string | null) => (as === 'root' && !mayBeRoot() ? failWith('needsPassword', 'The device asks for your password first') : null)
  const list = (as: string) => ({ services: [...services.values()].map((f) => status(f, as)).sort((a, b) => a.name.localeCompare(b.name)), broken: [] })

  /** Runs `work` every so often until the stream is stopped. */
  const stream = (watch: number, ms: number, work: () => void) =>
    new Promise<void>((_, stop) => {
      work()
      const timer = setInterval(work, ms)
      stops.set(watch, () => { clearInterval(timer); stops.delete(watch); stop({ kind: 'stopped', message: 'You stopped it' }) })
    })

  return {
    ...flue,
    stopServiceWatch(watch) {
      stops.get(watch)?.()
      flue.stopFlueWatch(watch)
    },
    apps: () => [...services.values()].filter((f) => f.pid).map(({ active: c }) => ({
      title: c.title || c.name, service: c.name, runner: c.runner,
      doors: [...(c.forward ?? []).map((x) => ({ port: x.from, to: x.to })), ...[...c.ports, ...(c.copies ?? []), ...(c.name === FLUE ? flue.ports() : [])].map((port) => ({ port, to: null }))],
    })),
    async stokerState() {
      await wait(150)
      return { ...stoker }
    },
    async take(name, version, http, https) {
      if (name === 'flue') return flue.takeFlue(version, http, https)
      Object.assign(stoker, { version, running: true })
    },
    async stokerUninstall(on) {
      await root(on.as)
      await wait(500)
      services.clear()
      Object.assign(stoker, { version: null, running: false })
    },
    async stokerCall(on, request) {
      await root(on.as)
      await wait(60)
      const as = on.as ?? 'pi'
      const r = request as { do: string; name: string; ports: number[]; new?: boolean; config: ServiceConfig }
      if (r.do === 'list') return list(as)
      if (r.do === 'ports') {
        if (r.ports.length > 32) return failWith('other', 'Ask for 32 ports at most')
        const others = new Map([[22, 'sshd'], [8080, 'weather']])
        const owner = (port: number) => (flue.ports().includes(port) ? FLUE : [...services.values()].find((f) => f.config.name !== r.name && listens(f).includes(port))?.config.name)
        const offered: number[] = []
        return r.ports.flatMap((port): PortUse[] => {
          const by = owner(port) ?? others.get(port)
          let free = port < 1024 ? 8080 : port + 1
          while (owner(free) || others.has(free) || r.ports.includes(free) || (by && offered.includes(free))) free++
          if (by) offered.push(free)
          return by ? [{ port, by, service: !!owner(port), free }] : []
        })
      }
      if (r.do === 'node') return { node: '/usr/bin/node' }
      if (r.do === 'save') {
        const { config } = r
        const old = services.get(config.name)
        if (r.new && old) return failWith('exists', `There is already a service called ${config.name}`)
        if (as !== 'root' && as !== config.user) return failWith('denied', `Only root may set up a service for ${config.user}`)
        const low = config.forward?.find((f) => f.from < 1024 && !old?.config.forward?.some((o) => o.from === f.from))
        if (low && as !== 'root') return failWith('denied', `Only root may forward port ${low.from}`)
        const clash = [...services.values()].find((f) => f !== old && [...f.config.ports, ...(f.config.forward ?? []).map((x) => x.from)].some((p) => config.ports.includes(p) || config.forward?.some((x) => x.from === p)))
        if (clash) return failWith('exists', `One of these ports belongs to ${clash.config.name}`)
        if (old) {
          // A new title alone needs no new start.
          if (sameRun(old.active, config)) old.active = config
          old.config = config
        }
        else add(config, {})
        if (!config.dir) makeFolder(`${APPS_FOLDER}/${config.name}`, config.user)
        return config
      }
      const f = services.get(r.name)
      if (!f) return failWith('missing', `There is no service called ${r.name}`)
      if (!status(f, as).mine) return failWith('denied', `${r.name} belongs to ${f.config.user}`)
      if (r.do === 'get') return f.config
      if (r.do === 'remove') return services.delete(r.name) && null
      if (r.do === 'restart' && f.config.copies?.length && f.pid) { start(f); return status(f, as) }
      await wait(800)
      if (r.do !== 'start') {
        if (f.pid) say(f, '[stoker] It ended')
        end(f)
      }
      if (r.do !== 'stop') start(f)
      return status(f, as)
    },
    stokerWatch: (_id, watch, seconds, onList) => stream(watch, seconds * 1000, () => onList(list('pi'))),
    async stokerLogs(on, watch, name, onText) {
      await root(on.as)
      await wait(120)
      let seen = 0
      let round = 0
      return stream(watch, 700, () => {
        const f = services.get(name)
        if (!f) return
        if (f.pid && ++round % 3 === 0) say(f, `GET /state ${200 + (round % 9 === 0 ? 304 : 0)} ${3 + (round % 7)} ms`)
        if (f.log.length > seen) onText(f.log.slice(seen).map((l) => `${l}\n`).join(''))
        seen = f.log.length
      })
    },
    async folderSize() {
      await wait(500)
      return 5_300_000
    },
    openWeb: async (address) => void window.open(address),
    chooseFiles: async () => [document.querySelector('.fl-things, .fl-sheet') ? '/Users/me/Sites/my-garden' : '/Users/me/Projects/hello-pi'],
    async lookAtFiles(paths) {
      await wait(200)
      const name = paths[0]!.slice(paths[0]!.lastIndexOf('/') + 1)
      if (/rust/.test(name)) return { paths, name, files: 1, size: 1_240_000, warnings: [], entries: [{ path: name, runner: 'program', problem: 'This is a program for the Mac. Build it for ARMv6 Linux (arm-unknown-linux-gnueabihf or -musleabihf).' }] }
      return {
        paths: ['node_modules', 'package.json', 'public', 'server.js'].map((n) => `${paths[0]}/${n}`), name, files: 412, size: 5_300_000,
        entries: [{ path: 'server.js', runner: 'node', problem: null }, { path: 'public/app.js', runner: 'node', problem: null }],
        warnings: ["sharp has parts made for another system, which the device can't load. Install the packages for Linux on ARM."],
      }
    },
  }
}
