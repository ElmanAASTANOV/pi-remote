import { say } from '../language'
/** Reads what src-tauri/src/tools/vpn-facts.sh prints: the VPNs of the device, and the networks that programs like Tailscale make. */

export type VpnKind = 'wireguard' | 'openvpn' | 'tailscale' | 'zerotier' | 'other'
export type VpnState = 'on' | 'starting' | 'off' | 'failed'
  /** Its program does not run. */
  | 'stopped'
  /** Its owner has to sign in first. */
  | 'signIn'
  /** The owner of the network has to let the device in. */
  | 'waiting'

export interface Vpn {
  /** What the scripts call it. "link:…" for one that is only there to see. */
  id: string
  name: string
  kind: VpnKind
  state: VpnState
  /** The network card it makes. */
  card: string | null
  addresses: string[]
  /** The device connects it at its start. Null if this can't be chosen here. */
  auto: boolean | null
  server: string | null
  /** All that goes to the internet goes through it. */
  all: boolean
  /** This computer reaches the device through it. */
  via: boolean
  /** Seconds since the server was last heard of, for WireGuard. */
  heard: number | null
  /** It is on, but nothing has ever come back. WireGuard does not notice by itself. */
  silent: boolean
  /** The name of the network, or of the device in it. */
  network: string | null
  /** Where to sign in, once the device has asked. */
  link: string | null
}

export type VpnTool = 'nmcli' | 'wg-quick' | 'openvpn' | 'tailscale' | 'zerotier-cli' | 'resolvconf'
export interface Vpns {
  all: Vpn[]
  has: VpnTool[]
  /** There may be more, which only root may see. */
  hidden: boolean
  /** The address of the device that this computer talks to. Root does not know it. */
  at: string | null
}

export const KINDS: Record<VpnKind, string> = { wireguard: 'WireGuard', openvpn: 'OpenVPN', tailscale: 'Tailscale', zerotier: 'ZeroTier', other: say('vpn.virtualNetwork') }

type Json = any // what other programs print. Every use allows for missing fields.
function json(lines: string[] | undefined, none: Json): Json {
  try {
    return JSON.parse((lines ?? []).join('\n')) ?? none
  } catch {
    return none
  }
}
const list = (value: Json): Json[] => (Array.isArray(value) ? value : [])
const text = (value: Json): string | null => (typeof value === 'string' && value ? value : null)

/** Fields of nmcli, which writes a colon inside of one as "\:". */
const fields = (line: string) => [...line.matchAll(/(?:^|:)((?:\\.|[^:\\])*)/g)].map((m) => m[1]!.replace(/\\(.)/g, '$1'))

const UNIT_STATES: Record<string, VpnState> = { active: 'on', reloading: 'on', activating: 'starting', deactivating: 'off', failed: 'failed' }
const NM_STATES: Record<string, VpnState> = { activated: 'on', activating: 'starting' }
const TAILSCALE_STATES: Record<string, VpnState> = { Running: 'on', Starting: 'starting', NoState: 'starting', Stopped: 'off', NeedsLogin: 'signIn', NeedsMachineAuth: 'waiting' }
const ZEROTIER_STATES: Record<string, VpnState> = { OK: 'on', REQUESTING_CONFIGURATION: 'starting', ACCESS_DENIED: 'waiting' }

interface Card { name: string; kind: string; addresses: string[]; received: number }

