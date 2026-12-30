import { expect, test } from 'vitest'
import { readDetails, readWifi } from './wifi'

const text = String.raw`tool:nmcli
radio:enabled
net:no:64:WPA2:1:2412 MHz:130 Mbit/s:A4\:2B\:8C\:10\:22\:30:Home\:Net 5G
net:yes:72:WPA2 WPA3:36:5180 MHz:270 Mbit/s:A4\:2B\:8C\:10\:22\:31:Home\:Net 5G
net:no:20:WPA2:11:2462 MHz:54 Mbit/s:00\:1D\:AA\:01\:02\:0A:
net:no:28::11:2462 MHz:54 Mbit/s:00\:1D\:AA\:01\:02\:09:Cafe \\ guests
net:no:41:WPA2:6:5975 MHz:130 Mbit/s:00\:1D\:AA\:01\:02\:03:Neighbour
net:no:12:WPA2:6:2437 MHz:130 Mbit/s:00\:1D\:AA\:01\:02\:04:Neighbour
saved:c-3:no:0:My phone:Phone\: hotspot
saved:a-1:yes:1766570000:Home\:Net 5G:preconfigured
saved:b-2:yes:5:Same:Same
`

test('reads networks, their names and what is saved', () => {
  const wifi = readWifi(text)
  expect(wifi).toMatchObject({ known: true, on: true })
  expect(wifi.active).toEqual({
    name: 'Home:Net 5G', active: true, signal: 72, security: 'WPA2 WPA3', channel: 36, band: '5 GHz', rate: '270 Mbit/s', station: 'A4:2B:8C:10:22:31',
  })
  // The strongest first, each name once, and neither hidden ones nor the one in use.
  expect(wifi.nearby.map((n) => [n.name, n.signal, n.band, n.security])).toEqual([
    ['Neighbour', 41, '6 GHz', 'WPA2'],
    ['Cafe \\ guests', 28, '2.4 GHz', ''],
  ])
  expect(wifi.saved).toEqual([
    { id: 'a-1', name: 'Home:Net 5G', label: 'preconfigured', auto: true, lastUsed: 1766570000_000 },
    { id: 'b-2', name: 'Same', label: null, auto: true, lastUsed: 5000 },
    { id: 'c-3', name: 'My phone', label: 'Phone: hotspot', auto: false, lastUsed: null },
  ])
})

test('sees that the device did not search', () => {
  expect(readWifi('tool:nmcli\nradio:enabled\nrefused:scan\n').refused).toBe(true)
  expect(readWifi(text).refused).toBe(false)
})

test('copes with a device that says little', () => {
  expect(readWifi('')).toEqual({ known: false, refused: false, on: false, active: null, nearby: [], saved: [], activeId: null, details: null })
  expect(readWifi('tool:nmcli\nradio:disabled\n')).toMatchObject({ known: true, on: false, active: null })
})

const facts = `active:a-1
fact:connection.id:preconfigured
fact:connection.autoconnect:yes
fact:connection.autoconnect-priority:10
fact:connection.timestamp:1766570000
fact:802-11-wireless.ssid:Home:Net 5G
fact:802-11-wireless.hidden:no
fact:802-11-wireless-security.key-mgmt:wpa-psk
fact:ipv4.method:auto
fact:ipv4.addresses:
fact:IP4.GATEWAY:192.168.1.1
fact:IP4.DNS[1]:192.168.1.1
fact:IP4.DNS[2]:1.1.1.1
fact:DHCP4.OPTION[1]:dhcp_lease_time = 864000
fact:DHCP4.OPTION[2]:expiry = 1767000000
fact:live.device:wlan0
fact:live.hardware:d8:3a:dd:01:02:03
fact:live.address:192.168.1.42/24
fact:live.address:fe80::1/64
fact:live.country:DE
fact:live.saving:on`

test('reads all settings of the network in use', () => {
  const wifi = readWifi(facts)
  expect(wifi.activeId).toBe('a-1')
  expect(wifi.details).toEqual({
    name: 'Home:Net 5G', label: 'preconfigured', lock: 'password', user: null, auto: true, priority: 10, hidden: false, lastUsed: 1766570000_000, byHand: null,
    live: { card: 'wlan0', hardware: 'D8:3A:DD:01:02:03', address: '192.168.1.42', mask: '255.255.255.0', ipv6: ['fe80::1'], router: '192.168.1.1', dns: ['192.168.1.1', '1.1.1.1'], until: 1767000000_000, country: 'DE', powerSaving: true },
  })
})

test('reads a saved network that is not in use, with an address set by hand', () => {
  const about = (...more: string[]) => readDetails(['connection.id:Hut', '802-11-wireless.ssid:Hut', ...more].map((l) => `fact:${l}`).join('\n'))
  expect(about('ipv4.method:manual', 'ipv4.addresses:192.168.1.50/24', 'ipv4.gateway:192.168.1.1', 'ipv4.dns:192.168.1.1,1.1.1.1')).toMatchObject({ live: null, lock: 'open', lastUsed: null, byHand: { address: '192.168.1.50/24', router: '192.168.1.1', dns: ['192.168.1.1', '1.1.1.1'] } })
  expect(['sae', 'wpa-eap', 'none', 'owe'].map((k) => about(`802-11-wireless-security.key-mgmt:${k}`)!.lock)).toEqual(['wpa3', 'company', 'wep', 'open'])
  expect(readDetails('')).toBeNull()
})
