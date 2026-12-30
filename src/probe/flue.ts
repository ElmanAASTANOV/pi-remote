/** Flue's settings and status, and how they change when an app gets an address, a port or more copies. Names follow Flue's own. */

/** How visitors are shared between the copies of an app. */
export type Balance = 'turns' | 'fewest' | 'visitor'
export const BALANCES: Record<Balance, { name: string; about: string }> = {
  turns: { name: 'By turns', about: 'One after the other. Right for most apps.' },
  fewest: { name: 'Least busy', about: 'The next visitor goes to the copy with the least to do.' },
  visitor: { name: 'Same copy', about: 'Each visitor stays with one copy. For apps that keep logins in memory.' },
}

export interface FlueRoute {
  path: string
  to: string[]
  balance?: Balance
  health?: string
  strip?: boolean
  cache?: boolean
  api_key?: boolean
  requests_per_minute?: number
  max_body_mb?: number
  timeout_seconds?: number
}
export interface FlueSite {
  /** A name, or `*` for all that no other site has. */
  host: string
  /** "home" for one that Flue makes, or the name of one that somebody gave it. */
  certificate?: string
  http_too?: boolean
  compress?: boolean
  files?: string
  single_page?: boolean
  app?: string
  route?: FlueRoute[]
}
export interface FlueForward { port: number; to: string[]; balance?: Balance; app?: string }
export interface FlueSettings {
  threads: number | 'auto'
  max_connections: number
  cache_mb: number
  /** 0 is off. */
  http: number
  https: number
  names: boolean
  log_requests: boolean
  forward?: FlueForward[]
  site?: FlueSite[]
}

export interface Count { requests: number; errors: number; refused: number; cached: number; bytes: number }
export interface FlueTarget { address: string; down: boolean; active: number; requests: number; errors: number; millis: number }
/** One request, and the copy that answered it. Null if Flue answered by itself. */
export interface FlueVisit { n: number; /** In milliseconds since 1970. */ time: number; at: string; method: string; path: string; to: string | null; status: number; millis: number }
export interface FlueStatus {
  version: string
  uptime_s: number
  threads: number
  memory: number
  connections: number
  max_connections: number
  turned_away: number
  cache_bytes: number
  cache_answers: number
  sites: { host: string; count: Count }[]
  forwards: { port: number; count: Count }[]
  targets: FlueTarget[]
  /** The newest requests. Older versions of Flue don't tell. */
  visits?: FlueVisit[]
  problems: string[]
}
/** `from` and `until` are in seconds. */
export interface FlueCertificate { name: string; hosts: string[]; from: number; until: number; home: boolean }
export interface FlueKey { name: string; created: number }
/** All that the pages need, read with one request. `was` tells Flue which settings a change was made to. */
export interface FlueLook { now: { settings: FlueSettings; was: string }; certificates: FlueCertificate[]; keys: FlueKey[] }

export const FLUE = 'flue'
export const addressOf = (port: number) => `127.0.0.1:${port}`
export const portIn = (to: string) => (/^(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)$/.exec(to) ? Number(to.slice(to.lastIndexOf(':') + 1)) : 0)
const leadsTo = (to: string[], ports: number[]) => to.some((t) => ports.includes(portIn(t)))
const sites = (f: FlueSettings) => f.site ?? []
const forwards = (f: FlueSettings) => f.forward ?? []
/** Left out if it is what Flue does anyway, so the file stays short. */
const share = (balance: Balance) => (balance === 'turns' ? {} : { balance })

const HOME = ['.local', '.lan', '.home', '.internal', '.home.arpa']
export const isHomeName = (host: string) => HOME.some((end) => host.endsWith(end))

/** What is wrong with the name of a site, or null. */
export function hostTrouble(host: string): string | null {
  if (!host) return 'Type a name, such as weather.local.'
  if (host === '*') return null
  const plain = host.replace(/^\*\./, '')
  if (plain.length > 253 || !plain.split('.').every((l) => /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/.test(l))) return 'A name has only small letters, digits, dashes and dots.'
  return plain.includes('.') ? null : `Add an ending, such as ${plain}.local.`
}

