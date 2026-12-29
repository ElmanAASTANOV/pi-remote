/** A made-up Flue for the browser demo. ?flue starts with it on the device, with an address for two of the apps. ?flue=busy has another web server on port 80. */
import type { Backend, FlueState, HomeTrust, SshError } from './backend'
import { addressOf, isHomeName, WEBSITES, type Count, type FlueCertificate, type FlueKey, type FlueSettings, type FlueStatus, type FlueTarget, type FlueVisit } from './probe/flue'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const failWith = (kind: SshError['kind'], message: string) => Promise.reject({ kind, message } satisfies SshError)
const DAY = 86_400
const now = () => Math.floor(Date.now() / 1000)

/** What the made-up Stoker lets Flue do and know. */
export interface Around {
  mayBeRoot(): boolean
  hasStoker(): boolean
  /** The copy that listens on this port answers. */
  answers(port: number): boolean
  /** Another app or program that has the port. */
  holder(port: number): string | null
  add(): void
  remove(): void
  /** Tells whether somebody stopped this upload since. */
  stopped(upload: number): () => boolean
  /** Puts a folder on the made-up disk. */
  makeFolder(path: string, owner: string): void
}

export type DemoFlue = Required<Pick<Backend, 'flueState' | 'flueInstall' | 'flueUninstall' | 'flueCall' | 'flueWatch' | 'fluePublish' | 'flueFolder' | 'flueAdopt' | 'flueWebsites' | 'lookAtSite' | 'homeTrust' | 'setHomeTrust'>> & { ports(): number[]; names(): string[]; portHolder(what: string): Promise<string>; stopFlueWatch(watch: number): void }

const ASKED = [['GET', '/'], ['GET', '/api/plants'], ['GET', '/photos/fern.jpg'], ['GET', '/api/sensors'], ['POST', '/api/water'], ['GET', '/api/plants/7'], ['GET', '/style.css'], ['GET', '/photos/monstera-window.jpg'], ['PUT', '/api/plants/7/schedule']] as const

