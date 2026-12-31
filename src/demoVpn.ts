/**
 * Made-up VPNs for the demo. ?vpn=none has none and no program for them, =on starts connected, =cut cuts the Mac off when one connects,
 * =via comes in over Tailscale, =signin has to sign in to Tailscale first, =silent has a server that never answers.
 */
import type { Backend, SshError, Target } from './backend'
import { say } from './language'

interface Fake { name: string; how: 'nm' | 'openvpn'; on: boolean; auto: boolean; address: string; all: boolean }
const fail = (message: string, kind: SshError['kind'] = 'other') => Promise.reject({ kind, message } satisfies SshError)
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

export function demoVpn(needsRoot: (on: Target) => [SshError['kind'], string] | null) {
  const how = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('vpn')
  const uuid = (n: number) => `${String(n).repeat(8)}-aaaa-4bbb-8ccc-dddddddddddd`
  const mine = new Map<string, Fake>(how === 'none' ? [] : [
    [`nm:${uuid(1)}`, { name: 'Berlin', how: 'nm', on: how === 'on' || how === 'silent', auto: false, address: '10.7.0.2', all: true }],
    ['unit:openvpn-client@Office.service', { name: 'Office', how: 'openvpn', on: false, auto: true, address: '10.8.0.6', all: false }],
  ])
  let tailscale: 'Running' | 'Stopped' | 'NeedsLogin' = how === 'signin' ? 'NeedsLogin' : 'Running'
  let asked = 0
  let number = 2

  const facts = () => {
    if (asked && Date.now() - asked > 9000) { tailscale = 'Running'; asked = 0 }
    const card = (ifname: string, info_kind: string | undefined, address: string, bytes: number) => ({ ifname, linkinfo: { info_kind }, addr_info: [{ family: 'inet', local: address, scope: 'global' }], stats64: { rx: { bytes } } })
    const on = [...mine.values()].filter((v) => v.on)
    return [
      `@from 192.168.1.5 50000 ${how === 'via' ? '100.90.1.2' : '192.168.1.20'} 22`, '@links',
      JSON.stringify([card('wlan0', undefined, '192.168.1.20', 9e6), ...on.map((v) => card(v.name, v.how === 'nm' ? 'wireguard' : 'tun', v.address, how === 'silent' ? 0 : 48_000)), ...(how !== 'none' && tailscale === 'Running' ? [card('tailscale0', 'tun', '100.90.1.2', 5e5)] : [])]),
      `@way ${on.find((v) => v.all)?.name ?? 'wlan0'}`, '@has nmcli', ...(how === 'none' ? [] : ['@has openvpn', '@has tailscale']),
      '@nm', ...[...mine].filter(([, v]) => v.how === 'nm').map(([id, v]) => `${id}:wireguard:${v.auto ? 'yes' : 'no'}:${v.on ? v.name : ''}:${v.on ? 'activated' : ''}:${v.name}`),
      '@units', ...[...mine].filter(([, v]) => v.how === 'openvpn').map(([id, v]) => `${id}:${v.on ? 'active' : 'inactive'}:${v.auto ? 'enabled' : 'disabled'}`),
      '@peers', `@time ${Math.floor(Date.now() / 1000)}`,
      ...(how === 'none' ? [] : ['@tailscale active', JSON.stringify({ BackendState: tailscale, AuthURL: '', Self: { TailscaleIPs: tailscale === 'Running' ? ['100.90.1.2'] : [] }, CurrentTailnet: { Name: 'tail1234.ts.net' } })]),
    ].join('\n')
  }

  const tool: Backend['tool'] = async (on, name, args, input) => {
    if (name === 'vpn-facts') return facts()
    const no = needsRoot(on)
    if (no) return fail(no[1], no[0])
    const [what = '', id = ''] = args
    await wait(name === 'vpn' && what === 'up' ? 1800 : 700)
    if (name === 'vpn-signin') {
      asked = Date.now()
      return 'https://login.tailscale.com/a/demo123\n'
    }
    if (name === 'vpn-add') {
      mine.set(what === 'openvpn' ? `unit:openvpn-client@${id}.service` : `nm:${uuid(number++)}`, { name: id, how: what === 'openvpn' ? 'openvpn' : 'nm', on: false, auto: false, address: `10.9.0.${number}`, all: /0\.0\.0\.0\/0|redirect-gateway/.test(input ?? '') })
      return ''
    }
    if (name === 'vpn-remove') {
      if (what === 'tailscale') tailscale = 'NeedsLogin'
      else mine.delete(what)
      return ''
    }
    if (what === 'up' && how === 'cut') return wait(2500).then(() => fail(`This ${say('word.computer')} could no longer reach the Pi, so the Pi took the change back.`, 'unreachable'))
    if (id === 'tailscale') { tailscale = what === 'up' ? 'Running' : 'Stopped'; return '' }
    const v = mine.get(id)
    if (!v) return fail('The device no longer has this VPN')
    if (what === 'up' || what === 'down') v.on = what === 'up'
    else v.auto = what === 'auto'
    return ''
  }
  return tool
}