/** The name as the form shows it. Names at home end in .local anyway, so that part stands behind the field. */
export const shortHost = (host: string) => (/^[^.*]+\.local$/.test(host) ? host.slice(0, -'.local'.length) : host)
/** And back again: a name without a dot is one at home. */
export function fullHost(typed: string): string {
  const name = typed.trim().toLowerCase()
  return name && name !== '*' && !name.includes('.') ? `${name}.local` : name
}

/** Whether somebody types a name at home or a domain. Null while it could still become both, as "photos.lo" does. */
export function isDomain(typed: string): boolean | null {
  const name = typed.trim().toLowerCase()
  if (isHomeName(name)) return false
  const at = name.indexOf('.')
  if (at < 0) return null
  return HOME.some((end) => end.startsWith(name.slice(name.lastIndexOf('.')))) ? null : true
}

/** A website on this computer, before it goes to the device. See look_at_site in src-tauri/src/parcel.rs. */
export interface Pages {
  paths: string[]
  name: string
  files: number
  size: number
  /** The folder inside the chosen one that holds the finished site, such as dist. */
  inside: string | null
  single: boolean
}

/** Websites that came from this app are in here, each in a folder of its own. */
export const WEBSITES = '/srv/flue'
/** The name of such a folder, or null if somebody else made it. A new version may only take the place of one of these. */
export const websiteName = (folder: string) => (folder.startsWith(`${WEBSITES}/`) && /^[a-zA-Z0-9-]+$/.test(folder.slice(WEBSITES.length + 1)) ? folder.slice(WEBSITES.length + 1) : null)

/** The address of a site, as people type it. `host` is what the device itself is called, for the site that takes all names. */
export function urlOf(f: Pick<FlueSettings, 'http' | 'https'>, s: Pick<FlueSite, 'host' | 'certificate'>, host: string, path = '/'): string {
  const safe = !!s.certificate && f.https > 0
  const port = safe ? f.https : f.http
  return `${safe ? 'https' : 'http'}://${s.host === '*' ? host : s.host}${port === (safe ? 443 : 80) ? '' : `:${port}`}${path === '/' ? '' : path}`
}

/** A way that leads through Flue to one of these ports. */
export type FlueWay = { at: 'site'; site: FlueSite; route: FlueRoute } | { at: 'port'; forward: FlueForward }
export const waysTo = (f: FlueSettings, ports: number[]): FlueWay[] => [
  ...sites(f).flatMap((site) => (site.route ?? []).filter((r) => leadsTo(r.to, ports)).map((route) => ({ at: 'site' as const, site, route }))),
  ...forwards(f).filter((x) => leadsTo(x.to, ports)).map((forward) => ({ at: 'port' as const, forward })),
]
export const balanceOf = (f: FlueSettings, ports: number[]): Balance => {
  const [way] = waysTo(f, ports)
  return (way && (way.at === 'site' ? way.route : way.forward).balance) ?? 'turns'
}

/** The site that takes port 80 as a whole, whatever name visitors type. */
const wholePort = (f: FlueSettings) => sites(f).find((s) => s.host === '*')

/** The ports of an app that visitors use without a name, as Stoker once passed them on. */
export function portsOf(f: FlueSettings, ports: number[]): { from: number; to: number }[] {
  const whole = wholePort(f)?.route?.find((r) => r.path === '/' && leadsTo(r.to, ports))
  return [
    ...(whole && f.http ? [{ from: f.http, to: portIn(whole.to[0]!) }] : []),
    ...forwards(f).filter((x) => leadsTo(x.to, ports)).map((x) => ({ from: x.port, to: portIn(x.to[0]!) })),
  ]
}

/** Who has this port in Flue, if it is not free for this app. Undefined if Flue has nothing to do with the port. */
export function holderIn(f: FlueSettings, port: number, app: string): string | null | undefined {
  if (port === f.http) {
    const whole = wholePort(f)
    // Somebody may have set only a page below it, such as /api.
    const taken = whole && (whole.files || whole.route?.some((r) => r.path === '/'))
    return taken && whole.app !== app ? (whole.app ?? 'a site of Flue') : null
  }
  const forward = forwards(f).find((x) => x.port === port)
  if (forward) return forward.app === app ? null : (forward.app ?? 'Flue')
  if (port === f.https) return sites(f).some((s) => s.certificate) ? 'Flue, for https' : null
  return undefined
}