export function demoFlue(around: Around): DemoFlue {
  const how = new URLSearchParams(location.search).get('flue')
  let busy = how === 'busy'
  const state: FlueState = { version: null, old: false, newest: '0.1.4', kept: false }
  let settings: FlueSettings = { threads: 1, max_connections: 128, cache_mb: 6, http: 80, https: 443, names: true, log_requests: false }
  let was = 1
  let asked: FlueVisit[] = []
  let seen = 0
  let since = Date.now()
  let keys: FlueKey[] = []
  const given = new Map<string, FlueCertificate>()
  const made = new Map<string, number>()
  const counts = new Map<string, Count>()
  const targets = new Map<string, FlueTarget>()
  const stops = new Map<number, () => void>()
  const websites = new Set<string>()
  const links = new Map<string, string>()
  const count = (key: string) => counts.get(key) ?? counts.set(key, { requests: 0, errors: 0, refused: 0, cached: 0, bytes: 0 }).get(key)!
  const target = (address: string) => targets.get(address) ?? targets.set(address, { address, down: false, active: 0, requests: 0, errors: 0, millis: 0 }).get(address)!
  const portOf = (address: string) => Number(address.slice(address.lastIndexOf(':') + 1))

  if (how !== null && how !== 'busy' && around.hasStoker()) {
    Object.assign(state, { version: how === 'old' ? '0.1.3' : '0.1.4', old: how === 'old', kept: true })
    const plants = Array.from({ length: Number(new URLSearchParams(location.search).get('copies') ?? 3) }, (_, i) => addressOf(3000 + i))
    settings.site = [
      { host: '*', app: 'water-plants', route: [{ path: '/', to: plants }] },
      { host: 'plants.local', certificate: 'home', app: 'water-plants', route: [{ path: '/', to: plants, health: '/health', cache: true }] },
      { host: 'bell.local', app: 'door-bell', route: [{ path: '/', to: [addressOf(9001)], api_key: true, requests_per_minute: 60 }] },
      { host: 'holiday.local', certificate: 'home', files: `${WEBSITES}/holiday` },
    ]
    // With ?names=quiet nothing answers at the Pi's own name.
    if (new URLSearchParams(location.search).get('names') === 'quiet') settings.site.shift()
    websites.add(`${WEBSITES}/holiday`)
    keys = [{ name: 'Kitchen tablet', created: now() - 12 * DAY }]
    made.set('plants.local', now() - 40 * DAY)
    since -= 93 * 3600_000
    around.add()
    for (const [host, requests] of [['*', 18_204], ['plants.local', 41_877], ['bell.local', 902]] as const) Object.assign(count(host), { requests, bytes: requests * 5200, cached: host === 'plants.local' ? 15_300 : 0, errors: host === 'bell.local' ? 3 : 0 })
  }

  // Visitors come in waves.
  setInterval(() => {
    if (!state.version) return
    const visit = (key: string, to: string[], much: number, cache: boolean, balance = 'turns') => {
      const wave = 0.35 + Math.max(0, Math.sin(Date.now() / 6000 + key.length)) ** 2
      const visits = Math.floor(much * wave + Math.random())
      const c = count(key)
      const up = to.filter((t) => !target(t).down)
      for (let i = 0; i < visits; i++) {
        c.requests++
        c.bytes += 2000 + Math.random() * 9000
        const [method, path] = ASKED[Math.floor(Math.random() ** 1.6 * ASKED.length)]!
        const tell = (to: string | null, status: number, millis: number) => { asked = [...asked, { n: ++seen, time: Date.now(), at: key, method, path, to, status, millis }].slice(-60) }
        if (cache && method === 'GET' && Math.random() < 0.25) { c.cached++; tell(null, 200, 0) }
        else if (up.length === 0) c.errors++
        else {
          const t = target(up[balance === 'visitor' ? Math.floor(Math.random() ** 2 * up.length) : balance === 'fewest' ? Math.floor(Math.random() * up.length) : c.requests % up.length]!)
          const millis = Math.round(8 + Math.random() ** 3 * 90 + (portOf(t.address) % 5) * 3)
          t.requests++
          t.millis += millis
          tell(t.address, method === 'POST' && Math.random() < 0.15 ? 422 : 200, millis)
          t.active = Math.floor(Math.random() * 3)
        }
      }
    }
    for (const t of targets.values()) t.down = !around.answers(portOf(t.address))
    for (const s of settings.site ?? []) for (const r of s.route ?? []) visit(s.host, r.to, s.host === 'bell.local' ? 0.3 : 4, !!r.cache, r.balance)
    for (const f of settings.forward ?? []) visit(`:${f.port}`, f.to, 1.2, false, f.balance)
  }, 500)

  const root = (as: string | null) => (as === 'root' && !around.mayBeRoot() ? failWith('needsPassword', 'The device asks for your password first') : null)
  const status = (): FlueStatus => {
    const used = new Set([...(settings.site ?? []).flatMap((s) => (s.route ?? []).flatMap((r) => r.to)), ...(settings.forward ?? []).flatMap((f) => f.to)])
    return {
      version: state.version!, uptime_s: Math.floor((Date.now() - since) / 1000), threads: 1, memory: 2.9e6 + Math.random() * 2e5, connections: 2 + Math.floor(Math.random() * 6), max_connections: settings.max_connections, turned_away: 0,
      cache_bytes: 812_000, cache_answers: 37, sites: (settings.site ?? []).map((s) => ({ host: s.host, count: { ...count(s.host) } })), forwards: (settings.forward ?? []).map((f) => ({ port: f.port, count: { ...count(`:${f.port}`) } })),
      targets: [...used].map((a) => ({ ...target(a) })), visits: asked, problems: [],
    }
  }
  const certificates = (): FlueCertificate[] => [
    ...given.values(),
    ...(settings.site ?? []).filter((s) => s.certificate === 'home').map((s) => {
      const from = made.get(s.host) ?? made.set(s.host, now()).get(s.host)!
      return { name: s.host, hosts: [s.host], from, until: from + 397 * DAY, home: true }
    }),
  ]

  const look = () => JSON.stringify({ now: { settings, was: String(was) }, certificates: certificates(), keys })
  async function call(all: string[], input: string): Promise<string> {
    const [what, how, name] = all
    if (what === 'and-look') return `${await call(all.slice(1), input)}\n${look()}\n`
    if (!state.version) return failWith('missing', 'Flue is not on this device')
    if (what === 'look') return look()
    if (what === 'settings') return JSON.stringify({ settings, was: String(was) })
    if (what === 'certificates') return JSON.stringify(certificates())
    if (what === 'keys') return JSON.stringify(keys)
    if (what === 'home-certificate') return '-----BEGIN CERTIFICATE-----\nmade up for the demo\n-----END CERTIFICATE-----'
    if (what === 'save') {
      await wait(250)
      const next = JSON.parse(input) as { settings: FlueSettings; was: string }
      if (next.was !== String(was)) return failWith('other', 'Somebody else changed the settings meanwhile. Look again and try once more')
      for (const f of next.settings.forward ?? []) if (around.holder(f.port)) return failWith('other', `Port ${f.port}: ${around.holder(f.port)} has it already`)
      for (const s of next.settings.site ?? []) if (s.certificate === 'home' && !isHomeName(s.host)) return failWith('other', 'Flue makes certificates only for names at home')
      const threads = settings.threads
      settings = next.settings
      return JSON.stringify({ restart: threads !== settings.threads, was: String(++was) })
    }
    if (what === 'key' && how === 'add') {
      if (keys.some((k) => k.name === name)) return failWith('other', `There is already a key for ${name}`)
      keys = [...keys, { name: name!, created: now() }]
      return 'flue_7Qm2xVbT9sKpR4nWzLcY8dHf'
    }
    if (what === 'key') { keys = keys.filter((k) => k.name !== name); return '' }
    if (what === 'certificate' && how === 'add') {
      if (!input.includes('PRIVATE KEY')) return failWith('other', 'There is no key in it')
      given.set(name!, { name: name!, hosts: ['example.com', 'www.example.com'], from: now() - 5 * DAY, until: now() + 85 * DAY, home: false })
      return JSON.stringify(given.get(name!))
    }
    if (what === 'certificate') {
      if (settings.site?.some((s) => s.certificate === name)) return failWith('other', `A site still uses the certificate ${name}`)
      given.delete(name!)
      return ''
    }
    return failWith('other', 'Flue has no such command')
  }

  let trusted: HomeTrust = 'no'
  return {
    homeTrust: async () => trusted,
    async setHomeTrust(_, on) {
      await wait(1400)
      return (trusted = on ? 'yes' : 'no')
    },
    names: () => (state.version && settings.names ? (settings.site ?? []).map((s) => s.host).filter((h) => h.endsWith('.local')) : []),
    ports: () => (state.version ? [settings.http, settings.https, ...(settings.forward ?? []).map((f) => f.port)].filter(Boolean) : []),
    stopFlueWatch: (watch) => stops.get(watch)?.(),
    async portHolder(what) {
      await wait(what === 'stop' ? 1400 : 250)
      if (what === 'stop') busy = false
      return busy ? 'unit nginx.service' : ''
    },
    async flueState() {
      await wait(120)
      const open: FlueSettings = { http: settings.http, https: settings.https, forward: settings.forward, site: settings.site?.map(({ host, app, certificate, route }) => ({ host, app, certificate, route: route?.map(({ path, to }) => ({ path, to })) })) } as FlueSettings
      return { ...state, addresses: state.version ? open : null }
    },
    async flueInstall(on, http, https) {
      await root(on.as)
      await wait(1100)
      if (!around.hasStoker()) return failWith('other', 'Flue needs Stoker, which is not on this device')
      if (!state.version) {
        if (busy && http === 80) return failWith('exists', 'nginx uses port 80')
        if (!state.kept) settings = { ...settings, http, https, site: [], forward: [] }
        since = Date.now()
        around.add()
      }
      return { ...Object.assign(state, { version: '0.1.4', old: false, kept: true }) }
    },
    async flueUninstall(on, everything) {
      await root(on.as)
      await wait(900)
      around.remove()
      Object.assign(state, { version: null, old: false, kept: !everything })
      if (everything) { keys = []; given.clear(); made.clear(); counts.clear(); settings = { ...settings, site: [], forward: [] } }
    },
    async flueCall(on, args, input) {
      await root(on.as)
      await wait(80)
      return call(args, input)
    },
    async lookAtSite(paths) {
      await wait(300)
      const name = paths[0]!.slice(paths[0]!.lastIndexOf('/') + 1)
      if (/hello-pi/.test(name)) return failWith('other', 'There is no index.html in it. That is the page visitors see first.')
      return { paths: ['about', 'index.html', 'pics', 'style.css'].map((n) => `${paths[0]}/${n}`), name, files: 38, size: 6_400_000, inside: null, single: false }
    },
    flueWebsites: async () => [...websites].sort().map((folder) => ({ folder, from: links.get(folder) ?? null })),
    async flueAdopt(on, from, copy) {
      await root(on.as)
      await wait(300)
      const name = `${WEBSITES}/${from.slice(from.lastIndexOf('/') + 1).replace(/[^a-zA-Z0-9]/g, '-')}`
      let path = name
      for (let n = 2; websites.has(path); n++) path = `${name}-${n}`
      websites.add(path)
      if (!copy) links.set(path, from)
      return path
    },
    async flueFolder(on, path) {
      await root(on.as)
      return websites.has(path) ? 'fine' : /private/.test(path) ? 'closed' : 'fine'
    },
    async fluePublish(on, { upload, name, fresh }, onProgress) {
      await root(on.as)
      const stopped = around.stopped(upload)
      for (let sent = 0; sent <= 20; sent++) {
        if (stopped()) return failWith('stopped', 'You stopped it')
        onProgress(sent, 20)
        await wait(90)
      }
      let path = `${WEBSITES}/${name}`
      for (let n = 2; fresh && websites.has(path); n++) path = `${WEBSITES}/${name}-${n}`
      websites.add(path)
      around.makeFolder(path, 'root')
      return path
    },
    async flueWatch(on, watch, seconds, onStatus) {
      await root(on.as)
      return new Promise<void>((_, stop) => {
        onStatus(JSON.parse(look()))
        onStatus(status())
        const timer = setInterval(() => (state.version ? onStatus(status()) : (clearInterval(timer), stop({ kind: 'dropped', message: 'Flue does not answer' }))), seconds * 1000)
        stops.set(watch, () => { clearInterval(timer); stops.delete(watch); stop({ kind: 'stopped', message: 'You stopped it' }) })
      })
    },
  }
}
