/** How both apps speak about VPNs. */
import { span } from './format'
import { isForeign, KINDS, type Vpn, type VpnKind, type Vpns } from './probe/vpn'
import type { VpnFile } from './probe/vpnFile'
import type { IconName } from './ui/icons'
import type { VpnChange } from './vpn'

export const SIGNS: Record<VpnKind, IconName> = { wireguard: 'vpn', openvpn: 'vpn', tailscale: 'mesh', zerotier: 'mesh', other: 'network' }
const DOING: Record<VpnChange, string> = { up: 'Connecting…', down: 'Disconnecting…', auto: 'Saving…', manual: 'Saving…', remove: 'Removing…', signIn: 'Asking Tailscale…' }

/** How it is, in a few words. */
export function sayState(v: Vpn, doing?: VpnChange | null): string {
  if (doing) return DOING[doing]
  switch (v.state) {
    case 'on': return v.silent ? 'On, but no answer from the server yet' : 'Connected'
    case 'starting': return 'Connecting…'
    case 'failed': return v.kind === 'zerotier' ? 'The network was not found' : 'The last try failed'
    case 'stopped': return 'Its service does not run'
    case 'signIn': return 'Not signed in'
    case 'waiting': return 'Waits until the owner of the network lets the device in'
    case 'off': return 'Not connected'
  }
}

export const isOn = (v: Vpn) => v.state === 'on' || v.state === 'starting' || v.state === 'waiting'
/** ZeroTier has no switch of its own: the device is in the network or not. */
export const canSwitch = (v: Vpn) => !isForeign(v) && v.kind !== 'zerotier' && v.state !== 'signIn' && v.state !== 'waiting'

/** Its kind, network and server, as far as its name does not say them. */
export const factsOf = (v: Vpn) => [
  KINDS[v.kind] !== v.name && KINDS[v.kind], v.kind === 'zerotier' && v.network !== v.name ? v.network : v.kind === 'tailscale' ? v.network : null, v.server,
  v.heard !== null && `heard ${v.heard < 5 ? 'just now' : `${span(v.heard * 1000)} ago`}`,
].filter(Boolean).join(', ')

/** The VPNs, and apart from them the networks of your own devices. */
export function sorted(vpns: Vpns | null) {
  const own = vpns?.all.filter((v) => v.kind === 'wireguard' || v.kind === 'openvpn' || v.kind === 'other') ?? []
  return { own, nets: vpns?.all.filter((v) => !own.includes(v)) ?? [] }
}
/** The one to name first: all traffic goes through it, or it is the first of the list. */
export const mainOf = (on: Vpn[]) => on.find((v) => v.all) ?? on[0]
export const sayWay = (v: Vpn) => (v.silent ? 'It is on, but the server has not answered yet.' : v.all ? 'All that the device sends to the internet goes through it.' : 'Only what is meant for this network goes through it.')

const PROGRAMS = [
  { program: 'wg-quick', name: 'WireGuard', line: 'sudo apt install wireguard-tools' },
  { program: 'openvpn', name: 'OpenVPN', line: 'sudo apt install openvpn' },
  { program: 'tailscale', name: 'Tailscale', line: 'curl -fsSL https://tailscale.com/install.sh | sh' },
  { program: 'zerotier-cli', name: 'ZeroTier', line: 'curl -s https://install.zerotier.com | sudo bash' },
] as const
/** What the device could do with one more program. NetworkManager does WireGuard without one. */
export const missing = (vpns: Vpns) => PROGRAMS.filter((p) => !vpns.has.includes(p.program) && !(p.program === 'wg-quick' && vpns.has.includes('nmcli')))
export const listOf = (names: string[]) => new Intl.ListFormat('en', { type: 'disjunction' }).format(names)

/** The package the device needs before it can take this file. */
export const lacks = (file: VpnFile, vpns: Vpns | null) =>
  file.kind === 'openvpn' ? (vpns?.has.includes('openvpn') ? null : 'openvpn') : vpns?.has.includes('nmcli') || vpns?.has.includes('wg-quick') ? null : 'wireguard-tools'
/** The file names a DNS server, and nothing on the device could use it. */
export const lacksDns = (file: VpnFile, vpns: Vpns | null) => file.dns.length > 0 && !vpns?.has.includes('nmcli') && !vpns?.has.includes('resolvconf')
export const carries = (file: VpnFile) => (file.all ? 'All that goes to the internet' : file.all === null ? 'What the server says' : 'Only what is meant for this network')