/** Lets visitors reach an app at these ports and at no others. `targets` gives the copies for a port of the app. A text says why that can't be. */
export function setPorts(f: FlueSettings, app: string, own: number[], wanted: { from: number; to: number }[], targets: (to: number) => number[], balance: Balance): FlueSettings | string {
  const had = portsOf(f, own)
  let next: FlueSettings = { ...f, site: sites(f), forward: forwards(f).filter((x) => !leadsTo(x.to, own)) }
  // Pages under the same port that lead to other apps stay.
  const whole = wholePort(f)
  if (whole?.route?.some((r) => r.path === '/' && leadsTo(r.to, own))) {
    const others = whole.route.filter((r) => r.path !== '/' || !leadsTo(r.to, own))
    next.site = others.length || whole.files ? next.site!.map((s) => (s === whole ? { ...without(whole, 'app'), route: others } : s)) : next.site!.filter((s) => s !== whole)
  }
  // Port 443 goes back to Flue once no app has it as a whole.
  if (!next.https && had.some((h) => h.from === 443) && !wanted.some((w) => w.from === 443)) next.https = 443
  for (const { from, to } of wanted) {
    const holder = holderIn(next, from, app)
    if (holder) return `Port ${from} is used by ${holder}.`
    const at = targets(to).map(addressOf)
    if (from === next.http) {
      const route: FlueRoute = { ...(whole?.route?.find((r) => r.path === '/' && leadsTo(r.to, own)) ?? { path: '/' }), to: at, ...share(balance) }
      if (balance === 'turns') delete route.balance
      const old = wholePort(next)
      next.site = old ? next.site!.map((s) => (s === old ? { ...s, app, route: [...(s.route ?? []), route] } : s)) : [...next.site!, { ...(whole?.app === app ? without(whole, 'route') : { host: '*' }), app, route: [route] }]
    } else {
      if (from === next.https) next = { ...next, https: 0 }
      next.forward = [...next.forward!, { port: from, to: at, app, ...share(balance) }]
    }
  }
  return next
}

function without<T extends object, K extends keyof T>(from: T, key: K): Omit<T, K> {
  const { [key]: _, ...rest } = from
  return rest
}

/** Follows an app whose own port or number of copies changed. */
export function moveApp(f: FlueSettings, before: number[], now: number[], balance: Balance): FlueSettings {
  const to = now.map(addressOf)
  const move = <T extends { to: string[]; balance?: Balance }>(x: T): T => (leadsTo(x.to, before) ? { ...(without(x, 'balance') as T), to, ...share(balance) } : x)
  return { ...f, site: sites(f).map((s) => (s.route ? { ...s, route: s.route.map(move) } : s)), forward: forwards(f).map(move) }
}

/** Takes away all that leads to an app. A site without anything left goes too. */
export function dropApp(f: FlueSettings, ports: number[]): FlueSettings {
  const next = setPorts(f, '', ports, [], () => [], 'turns') as FlueSettings
  return { ...next, site: sites(next).flatMap((s) => {
    const route = s.route?.filter((r) => !leadsTo(r.to, ports))
    return route?.length === s.route?.length ? [s] : route?.length || s.files ? [{ ...s, route }] : []
  }) }
}

/** Adds a site, or puts it in the place of the one that was called `old`. A text says why that can't be. */
export function setSite(f: FlueSettings, old: string | null, site: FlueSite): FlueSettings | string {
  const wrong = hostTrouble(site.host)
  if (wrong) return wrong
  if (site.host !== old && sites(f).some((s) => s.host === site.host)) return `There is already a site called ${site.host}.`
  if (site.certificate && !f.https) return 'Another app has the port for https. Take port 443 away from it first.'
  if (site.certificate === 'home' && !isHomeName(site.host)) return 'Flue makes certificates only for names at home, such as those that end in .local.'
  return { ...f, site: old !== null && sites(f).some((s) => s.host === old) ? sites(f).map((s) => (s.host === old ? site : s)) : [...sites(f), site] }
}
/** Whether a certificate counts for a name. "*.example.com" counts for one word in front of the dot. */
export const countsFor = (c: Pick<FlueCertificate, 'hosts'>, host: string) => c.hosts.some((h) => h === host || (h.startsWith('*.') && host.slice(host.indexOf('.')) === h.slice(1)))
/** An address may be there before what it opens. */
export const opensNothing = (s: FlueSite) => !s.files && !s.route?.length
/**
 * Whether a browser that goes to this name gets something to see. A site for the very name counts before the one for all names.
 * Without the password, Flue does not say which sites are websites. Then the answer may be null.
 */
