import { expect, test } from 'vitest'
import { isZeroTierId, nameFrom, nameProblem, readVpnFile, type VpnFile } from './vpnFile'

const KEY = 'yAnz5TF+lXXJte14tji3zlMNq+hd2rYUIgJBgB3fBmk='
const PEER = 'xTIBA5rboUvnH4htodjb6e697QjLERt1NAB4mZqp8Dg='
const WG = `\uFEFF[Interface]\r
# mine
PrivateKey = ${KEY}\r
Address = 10.7.0.2/32, fd00::2/128
DNS = 10.7.0.1, home.lan
MTU = 1380
PostUp = touch /tmp/ran; curl evil
Table = off

[Peer]
PublicKey=${PEER}
AllowedIPs = 0.0.0.0/0, ::/0
Endpoint = vpn.example.com:51820
PersistentKeepalive = 25
`
const file = (text: string) => readVpnFile(text) as VpnFile

test('writes WireGuard for NetworkManager, without its commands', () => {
  const f = file(WG)
  expect(f).toMatchObject({ kind: 'wireguard', server: 'vpn.example.com:51820', all: true, dns: ['10.7.0.1'], login: false, left: ['PostUp = touch /tmp/ran; curl evil', 'Table = off'] })
  expect(f.write('Berlin', true)).toBe(`[connection]
id=Berlin
uuid=
type=wireguard
interface-name=Berlin
autoconnect=false

[wireguard]
private-key=${KEY}
mtu=1380

[wireguard-peer.${PEER}]
endpoint=vpn.example.com:51820
allowed-ips=0.0.0.0/0;::/0;
persistent-keepalive=25

[ipv4]
method=manual
address1=10.7.0.2/32
dns=10.7.0.1;
dns-search=home.lan;

[ipv6]
method=manual
address1=fd00::2/128
`)
})

test('writes WireGuard for wg-quick', () => {
  const text = file(WG).write('Berlin', false)
  expect(text).toContain('DNS=10.7.0.1, home.lan\n')
  expect(text).not.toMatch(/PostUp|Table|evil/)
  expect(file(text).write('x', true)).toBe(file(WG).write('x', true))
})

test('says what is wrong with a file', () => {
  const says = (from: string | RegExp, to: string) => readVpnFile(WG.replace(from, to))
  expect(says(KEY, 'abc')).toBe('The private key is not right')
  expect(says(`PrivateKey = ${KEY}`, '')).toBe('The private key is missing')
  expect(says(/Endpoint.*/, '')).toMatch(/address of the server is missing/)
  expect(says('10.7.0.2/32', '10.7.0.2/33')).toBe('The line "Address" is not right')
  expect(says('vpn.example.com:51820', 'a b;c:1')).toBe('The line "Endpoint" is not right')
  expect(says(/\[Peer\][^]*/, '')).toMatch(/\[Peer\]/)
  expect(readVpnFile(' \n')).toBe('This is empty')
  expect(readVpnFile('hello')).toMatch(/neither/)
  expect(says('0.0.0.0/0, ::/0', '10.7.0.0/24')).toMatchObject({ all: false })
})

const OVPN = `client
dev tun
proto udp
remote vpn.example.com 1194
port 1195
auth-user-pass
script-security 2
up "/bin/sh -c 'touch /tmp/ran'"
--down /tmp/x
plugin /tmp/evil.so
config /etc/shadow
log /etc/passwd
redirect-gateway def1
remote-cert-tls server
<ca>
-----BEGIN CERTIFICATE-----
AAAA
-----END CERTIFICATE-----
</ca>
<up>
/bin/evil
</up>
verb 3
`

test('lets only known settings of OpenVPN through', () => {
  const f = file(OVPN)
  expect(f).toMatchObject({ kind: 'openvpn', server: 'vpn.example.com:1194', all: true, login: true, left: [`up "/bin/sh -c 'touch /tmp/ran'"`, '--down /tmp/x', 'plugin /tmp/evil.so', 'config /etc/shadow', '<up>'] })
  expect(f.write('Office', true)).toBe(`dev Office
dev-type tun
script-security 1
auth-user-pass Office.login
auth-retry none
client
proto udp
remote vpn.example.com 1194
rport 1195
redirect-gateway def1
remote-cert-tls server
<ca>
-----BEGIN CERTIFICATE-----
AAAA
-----END CERTIFICATE-----
</ca>
verb 3
`)
})

test('refuses OpenVPN files that need more', () => {
  expect(readVpnFile(OVPN.replace(/<ca>[^]*<\/ca>/, 'ca my-ca.crt'))).toMatch(/needs the file "my-ca.crt"/)
  expect(readVpnFile(OVPN.replace(/<ca>[^]*<\/ca>/, ''))).toMatch(/certificate of the server is missing/)
  expect(readVpnFile(OVPN.replace('</ca>', ''))).toMatch(/end of the part <ca>/)
  expect(readVpnFile(OVPN.replace('AAAA', '<up>'))).toMatch(/part <ca> is not right/)
  expect(readVpnFile(`${OVPN}secret static.key`)).toMatch(/one shared key/)
})

test('takes names that Linux can give a network card', () => {
  expect([nameFrom('My VPN (Köln).ovpn'), nameFrom('wg0.conf'), nameFrom('--.conf'), nameFrom('a-very-long-name-for-it.conf')]).toEqual(['My-VPN-Ko-ln', 'wg0', '', 'a-very-long-nam'])
  expect(nameProblem('Berlin', ['berlin'])).toMatch(/already/)
  expect([nameProblem('wg0', []), nameProblem('default', []), nameProblem('a b', []), nameProblem('', [])].map(Boolean)).toEqual([false, true, true, true])
  expect([isZeroTierId('8056c2e21c000001'), isZeroTierId('8056')]).toEqual([true, false])
})