/** `before` is the address from the last time, for a reading as root. */
export function readVpns(out: string, before: string | null = null): Vpns {
  const parts = new Map<string, string[]>()
  const said = new Map<string, string>()
  const has: VpnTool[] = []
  let into: string[] = []
  for (const line of out.split('\n')) {
    const [, part, rest = ''] = /^@([a-z]+)(?: (.*))?$/.exec(line) ?? []
    if (part === 'has') has.push(rest as VpnTool)
    else if (part) { parts.set(part, (into = [])); said.set(part, rest) }
    else into.push(line)
  }
  const cards = list(json(parts.get('links'), [])).map((l): Card => ({
    name: String(l?.ifname ?? ''), kind: String(l?.linkinfo?.info_kind ?? ''),
    addresses: list(l?.addr_info).filter((a) => a?.scope !== 'link' && text(a?.local)).map((a) => a.local as string),
    received: Number(l?.stats64?.rx?.bytes ?? l?.stats?.rx?.bytes ?? NaN),
  }))
  const at = said.get('from')?.split(' ')[2]?.replace(/^::ffff:/, '') || before
  const way = said.get('way') || null
  const now = Number(said.get('time'))
  const heard = new Map<string, number>()
  const servers = new Map<string, string>()
  for (const line of parts.get('peers') ?? []) {
    const [card = '', , value = ''] = line.replace(/^\w+:/, '').split('\t')
    if (line.startsWith('server:') && value !== '(none)') servers.set(card, value)
    if (line.startsWith('heard:') && Number(value) > 0) heard.set(card, Math.min(heard.get(card) ?? Infinity, Math.max(0, now - Number(value))))
  }

  const taken = new Set<string>()
  const all: Vpn[] = []
  /** Adds one, with all that its card says. */
  const add = (v: Pick<Vpn, 'id' | 'name' | 'kind' | 'state'> & Partial<Vpn>) => {
    const card = cards.find((c) => c.name === v.card)
    if (card) taken.add(card.name)
    const on = v.state === 'on' || v.state === 'starting'
    const addresses = on ? (card?.addresses.length ? card.addresses : v.addresses ?? []) : []
    all.push({
      auto: null, network: null, link: null, ...v, addresses, card: on && card ? card.name : null,
      server: on && card ? (servers.get(card.name) ?? null) : null, heard: on && card ? (heard.get(card.name) ?? null) : null,
      all: on && !!card && card.name === way, via: on && !!at && addresses.includes(at),
      silent: v.state === 'on' && v.kind === 'wireguard' && card?.received === 0,
    })
  }

  const more = new Map((parts.get('nm') ?? []).filter((l) => l.startsWith('more:')).map((l) => {
    const [, uuid = '', type = '', ...address] = l.split(':')
    return [uuid, { type, address: address.join(':').replace(/\/\d+$/, '') }]
  }))
  // A VPN of NetworkManager names the card it goes through and not its own. So its own is the one with its address.
  for (const line of parts.get('nm') ?? []) {
    if (!line.startsWith('nm:')) continue
    const [uuid = '', type, auto, device, state = '', ...name] = fields(line.slice(3))
    const { type: service = '', address = '' } = more.get(uuid) ?? {}
    const card = type === 'wireguard' ? device : cards.find((c) => address && c.addresses.includes(address))?.name
    add({
      id: `nm:${uuid}`, name: name.join(':'), state: NM_STATES[state] ?? 'off', auto: auto === 'yes', card: card || null, addresses: address ? [address] : [],
      kind: type === 'wireguard' ? 'wireguard' : service.endsWith('openvpn') ? 'openvpn' : 'other',
    })
  }

  const units = (parts.get('units') ?? []).flatMap((l) => {
    const [, unit, state = '', enabled] = /^unit:(.+):([a-z-]*):([a-z-]*)$/.exec(l) ?? []
    return unit ? [{ unit, state: UNIT_STATES[state] ?? ('off' as const), auto: !!enabled?.startsWith('enabled'), wireguard: unit.startsWith('wg-quick@'), name: unit.slice(unit.indexOf('@') + 1, -'.service'.length) }] : []
  })
  // OpenVPN does not say which card is its own, unless this app chose the name. With one of each there is no doubt.
  const tunnels = units.filter((u) => !u.wireguard && u.state === 'on' && !cards.some((c) => c.name === u.name))
  const free = cards.filter((c) => /^(tun|tap)\d+$/.test(c.name) && !taken.has(c.name))
  for (const u of units) {
    const own = cards.some((c) => c.name === u.name) ? u.name : !u.wireguard && tunnels.length === 1 && tunnels[0] === u && free.length === 1 ? free[0]!.name : null
    add({ id: `unit:${u.unit}`, name: u.name, kind: u.wireguard ? 'wireguard' : 'openvpn', state: u.state, auto: u.auto, card: own })
  }

  if (parts.has('tailscale')) {
    const status = json(parts.get('tailscale'), {})
    const service = said.get('tailscale')
    const state = TAILSCALE_STATES[status.BackendState] ?? (service === 'active' || service === 'activating' ? 'starting' : 'stopped')
    const card = cards.find((c) => c.name === 'tailscale0')
    add({
      id: 'tailscale', name: 'Tailscale', kind: 'tailscale', state, card: card?.name ?? null, addresses: list(status.Self?.TailscaleIPs).map(String),
      network: text(status.CurrentTailnet?.Name), link: text(status.AuthURL),
    })
    if (card) taken.add(card.name)
  }
  if (parts.has('zerotier')) {
    for (const n of list(json(parts.get('zerotier'), []))) {
      const id = text(n?.nwid) ?? text(n?.id)
      if (!id) continue
      add({
        id: `zerotier:${id}`, name: text(n.name) ?? id, kind: 'zerotier', state: ZEROTIER_STATES[n.status] ?? 'failed', card: text(n.portDeviceName),
        addresses: list(n.assignedAddresses).map((a) => String(a).replace(/\/\d+$/, '')), network: id,
      })
    }
  }

  // Whatever else made a network card for a tunnel, such as the program of a VPN company.
  for (const c of cards) {
    if (taken.has(c.name) || !(c.kind === 'wireguard' || c.kind === 'tun') || c.addresses.length === 0) continue
    add({ id: `link:${c.name}`, name: c.name, kind: c.name.startsWith('zt') ? 'zerotier' : c.kind === 'wireguard' ? 'wireguard' : 'other', state: 'on', card: c.name })
  }
  return { all, has, hidden: parts.has('hidden'), at }
}

/** Those that carry something now, for the menu bar. */
export const connected = (vpns: Vpns | null) => vpns?.all.filter((v) => v.state === 'on') ?? []
/** Only there to see, since something else looks after it. */
export const isForeign = (v: Vpn) => v.id.startsWith('link:')
