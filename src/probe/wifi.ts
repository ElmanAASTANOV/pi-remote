/** Turns what the device says about Wi-Fi into values. */
import { say } from '../language'
import { type ByHand, maskOf } from './address'

export interface Network {
  name: string
  active: boolean
  signal: number
  /** Such as "WPA2 WPA3". Empty for an open network. */
  security: string
  channel: number
  band: string
  rate: string
  /** The hardware address of the router's radio. */
  station: string
}

export interface SavedNetwork {
  /** What NetworkManager calls it on the inside. */
  id: string
  name: string
  /** What the device calls its settings, if that differs from the network's name. */
  label: string | null
  auto: boolean
  /** Null if it was never used. */
  lastUsed: number | null
}

export interface Wifi {
  /** False when the device has no NetworkManager, so there is little to show. */
  known: boolean
  /** The device was asked to search, but this user may not. So `nearby` is only what it knew. */
  refused: boolean
  on: boolean
  active: Network | null
  /** All others in reach, the strongest first, each name once. */
  nearby: Network[]
  saved: SavedNetwork[]
  /** The id and all settings of the saved network in use. */
  activeId: string | null
  details: WifiDetails | null
}

/** How a network is locked. "password" is WPA2 or WPA3, "company" asks for a user name too. */
export type Lock = 'open' | 'password' | 'wpa3' | 'company' | 'wep'

/** All settings of a saved network but its password, which only comes when somebody asks for it. */
export interface WifiDetails {
  name: string
  label: string
  lock: Lock
  /** The user name, for networks of companies. */
  user: string | null
  auto: boolean
  /** The device joins the one with the highest number first. */
  priority: number
  hidden: boolean
  lastUsed: number | null
  /** Null when the router gives out the address. */
  byHand: ByHand | null
  /** What holds right now. Null when the device is not on this network. */
  live: {
    card: string
    hardware: string
    address: string | null
    mask: string | null
    ipv6: string[]
    router: string | null
    dns: string[]
    /** When the router may give the address to somebody else. */
    until: number | null
    /** Two letters. Null when none is set. */
    country: string | null
    powerSaving: boolean | null
  } | null
}

export function readDetails(text: string): WifiDetails | null {
  const all = new Map<string, string[]>()
  for (const line of text.split('\n')) {
    const [, key, value] = /^fact:([^:]+?)(?:\[\d+\])?:(.*)$/.exec(line) ?? []
    if (key) all.set(key, [...(all.get(key) ?? []), value!])
  }
  const list = (key: string) => (all.get(key) ?? []).filter(Boolean)
  const one = (key: string) => list(key)[0] ?? null
  if (!all.has('connection.id')) return null
  const lease = new Map(list('DHCP4.OPTION').map((o) => o.split(' = ') as [string, string]))
  const key = one('802-11-wireless-security.key-mgmt')
  const addresses = list('live.address')
  const [address, size] = addresses.find((a) => !a.includes(':'))?.split('/') ?? []
  const country = one('live.country')
  const saving = one('live.saving')
  const card = one('live.device')
  return {
    name: one('802-11-wireless.ssid') ?? one('connection.id') ?? '',
    label: one('connection.id') ?? '',
    lock: key === null || key === 'owe' ? 'open' : key === 'sae' ? 'wpa3' : key === 'none' ? 'wep' : /psk/.test(key) ? 'password' : 'company',
    user: one('802-1x.identity'),
    auto: one('connection.autoconnect') === 'yes',
    priority: Number(one('connection.autoconnect-priority')) || 0,
    hidden: one('802-11-wireless.hidden') === 'yes',
    lastUsed: Number(one('connection.timestamp')) * 1000 || null,
    byHand: one('ipv4.method') === 'manual' ? { address: one('ipv4.addresses')?.split(',')[0]!.trim() ?? '', router: one('ipv4.gateway') ?? '', dns: (one('ipv4.dns') ?? '').split(/[, ]+/).filter(Boolean) } : null,
    live: card && {
      card,
      hardware: (one('live.hardware') ?? '').toUpperCase(),
      address: address ?? null, mask: size ? maskOf(Number(size)) : null,
      ipv6: addresses.filter((a) => a.includes(':')).map((a) => a.split('/')[0]!),
      router: one('IP4.GATEWAY'), dns: list('IP4.DNS'),
      until: Number(lease.get('expiry')) * 1000 || null,
      country: country && country !== '00' ? country : null,
      powerSaving: saving === 'on' ? true : saving === 'off' ? false : null,
    } || null,
  }
}

/** nmcli separates values with ":" and puts "\" before one that belongs to a value. */
function fields(line: string): string[] {
  const parts: string[] = []
  let part = ''
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\' && i + 1 < line.length) part += line[++i]
    else if (line[i] === ':') {
      parts.push(part)
      part = ''
    } else part += line[i]
  }
  return [...parts, part]
}

function band(frequency: string): string {
  const mhz = parseInt(frequency)
  return !mhz ? '' : mhz > 5900 ? say('wifi.n6Ghz') : mhz > 4900 ? say('wifi.n5Ghz') : say('wifi.n24Ghz')
}

export function readWifi(text: string): Wifi {
  const lines = text.split('\n').map(fields)
  const tagged = (tag: string) => lines.filter((l) => l[0] === tag).map((l) => l.slice(1))
  const networks = tagged('net')
    .map(([active, signal, security = '', channel, frequency = '', rate = '', station = '', name = '']): Network => ({
      name, active: active === 'yes', signal: Number(signal) || 0, security: security === '--' ? '' : security, channel: Number(channel) || 0, band: band(frequency), rate, station,
    }))
    .filter((n) => n.name || n.active) // hidden networks have no name to show
    .sort((a, b) => b.signal - a.signal)
  const active = networks.find((n) => n.active) ?? null
  const names = new Set(active ? [active.name] : [])
  return {
    known: tagged('tool').length > 0,
    refused: tagged('refused').length > 0,
    on: tagged('radio')[0]?.[0] === 'enabled',
    active,
    activeId: tagged('active')[0]?.[0] ?? null,
    details: readDetails(text),
    nearby: networks.filter((n) => !names.has(n.name) && names.add(n.name)),
    saved: tagged('saved')
      .map(([id = '', auto, used, ssid = '', label = '']): SavedNetwork => ({
        id, name: ssid || label, label: ssid && label !== ssid ? label : null, auto: auto === 'yes', lastUsed: Number(used) ? Number(used) * 1000 : null,
      }))
      .sort((a, b) => (b.lastUsed ?? 0) - (a.lastUsed ?? 0)),
  }
}
