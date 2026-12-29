import type { NetworkCard } from './read'

/** What the device says about the names it gives out at home. See src-tauri/src/tools/names-facts.sh. */

/** A name for another device, from /etc/avahi/hosts. */
export interface HandName { name: string; address: string; /** Whether the device answers. Null if nobody asked. */ up: boolean | null }
export interface NameFacts {
  /** The device's own name, without .local. */
  own: string
  /** What it is called at home right now. Another device with the same name makes it differ. */
  called: string | null
  avahi: 'on' | 'off' | 'missing'
  /** Its address at home, and that of the router. */
  address: string | null
  router: string | null
  /** Whether anything on it answers a browser. Null if it can't say. */
  web: boolean | null
  /** Whether it has the program that gives out more names than its own. Null if it did not say. */
  more: boolean | null
  hand: HandName[]
}
/** A device at home that the Pi can see. */
export interface Near { address: string; mac: string; name: string | null }

export const LOCAL = '.local'
export const isAddress = (text: string) => /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(text)

/** The name as it is kept: small letters, with .local at the end. */
export function wholeName(typed: string): string {
  const name = typed.trim().toLowerCase().replace(/\.local$/, '')
  return name && `${name}${LOCAL}`
}
export const bareName = (name: string) => (name.endsWith(LOCAL) ? name.slice(0, -LOCAL.length) : name)

/** What is wrong with a name for a device, or null. */
export function nameTrouble(name: string): string | null {
  const bare = bareName(name)
  if (!bare) return 'Type a name, such as printer.'
  if (bare.includes('.')) return 'Use a name without dots. The ending .local is there already.'
  if (/[^a-z0-9-]/.test(bare)) return 'A name has only the letters a to z, digits and dashes.'
  if (/^-|-$/.test(bare)) return 'A name starts and ends with a letter or a digit.'
  return bare.length > 63 ? 'A name has 63 letters at most.' : null
}

export function readNames(text: string): NameFacts {
  const facts: NameFacts = { own: '', called: null, avahi: 'missing', address: null, router: null, web: null, more: null, hand: [] }
  const up = new Map<string, boolean>()
  for (const line of text.split('\n')) {
    const [key, a = '', b = ''] = line.trim().split(/\s+/)
    if (key === '@own') facts.own = a.toLowerCase()
    else if (key === '@called') facts.called = a.toLowerCase() || null
    else if (key === '@avahi') facts.avahi = a === 'on' || a === 'off' ? a : 'missing'
    else if (key === '@way') [facts.address, facts.router] = [isAddress(a) ? a : null, isAddress(b) ? b : null]
    else if (key === '@web') facts.web = a === 'yes'
    else if (key === '@more') facts.more = a === 'yes'
    else if (key === '@name') for (const name of line.trim().split(/\s+/).slice(2)) facts.hand.push({ name: name.toLowerCase(), address: a, up: null })
    else if (key === '@up' || key === '@down') up.set(a, key === '@up')
  }
  facts.hand = facts.hand.map((h) => ({ ...h, up: up.get(h.address) ?? null }))
  return facts
}

export const readNear = (text: string): Near[] =>
  text.split('\n').flatMap((line): Near[] => {
    const [key, address = '', mac = '', name = ''] = line.trim().split(/\s+/)
    return key === '@near' && isAddress(address) ? [{ address, mac, name: name.toLowerCase() || null }] : []
  }).sort((a, b) => Number(!a.name) - Number(!b.name) || a.address.localeCompare(b.address, 'en', { numeric: true }))

/** The addresses of the Pi itself, one for each way it is connected. */
export const adaptersOf = (cards: NetworkCard[]) => cards.filter((c) => c.up && !/^(docker|br-|veth|virbr|lo$)/.test(c.name)).flatMap((c) => c.ipv4.map((address) => ({
  address, title: c.kind === 'wifi' ? 'Wi-Fi' : c.kind === 'cable' ? 'Cable' : /^tailscale/.test(c.name) ? 'Tailscale' : c.name, icon: c.kind === 'wifi' ? 'wifi' as const : c.kind === 'cable' ? 'cable' as const : /^tailscale/.test(c.name) ? 'mesh' as const : 'network' as const,
})))

export type Kind = 'phone' | 'tablet' | 'mac' | 'printer' | 'camera' | 'speaker' | 'storage' | 'board' | 'router' | 'network'
const KINDS: [RegExp, Kind][] = [
  [/iphone|android|pixel|galaxy|phone|redmi|xiaomi/, 'phone'], [/ipad|tablet/, 'tablet'], [/macbook|imac|mac|laptop|desktop|pc\b|windows|thinkpad/, 'mac'],
  [/print|epson|canon|brother|laserjet|officejet|hp[a-f0-9]{6}/, 'printer'], [/cam/, 'camera'], [/sonos|speaker|homepod|echo|music/, 'speaker'],
  [/nas|storage|synology|diskstation|qnap/, 'storage'], [/pi\b|raspberry|^pi/, 'board'], [/fritz|router|gateway/, 'router'],
]
/** What a device most likely is, going by its name. */
export const kindOfDevice = (name: string | null): Kind => KINDS.find(([is]) => name && is.test(bareName(name)))?.[1] ?? 'network'

// ---- a domain of one's own ----

export interface DomainFacts {
  /** Where the domain leads. */
  leads: string[]
  /** The address of the home on the internet. Null if the Pi could not find out. */
  home: string | null
  /** The Pi came in from outside and met itself. That proves the router lets visitors through. */
  back: boolean
}
export function readDomain(text: string): DomainFacts {
  const all = (key: string) => text.split('\n').filter((l) => l.startsWith(`${key} `)).map((l) => l.slice(key.length + 1).trim()).filter(Boolean)
  return { leads: [...new Set(all('@leads'))].filter(isAddress), home: all('@home').find(isAddress) ?? null, back: all('@back')[0] === 'yes' }
}

/** Addresses that only count inside a network. A router that has one of these outside shares its real one with other homes. */
export const isInner = (ip: string) => {
  const [a = 0, b = 0] = ip.split('.').map(Number)
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254)
}

const PAIRS = ['co', 'com', 'net', 'org', 'gov', 'edu', 'ac']
/** What to type at the seller of the domain: the part in front of the domain one buys, or @ for the domain itself. */
export function recordOf(host: string): { name: string; domain: string } {
  const parts = host.split('.')
  const own = parts.length > 2 && parts.at(-1)!.length === 2 && PAIRS.includes(parts.at(-2)!) ? 3 : 2
  return { name: parts.slice(0, -own).join('.') || '@', domain: parts.slice(-own).join('.') }
}

/** `soft` is not good, but keeps nobody out. */
export type Mark = 'good' | 'open' | 'soft' | 'unknown'