export function answersTo(f: FlueSettings, name: string, locked = false): boolean | null {
  const site = sites(f).find((s) => s.host === name) ?? sites(f).find((s) => s.host.startsWith('*.') && name.endsWith(s.host.slice(1))) ?? wholePort(f)
  if (site && locked && opensNothing(site)) return null
  return site ? !opensNothing(site) : forwards(f).some((x) => x.port === 80)
}
/** The names that Flue tells the home network, without the own one of the device. */
export const namesOfFlue = (f: FlueSettings | null, own: string) => (f?.site ?? []).filter((s) => s.host.endsWith('.local') && !s.host.startsWith('*') && s.host !== `${own}.local`)
/** The address alone. */
export const alone = ({ host, certificate }: FlueSite): FlueSite => ({ host, ...(certificate && { certificate }) })

/** A website or an app, with all addresses that open it. */
export interface Shown { sites: FlueSite[]; forwards: FlueForward[] }

/** Sorts the addresses by what they open. `folders` are websites on the device, which show up without an address too. `apps` gives the ports of each app. */
export function shownBy(f: FlueSettings, folders: string[], apps: number[][]): { websites: (Shown & { folder: string })[]; apps: Shown[]; free: FlueSite[]; others: Shown } {
  const rootOf = (s: FlueSite) => s.route?.find((r) => r.path === '/')?.to ?? []
  const own = apps.map((ports): Shown => ({ sites: sites(f).filter((s) => !s.files && leadsTo(rootOf(s), ports)), forwards: forwards(f).filter((x) => leadsTo(x.to, ports)) }))
  const all = [...new Set([...sites(f).flatMap((s) => (s.files ? [s.files] : [])), ...folders])]
  return {
    websites: all.map((folder) => ({ folder, sites: sites(f).filter((s) => s.files === folder), forwards: [] })),
    apps: own,
    free: sites(f).filter(opensNothing),
    others: { sites: sites(f).filter((s) => !s.files && !opensNothing(s) && !own.some((o) => o.sites.includes(s))), forwards: forwards(f).filter((x) => !own.some((o) => o.forwards.includes(x))) },
  }
}

/** What a site shows: an app, or a folder with a website. */
export type Lead = { app: string; ports: number[]; balance: Balance } | { folder: string; single: boolean }

/** Lets a site show something else. Its keys and limits stay. What was made for the other app, such as its health page, goes. */
export function leadTo(site: FlueSite, lead: Lead): FlueSite {
  const { files: _f, single_page: _s, app: _a, route = [], ...rest } = site
  const root = route.find((r) => r.path === '/')
  const others = route.filter((r) => r.path !== '/')
  if ('folder' in lead) return { ...rest, files: lead.folder, ...(lead.single && { single_page: true }), ...(others.length && { route: others }) }
  const limits: Partial<FlueRoute> = root ? Object.fromEntries((['api_key', 'requests_per_minute', 'max_body_mb', 'timeout_seconds'] as const).flatMap((k) => (root[k] === undefined ? [] : [[k, root[k]]]))) : {}
  const kept = root && leadsTo(root.to, lead.ports) ? without(root, 'balance') : limits
  return { ...rest, app: lead.app, route: [{ ...kept, path: '/', to: lead.ports.map(addressOf), ...(lead.ports.length > 1 && share(lead.balance)) }, ...others] }
}
export const dropSite = (f: FlueSettings, host: string): FlueSettings => ({ ...f, site: sites(f).filter((s) => s.host !== host) })

