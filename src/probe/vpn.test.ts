import { expect, test } from 'vitest'
import { connected, readVpns, type Vpn } from './vpn'

const card = (ifname: string, info_kind: string, local: string, bytes = 100) => ({ ifname, linkinfo: { info_kind }, addr_info: [{ family: 'inet', local, scope: 'global' }, { family: 'inet6', local: 'fe80::1', scope: 'link' }], stats64: { rx: { bytes } } })
const text = (links: object[], ...lines: string[]) => `@from 192.168.1.5 50000 192.168.1.20 22\n@links\n${JSON.stringify(links)}\n@way wlan0\n${lines.join('\n')}\n`
const of = (all: Vpn[], name: string) => all.find((v) => v.name === name)!
const A = '11111111-2222-4333-8444-555555555555'
const B = '21111111-2222-4333-8444-555555555555'

test('reads the VPNs of NetworkManager', () => {
  const { all, has, hidden } = readVpns(text([card('eth0', '', '192.168.1.20'), card('berlin', 'wireguard', '10.7.0.2', 0), card('tun0', 'tun', '10.8.0.6')],
    '@has nmcli', '@nm', `nm:${A}:wireguard:no:berlin:activated:Berlin\\: the \\\\ big one`, `more:${A}::10.7.0.2/32`, `nm:${B}:vpn:yes:eth0:activated:Work`, `more:${B}:org.freedesktop.NetworkManager.openvpn:10.8.0.6/24`, `nm:3:wireguard:yes:::Off`, `nm:4:wireguard:yes:x:activating:Soon`))
  expect(has).toEqual(['nmcli'])
  expect(hidden).toBe(false)
  expect(of(all, 'Berlin: the \\ big one')).toMatchObject({ id: `nm:${A}`, kind: 'wireguard', state: 'on', card: 'berlin', addresses: ['10.7.0.2'], auto: false, silent: true, all: false, via: false })
  expect(of(all, 'Work')).toMatchObject({ kind: 'openvpn', state: 'on', card: 'tun0', auto: true, silent: false })
  expect([of(all, 'Off').state, of(all, 'Soon').state]).toEqual(['off', 'starting'])
  expect(all).toHaveLength(4) // the cards are not there a second time
})

test('reads services, and does not call one that starts stopped', () => {
  const { all, hidden } = readVpns(text([card('wg0', 'wireguard', '10.6.0.2'), card('tun0', 'tun', '10.8.0.2')], '@hidden', '@units',
    'unit:wg-quick@wg0.service:active:enabled', 'unit:openvpn-client@work.service:active:disabled', 'unit:openvpn@old.service:activating:enabled-runtime', 'unit:openvpn-client@bad.service:failed:disabled',
    '@peers', 'heard:wg0\tKEY\t1000', 'heard:wg0\tKEY2\t0', 'server:wg0\tKEY\t203.0.113.9:51820', 'server:wg0\tKEY2\t(none)', '@time 1042').replace('@way wlan0', '@way wg0'))
  expect(hidden).toBe(true)
  expect(of(all, 'wg0')).toMatchObject({ state: 'on', auto: true, all: true, heard: 42, server: '203.0.113.9:51820', card: 'wg0' })
  expect(of(all, 'work')).toMatchObject({ state: 'on', card: 'tun0', addresses: ['10.8.0.2'] })
  expect([of(all, 'old').state, of(all, 'bad').state]).toEqual(['starting', 'failed'])
})

test('reads Tailscale and ZeroTier', () => {
  const tail = (service: string, status: string) => readVpns(text([], '@nm', `@tailscale ${service}`, status)).all[0]
  expect(tail('active', '{\n"BackendState": "NeedsLogin",\n"AuthURL": "https://login.tailscale.com/a/1"}')).toMatchObject({ state: 'signIn', link: 'https://login.tailscale.com/a/1' })
  expect([tail('active', '')!.state, tail('activating', '')!.state, tail('inactive', '')!.state, tail('active', '{"BackendState":"Stopped"}')!.state]).toEqual(['starting', 'starting', 'stopped', 'off'])
  const { all, at } = readVpns(text([card('tailscale0', 'tun', '100.90.1.2'), card('ztabc', 'tun', '10.147.1.5')],
    '@tailscale active', '{"BackendState":"Running","Self":{"TailscaleIPs":["100.90.1.2","fd7a::1"]},"CurrentTailnet":{"Name":"me@example.com"}}',
    '@zerotier active', '[{"id":"8056c2e21c000001","name":"earth","status":"OK","portDeviceName":"ztabc","assignedAddresses":["10.147.1.5/24"]},{"id":"8056c2e21c000002","name":"","status":"ACCESS_DENIED"}]').replace('192.168.1.20 22', '::ffff:100.90.1.2 22'))
  expect(at).toBe('100.90.1.2')
  expect(all.map((v) => [v.id, v.state, v.via])).toEqual([['tailscale', 'on', true], ['zerotier:8056c2e21c000001', 'on', false], ['zerotier:8056c2e21c000002', 'waiting', false]])
  expect(connected({ all, has: [], hidden: false, at }).map((v) => v.name)).toEqual(['Tailscale', 'earth'])
})

test('shows tunnels of other programs, but no bridges, and survives nonsense', () => {
  const { all } = readVpns(text([card('docker0', 'bridge', '172.17.0.1'), card('nordlynx', 'wireguard', '10.5.0.2'), card('tun9', 'tun', '')]))
  expect(all.map((v) => [v.id, v.auto])).toEqual([['link:nordlynx', null]])
  expect(readVpns('')).toEqual({ all: [], has: [], hidden: false, at: null })
  expect(readVpns('@links\n{"a"\n@tailscale active\nnot json\n@zerotier active\n{}').all).toHaveLength(1)
})

test('remembers how this computer comes in when root asks', () => {
  const root = text([card('wg0', 'wireguard', '10.6.0.2')], '@units', 'unit:wg-quick@wg0.service:active:disabled').replace(/@from.*/, '@from ')
  expect(readVpns(root).all[0]!.via).toBe(false)
  expect(readVpns(root, '10.6.0.2').all[0]!.via).toBe(true)
})
