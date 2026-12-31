/** How both apps speak about VPNs. */
import { say } from './language'
import { since } from './format'
import { isForeign, KINDS, type Vpn, type VpnKind, type Vpns } from './probe/vpn'
import type { VpnFile } from './probe/vpnFile'
import type { IconName } from './ui/icons'
import type { VpnChange } from './vpn'

export const SIGNS: Record<VpnKind, IconName> = { wireguard: 'vpn', openvpn: 'vpn', tailscale: 'mesh', zerotier: 'mesh', other: 'network' }
const DOING: Record<VpnChange, string> = { up: say('vpnWords.connecting'), down: say('vpnWords.disconnecting'), auto: say('vpnWords.saving'), manual: say('vpnWords.saving'), remove: say('vpnWords.removing'), signIn: say('vpnWords.askingTailscale') }

/** How it is, in a few words. */
export function sayState(v: Vpn, doing?: VpnChange | null): string {
  if (doing) return DOING[doing]
  switch (v.state) {
    case 'on': return v.silent ? say('vpnWords.butNoAnswerFrom') : say('vpnWords.connected')
    case 'starting': return say('vpnWords.connecting')
    case 'failed': return v.kind === 'zerotier' ? say('vpnWords.networkWasNotFound') : say('vpnWords.lastTryFailed')
    case 'stopped': return say('vpnWords.serviceDoesNotRun')
    case 'signIn': return say('vpnWords.notSigned')
    case 'waiting': return say('vpnWords.waitsUntilOwnerNetwork')
    case 'off': return say('vpnWords.notConnected')
  }
}

export const isOn = (v: Vpn) => v.state === 'on' || v.state === 'starting' || v.state === 'waiting'
/** ZeroTier has no switch of its own: the device is in the network or not. */
export const canSwitch = (v: Vpn) => !isForeign(v) && v.kind !== 'zerotier' && v.state !== 'signIn' && v.state !== 'waiting'

/** Its kind, network and server, as far as its name does not say them. */
export const factsOf = (v: Vpn) => [
  KINDS[v.kind] !== v.name && KINDS[v.kind], v.kind === 'zerotier' && v.network !== v.name ? v.network : v.kind === 'tailscale' ? v.network : null, v.server,
  v.heard !== null && (v.heard < 5 ? say('vpnWords.heardNow') : say('vpnWords.heard', { span: since(v.heard * 1000) })),
].filter(Boolean).join(', ')

/** The VPNs, and apart from them the networks of your own devices. */
export function sorted(vpns: Vpns | null) {
  const own = vpns?.all.filter((v) => v.kind === 'wireguard' || v.kind === 'openvpn' || v.kind === 'other') ?? []
  return { own, nets: vpns?.all.filter((v) => !own.includes(v)) ?? [] }
}
/** The one to name first: all traffic goes through it, or it is the first of the list. */
export const mainOf = (on: Vpn[]) => on.find((v) => v.all) ?? on[0]
export const sayWay = (v: Vpn) => (v.silent ? say('vpnWords.butServerHasNot') : v.all ? say('vpnWords.allDeviceSendsInternet') : say('vpnWords.onlyWhatMeantNetwork'))

const PROGRAMS = [
  { program: 'wg-quick', name: 'WireGuard', line: 'sudo apt install wireguard-tools' },
  { program: 'openvpn', name: 'OpenVPN', line: 'sudo apt install openvpn' },
  { program: 'tailscale', name: 'Tailscale', line: 'curl -fsSL https://tailscale.com/install.sh | sh' },
  { program: 'zerotier-cli', name: 'ZeroTier', line: 'curl -s https://install.zerotier.com | sudo bash' },
] as const
/** What the device could do with one more program. NetworkManager does WireGuard without one. */
export const missing = (vpns: Vpns) => PROGRAMS.filter((p) => !vpns.has.includes(p.program) && !(p.program === 'wg-quick' && vpns.has.includes('nmcli')))

/** The package the device needs before it can take this file. */
export const lacks = (file: VpnFile, vpns: Vpns | null) =>
  file.kind === 'openvpn' ? (vpns?.has.includes('openvpn') ? null : 'openvpn') : vpns?.has.includes('nmcli') || vpns?.has.includes('wg-quick') ? null : 'wireguard-tools'
/** The file names a DNS server, and nothing on the device could use it. */
export const lacksDns = (file: VpnFile, vpns: Vpns | null) => file.dns.length > 0 && !vpns?.has.includes('nmcli') && !vpns?.has.includes('resolvconf')
export const carries = (file: VpnFile) => (file.all ? say('vpnWords.allGoesInternet') : file.all === null ? say('vpnWords.whatServerSays') : say('vpnWords.onlyWhatMeantNetwork2'))
