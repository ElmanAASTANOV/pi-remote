import type { Runner } from './services'

/** Where a visitor comes from, or an app goes to. */
export type Place = 'home' | 'tailscale' | 'internet'
export type Way = 'in' | 'out'

/** A port that a program on the device listens on. */
export interface Door {
  port: number
  /** Stoker passes visitors on to this port of the same app. */
  to: number | null
  /** Who gets in while the firewall is on. */
  open: Place[]
  /** What can't be closed, since Pi Remote is connected that way right now. Only the port of SSH has one. */
  fixed: Place[]
}

/** A program with its ports, and where it may go by itself. */
export interface NetApp {
  title: string
  /** Its id in Stoker, if it is a service. */
  service: string | null
  /** The control group that sets its traffic apart: a service of Stoker or of systemd. Null for a program started by hand. */
  group: string | null
  runner: Runner | null
  doors: Door[]
  /** Null without a group. Then it may go anywhere. */
  out: Place[] | null
  /** Why nobody can limit where it goes, if so. */
  why: string | null
}

export type Kind = 'tcp' | 'udp' | 'both'

/** A rule somebody made by hand, for a port that no app in the list has. */
export interface Rule {
  id: string
  title: string
  from: number
  /** The last port of a range. The same as `from` for one port. */
  to: number
  kind: Kind
  /** Who may use this port of the Pi. */
  in: Place[]
  /** Where the Pi may call this port of others. */
  out: Place[]
}

export interface Firewall {
  on: boolean
  /** It should be on, but the device could not put its rules in place. */
  broken: boolean
  /** Another program that looks after the ports already. We leave it alone. */
  other: string | null
  tailscale: boolean
  /** What counts as home, such as 192.168.1.x. */
  home: string
  apps: NetApp[]
  own: Rule[]
  /** For ports that open later, and for new services. */
  fresh: Record<Way, Place[]>
  /** Ports that only programs on the device itself reach. */
  inside: { port: number; title: string }[]
  /** Why the device can't limit where new services go, or null if it can. */
  noLimits: string | null
  /** Visitors sent away since the firewall started. Null if the device did not tell, since that may take a password. */
  sentAway: number | null
}

/** What the device has to keep. A port or service without a rule goes by `fresh`. */
export interface FirewallRules {
  on: boolean
  ports: { port: number; open: Place[] }[]
  out: { group: string; open: Place[] }[]
  own: Rule[]
  fresh: Record<Way, Place[]>
}

export const PLACES: Record<Place, { name: string; short: string; in: string; who: string; what: string }> = {
  home: { name: 'Home network', short: 'Home', in: 'your home network', who: 'Same Wi-Fi or cable', what: 'Other devices at home' },
  tailscale: { name: 'Tailscale', short: 'Tailscale', in: 'Tailscale', who: 'Your devices, anywhere', what: 'Your devices, anywhere' },
  internet: { name: 'Internet', short: 'Internet', in: 'the internet', who: 'Everybody else', what: 'Websites, updates, email' },
}
const ORDER: Place[] = ['home', 'tailscale', 'internet']

export const placesOf = (f: Pick<Firewall, 'tailscale'>) => ORDER.filter((p) => p !== 'tailscale' || f.tailscale)
export const doorsIn = (f: Pick<Firewall, 'apps'>) => f.apps.flatMap((a) => a.doors)
/** What tells one app from another in the list. */
export const keyOf = (a: Pick<NetApp, 'service' | 'title'>) => a.service ?? a.title
export const toggled = (open: Place[], place: Place, to: boolean) => ORDER.filter((p) => (p === place ? to : open.includes(p)))
/** Everybody who gets in at any of its ports. */
export const inOf = (a: NetApp) => ORDER.filter((p) => a.doors.some((d) => d.open.includes(p)))

export const portsText = (r: Pick<Rule, 'from' | 'to'>) => (r.from === r.to ? String(r.from) : `${r.from}–${r.to}`)
/** A rule in the form of an app, for the picture. */
export const asApp = (r: Rule): NetApp => ({ title: r.title, service: null, group: null, runner: null, out: r.out, why: null, doors: [{ port: r.from, to: null, open: r.in, fixed: [] }] })

/** Reads "25565" or "5000-5010". A text says what is wrong. */
export function readPorts(text: string): { from: number; to: number } | string {
  const found = /^\s*(\d+)\s*(?:[-–]\s*(\d+)\s*)?$/.exec(text)
  if (!found) return text.trim() ? 'Type a number like 8123, or a range like 5000-5010.' : 'Type the port.'
  const from = Number(found[1])
  const to = Number(found[2] ?? found[1])
  if (from < 1 || from > 65535 || to < 1 || to > 65535) return 'A port is a number from 1 to 65535.'
  return from > to ? 'The range starts with the smaller number.' : { from, to }
}

/** Who has one of these ports already: an app in the list or another rule. */
export function holderIn(f: Firewall, r: Pick<Rule, 'from' | 'to' | 'kind'>, id: string): { title: string; key: string; port: number } | null {
  for (const a of f.apps) {
    const door = a.doors.find((d) => d.port >= r.from && d.port <= r.to)
    if (door && r.kind !== 'udp') return { title: a.title, key: keyOf(a), port: door.port }
  }
  const rule = f.own.find((x) => x.id !== id && x.from <= r.to && x.to >= r.from && (x.kind === r.kind || x.kind === 'both' || r.kind === 'both'))
  return rule ? { title: rule.title, key: rule.id, port: Math.max(rule.from, r.from) } : null
}

const upper = (text: string) => text[0]!.toUpperCase() + text.slice(1)
const listed = (names: string[]) => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/** Who can reach a port, as a sentence. */
export function whoIn(open: Place[], places: Place[]): string {
  const names = places.filter((p) => open.includes(p)).map((p) => PLACES[p].in)
  if (names.length === 0) return 'Only the device itself can reach it'
  return names.length === places.length ? 'Everybody can reach it' : `${upper(listed(names))} can reach it`
}

/** Where an app may go, as a sentence. */
export function whereTo(open: Place[] | null, places: Place[]): string {
  const names = places.filter((p) => open === null || open.includes(p)).map((p) => PLACES[p].in)
  if (names.length === 0) return 'It only answers, and never calls anybody'
  return names.length === places.length ? 'It can go anywhere' : `It can go to ${listed(names)}`
}

/** Ports that lead to an app past the one its visitors use, and that somebody can still reach. */
export const spareDoors = (f: Pick<Firewall, 'on' | 'apps'>) =>
  f.apps.flatMap((app) => app.doors.flatMap((spare) => {
    const front = app.doors.find((x) => x.to === spare.port)
    return front && (!f.on || spare.open.length > 0) ? [{ app, spare, front }] : []
  }))

export const rulesOf = (f: Firewall): FirewallRules => ({
  on: f.on, fresh: f.fresh, own: f.own,
  ports: doorsIn(f).map(({ port, open }) => ({ port, open })),
  out: f.apps.flatMap((a) => (a.group && a.out ? [{ group: a.group, open: a.out }] : [])),
})