/** What happened between two readings of a counter, per second. Flue starts to count anew when it starts anew. */
export interface Pace { at: number; requests: number; errors: number; cached: number; bytes: number; /** Open connections at that moment. Only for all addresses together. */ open?: number }
export type Paces = Record<string, Pace[]>
const MOST = 60
const NONE: Count = { requests: 0, errors: 0, refused: 0, cached: 0, bytes: 0 }
export const keyOfPort = (port: number) => `:${port}`
export function addPaces(paces: Paces, before: { status: FlueStatus; at: number } | null, now: FlueStatus, at: number): Paces {
  const list = (s: FlueStatus): [string, Count][] => [...s.sites.map((x): [string, Count] => [x.host, x.count]), ...s.forwards.map((x): [string, Count] => [keyOfPort(x.port), x.count])]
  const all = (s: FlueStatus) => list(s).reduce((sum, [, c]) => ({ requests: sum.requests + c.requests, errors: sum.errors + c.errors, refused: sum.refused + c.refused, cached: sum.cached + c.cached, bytes: sum.bytes + c.bytes }), NONE)
  if (!before || now.uptime_s < before.status.uptime_s || at <= before.at) return paces
  const seconds = (at - before.at) / 1000
  const old = new Map(list(before.status))
  const next: Paces = {}
  for (const [name, count] of [...list(now), ['', all(now)] as [string, Count]]) {
    const was = name ? old.get(name) : all(before.status)
    if (!was) continue
    const per = (what: keyof Count) => Math.max(0, count[what] - was[what]) / seconds
    next[name] = [...(paces[name] ?? []), { at: at / 1000, requests: per('requests'), errors: per('errors'), cached: per('cached'), bytes: per('bytes'), ...(name === '' && { open: now.connections }) }].slice(-MOST)
  }
  return next
}

export interface Reading { at: number; targets: FlueTarget[] }
export interface Load { down: boolean; /** Requests a second over the last readings. */ pace: number }
const LATELY = 6
export const addReading = (list: Reading[], targets: FlueTarget[], at: number): Reading[] => {
  // The counts start again with Flue.
  const again = targets.some((t) => t.requests < (list.at(-1)?.targets.find((x) => x.address === t.address)?.requests ?? 0))
  return [...(again ? [] : list), { at, targets }].slice(-LATELY)
}

/** How much each copy has to do. */
export function loadsOf(readings: Reading[], to: string[]): Load[] {
  const [first, now] = [readings[0], readings.at(-1)]
  const seconds = first && now ? (now.at - first.at) / 1000 : 0
  return to.map((address) => {
    const [was, is] = [first, now].map((r) => r?.targets.find((t) => t.address === address))
    return { down: !!is?.down, pace: seconds && was && is ? (is.requests - was.requests) / seconds : 0 }
  })
}

/** "12 a second", or "3 a minute" when little goes on. */
export function paceText(perSecond: number): string {
  if (perSecond === 0) return '0'
  if (perSecond < 1) return `${Math.max(1, Math.round(perSecond * 60))} a minute`
  return `${perSecond < 10 ? Math.round(perSecond * 10) / 10 : Math.round(perSecond)} a second`
}

/** "a", "a and b", "a, b and c" */
export const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

// ---- the picture of how visitors are shared ----

export interface Flow { n: number; load: number[] }
export interface Visitor { n: number; who: number; to: number; size: number }
export const OPENING: Flow = { n: 0, load: [3, 1, 4, 2, 5, 1, 3, 2] }
/** Work that visitors bring, one after the other, and how fast each copy gets through its own. */
const SIZES = [1, 3, 1, 2, 4, 1, 2, 3, 1]
const PACE = [0.7, 1.3, 0.9, 1.1, 0.8, 1.2, 0.9, 1.1]

const open = (up: boolean[]) => up.flatMap((on, i) => (on ? [i] : []))
const crowd = (up: boolean[]) => Math.max(5, open(up).length)
/** The visitors that always come to this copy. */
export const visitorsOf = (copy: number, up: boolean[]) => Array.from({ length: crowd(up) }, (_, who) => who).filter((who) => open(up)[who % open(up).length] === copy)

/** The next visitor, and where Flue would send them. At least one copy must be up. */
export function nextVisitor({ n, load }: Flow, balance: Balance, up: boolean[]): [Flow, Visitor] {
  const copies = open(up)
  const size = SIZES[n % SIZES.length]!
  const who = (n * 3 + Math.floor(n / crowd(up))) % crowd(up)
  const to = balance === 'turns' ? copies[n % copies.length]! : balance === 'visitor' ? copies[who % copies.length]! : copies.reduce((a, b) => ((load[b] ?? 0) < (load[a] ?? 0) ? b : a))
  const left = up.map((_, i) => Math.max(0, (load[i] ?? 0) - (2 * PACE[i % PACE.length]!) / copies.length) + (i === to ? size : 0))
  return [{ n: n + 1, load: left }, { n, who, to, size }]
}
