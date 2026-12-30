/** Made-up Wi-Fi, users and folder sizes for the demo. */
import type { Backend, SshError } from './backend'
import type { ByHand } from './probe/address'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const failWith = (kind: SshError['kind'], message: string) => Promise.reject({ kind, message } satisfies SshError)

/** With `strict` only root may search for networks, as on a Pi whose sudo wants a password. */
export function demoPeople(strict = false, passwordGiven = () => true): Pick<Backend, 'wifi' | 'wifiDetails' | 'wifiPassword' | 'editWifi' | 'saveWifi' | 'setWifiPassword' | 'changeWifi' | 'joinWifi' | 'users' | 'addUser' | 'setUserPassword' | 'setAdmin' | 'deleteUser' | 'space'> & { wifiOff(): Promise<string> } {
  interface Saved { id: string; name: string; auto: boolean; used: number; label: string; password: string; hidden: boolean; priority: number; byHand: ByHand | null }
  const saved: Saved[] = [
    { id: 'aaaa-1', name: 'Home Net', auto: true, used: 1766570000, label: 'preconfigured', password: 'right horse staple', hidden: false, priority: 0, byHand: null },
    { id: 'bbbb-2', name: 'My phone', auto: false, used: 0, label: 'My phone', password: '5f'.repeat(32), hidden: false, priority: -10, byHand: null },
  ]
  let active = 'aaaa-1'
  let radio = true
  const facts = (n: Saved) => {
    const [address, router, dns] = n.byHand ? [n.byHand.address, n.byHand.router, n.byHand.dns] : ['192.168.1.42/24', '192.168.1.1', ['192.168.1.1', '1.1.1.1']]
    return [`connection.id:${n.label}`, `connection.autoconnect:${n.auto ? 'yes' : 'no'}`, `connection.autoconnect-priority:${n.priority}`, `connection.timestamp:${n.used}`, `802-11-wireless.ssid:${n.name}`,
      `802-11-wireless.hidden:${n.hidden ? 'yes' : 'no'}`, `802-11-wireless-security.key-mgmt:${n.password ? 'wpa-psk' : ''}`, `ipv4.method:${n.byHand ? 'manual' : 'auto'}`,
      `ipv4.addresses:${n.byHand?.address ?? ''}`, `ipv4.gateway:${n.byHand?.router ?? ''}`, `ipv4.dns:${n.byHand?.dns.join(',') ?? ''}`,
      ...(n.id === active ? [`IP4.GATEWAY:${router}`, ...dns.map((d, i) => `IP4.DNS[${i + 1}]:${d}`), ...(n.byHand ? [] : [`DHCP4.OPTION[1]:expiry = ${Math.floor(Date.now() / 1000) + 70_000}`]),
        'live.device:wlan0', 'live.hardware:d8:3a:dd:01:02:03', `live.address:${address}`, 'live.address:fd12:3456:789a::42/64', 'live.address:fe80::da3a:ddff:fe01:203/64', 'live.country:DE', 'live.saving:on'] : []),
    ].map((line) => `fact:${line}`)
  }
  let found = false
  const nets: [string, number, string, string][] = [
    ['Home Net', 72, 'WPA2 WPA3:36:5180 MHz:270 Mbit/s', '01'], ['Neighbour', 58, 'WPA2:6:2437 MHz:130 Mbit/s', '02'], ['Attic', 44, 'WPA3:44:5220 MHz:540 Mbit/s', '03'], ['Cafe guests', 28, ':11:2462 MHz:54 Mbit/s', '04'],
  ]
  const accounts = [
    { name: 'root', id: 0, home: '/root', groups: 'root', about: 'root' },
    { name: 'pi', id: 1000, home: '/home/pi', groups: 'pi sudo video gpio', about: '' },
    { name: 'anna', id: 1001, home: '/home/anna', groups: 'anna video', about: 'Anna Weiß' },
  ]
  const programs: Record<string, number> = { root: 41, pi: 9, anna: 2 }

  return {
    async wifi(on, scan) {
      if (on.as && !passwordGiven()) return failWith('needsPassword', 'The device asks for your password first')
      const refused = scan && strict && !on.as
      await wait(scan && !refused ? 900 : 120)
      found ||= scan && !refused
      const all = strict && !found ? nets.slice(0, 1) : found ? [...nets, ['Found by scan', 15, 'WPA2:149:5745 MHz:270 Mbit/s', '05'] as const] : nets
      return ['tool:nmcli', `radio:${radio ? 'enabled' : 'disabled'}`, ...(refused ? ['refused:scan'] : []),
        ...(radio ? all : []).map(([name, signal, rest, end]) => `net:${name === saved.find((s) => s.id === active)?.name ? 'yes' : 'no'}:${signal}:${rest}:A4\\:2B\\:8C\\:10\\:22\\:${end}:${name}`),
        ...saved.map((s) => `saved:${s.id}:${s.auto ? 'yes' : 'no'}:${s.used}:${s.name}:${s.label}`),
        ...(radio ? [`active:${active}`, ...saved.filter((s) => s.id === active).flatMap(facts)] : [])].join('\n')
    },
    async wifiDetails(_on, uuid) {
      await wait(120)
      const network = saved.find((s) => s.id === uuid)
      return network ? facts(network).join('\n') : failWith('missing', 'The device no longer has this network')
    },
    async wifiPassword(_on, uuid) {
      await wait(200)
      return saved.find((s) => s.id === uuid)?.password ?? ''
    },
    async editWifi(_on, uuid, { password, ...edit }, copy) {
      await wait(150)
      const old = saved.find((s) => s.id === uuid)!
      const network = copy ? { ...old, id: `dddd-${Date.now()}`, used: 0 } : old
      Object.assign(network, edit, password === null ? {} : { password }, copy ? { auto: false } : {})
      if (copy) saved.push(network)
      return network.id
    },
    async saveWifi(_on, network) {
      await wait(150)
      const id = `cccc-${saved.length + 1}`
      saved.push({ id, ...network, used: 0, label: network.name })
      return id
    },
    async setWifiPassword(_on, uuid, password) {
      await wait(150)
      saved.find((s) => s.id === uuid)!.password = password
    },
    async changeWifi(_on, what, uuid) {
      await wait(150)
      if (what === 'on') { radio = true; return }
      const at = saved.findIndex((s) => s.id === uuid)
      if (at < 0) return
      if (what === 'forget') saved.splice(at, 1)
      else saved[at]!.auto = what === 'auto'
    },
    /** The device has no cable, so it turns its Wi-Fi on again after a while. */
    async wifiOff() {
      radio = false
      setTimeout(() => { radio = true }, 12_000)
      await wait(2500)
      return failWith('unreachable', 'This phone could no longer reach the Pi. The Pi takes the change back by itself within a minute.')
    },
    async joinWifi(_on, uuid) {
      await wait(1800)
      const network = saved.find((s) => s.id === uuid)!
      if (network.name === 'Cafe guests') return { end: 'returned' }
      if (![...nets.map((n) => n[0]), 'Found by scan'].includes(network.name)) return { end: 'outOfReach' }
      if (network.byHand && !network.byHand.address.startsWith('192.168.1.')) return { end: 'returned' }
      if (network.password && !/right|^5f/.test(network.password)) return { end: 'wrongPassword' }
      active = network.id
      network.used = Math.floor(Date.now() / 1000)
      return { end: 'joined' }
    },
    async users() {
      await wait(80)
      return ['me:pi', 'admin:me', 'tool:useradd', ...accounts.map((a) => `user:${a.name}:${a.id}:${a.home}:/bin/bash:${a.groups}:${a.about}`), 'in:pi', ...Object.entries(programs).map(([n, c]) => `runs:${n}:${c}`)].join('\n')
    },
    async addUser(_on, { name, about, admin }) {
      await wait(200)
      accounts.push({ name, id: 1002, home: `/home/${name}`, groups: admin ? `${name} sudo` : name, about })
    },
    async setUserPassword(_on, _name, password) {
      await wait(150)
      if (password.length < 3) return failWith('other', 'The device did not take this password. Try a longer one')
    },
    async setAdmin(_on, name, admin) {
      await wait(150)
      accounts.find((a) => a.name === name)!.groups = admin ? `${name} sudo` : name
    },
    async deleteUser(_on, name, _files, end) {
      await wait(200)
      if (programs[name] && !end) return failWith('changed', String(programs[name]))
      accounts.splice(accounts.findIndex((a) => a.name === name), 1)
    },
    async space() {
      await wait(1400)
      const mb = (n: number, path: string) => `${n * 1024}\t${path}`
      return [mb(4010, '/usr'), mb(2230, '/usr/lib'), mb(1100, '/usr/lib/chromium'), mb(980, '/usr/share'), mb(12, '/etc'), mb(78, '/boot'), mb(3150, '/home'), mb(3080, '/home/pi'), mb(2400, '/home/pi/photos'), mb(410, '/home/pi/hub'), mb(1900, '/var'), mb(620, '/var/log'), mb(600, '/var/log/journal'), mb(1200, '/var/lib'), mb(1050, '/var/lib/docker'), mb(310, '/opt'), mb(190, '/opt/vc'), mb(96, '/usr/local'), mb(140, '/var/cache'), mb(120, '/var/cache/apt'), mb(210, '/home/pi/hub/node_modules'), mb(64, '/home/pi/backup'), mb(38, '/home/anna'), mb(9500, '/')].join('\n')
    },
  }
}
