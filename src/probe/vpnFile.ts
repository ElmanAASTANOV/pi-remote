/**
 * Reads the settings a VPN company or your own server gives out, and writes them anew for the device.
 *
 * Such a file can name commands that root runs at each start. So nothing is passed on as it came: only settings that this
 * list knows get through, and the user sees what was left out.
 */

export interface VpnFile {
  kind: 'wireguard' | 'openvpn'
  server: string
  /** All that goes to the internet goes through it. Null if the server decides. */
  all: boolean | null
  dns: string[]
  /** The server wants a user name and a password. */
  login: boolean
  /** What the device won't get, as in the file. */
  left: string[]
  /** The text for the device. `networkManager` says who looks after it there. */
  write(name: string, networkManager: boolean): string
}

const isKey = (s: string | undefined) => /^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/.test(s ?? '')
const isNumber = (s: string, most: number) => /^\d{1,10}$/.test(s) && Number(s) <= most
const isV4 = (s: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split('.').every((n) => Number(n) < 256)
const isV6 = (s: string) => /^[0-9a-f:]*:[0-9a-f:.]*$/i.test(s) && s.length <= 45
const isHost = (s: string) => /^[A-Za-z0-9]([A-Za-z0-9_.-]{0,252}[A-Za-z0-9])?$/.test(s) || isV6(s)
/** An address with its size, which may be missing. */
function isRange(s: string) {
  const [address = '', size, more] = s.split('/')
  return more === undefined && ((isV4(address) && (size === undefined || isNumber(size, 32))) || (isV6(address) && (size === undefined || isNumber(size, 128))))
}
const sized = (s: string) => (s.includes('/') ? s : `${s}/${isV4(s) ? 32 : 128}`)
const pieces = (s: string) => s.split(',').map((p) => p.trim()).filter(Boolean)
const inside = (host: string) => (host.startsWith('[') ? host.slice(1, -1) : host)

/** Gives back what the file says, or a sentence about what is wrong. */
export function readVpnFile(text: string): VpnFile | string {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!clean.trim()) return 'This is empty'
  if (/^\s*\[(interface|peer)\]/im.test(clean)) return readWireGuard(clean)
  if (/^\s*(client|remote\s|tls-client|<ca>|<connection>)/im.test(clean)) return readOpenVpn(clean)
  return 'This is neither a file for WireGuard nor one for OpenVPN'
}

interface Peer { key: string; shared: string; allowed: string[]; server: string; alive: string }

function readWireGuard(text: string): VpnFile | string {
  const own = { key: '', addresses: [] as string[], dns: [] as string[], search: [] as string[], mtu: '', port: '' }
  const peers: Peer[] = []
  const left: string[] = []
  let peer: Peer | null = null
  let part = ''
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim()
    if (!line) continue
    const head = /^\[(\w+)\]$/.exec(line)?.[1]?.toLowerCase()
    if (head) {
      part = head
      if (head === 'peer') peers.push((peer = { key: '', shared: '', allowed: [], server: '', alive: '' }))
      continue
    }
    const [, name = '', value = ''] = /^(\w+)\s*=\s*(.*)$/.exec(line) ?? []
    const wrong = `The line "${name || line.slice(0, 40)}" is not right`
    if (!name) return wrong
    const key = `${part}.${name.toLowerCase()}`
    switch (key) {
      case 'interface.privatekey': if (!isKey(value)) return 'The private key is not right'; own.key = value; break
      case 'interface.address': if (!pieces(value).every(isRange)) return wrong; own.addresses.push(...pieces(value).map(sized)); break
      case 'interface.dns': for (const d of pieces(value)) { if (isV4(d) || isV6(d)) own.dns.push(d); else if (isHost(d)) own.search.push(d); else return wrong } break
      case 'interface.mtu': if (!isNumber(value, 65535)) return wrong; own.mtu = value; break
      case 'interface.listenport': if (!isNumber(value, 65535)) return wrong; own.port = value; break
      case 'peer.publickey': if (!isKey(value)) return 'The public key is not right'; peer!.key = value; break
      case 'peer.presharedkey': if (!isKey(value)) return 'The preshared key is not right'; peer!.shared = value; break
      case 'peer.allowedips': if (!pieces(value).every(isRange)) return wrong; peer!.allowed.push(...pieces(value).map(sized)); break
      case 'peer.endpoint': {
        const [, host = '', port = ''] = /^(.+):(\d+)$/.exec(value) ?? []
        if (!isHost(inside(host)) || !isNumber(port, 65535)) return wrong
        peer!.server = value
        break
      }
      case 'peer.persistentkeepalive': if (value !== 'off' && !isNumber(value, 65535)) return wrong; peer!.alive = value === 'off' ? '' : value; break
      default: left.push(line.slice(0, 200))
    }
  }
  if (!own.key) return 'The private key is missing'
  if (!own.addresses.length) return 'The address of the device in the VPN is missing'
  if (!peers.length) return 'The part about the server is missing. It starts with [Peer]'
  if (peers.some((p) => !p.key)) return 'The public key of the server is missing'
  if (!peers.some((p) => p.server)) return 'The address of the server is missing. It is in the line "Endpoint"'
  return {
    kind: 'wireguard', server: peers.find((p) => p.server)!.server, dns: own.dns, login: false, left,
    all: peers.some((p) => p.allowed.some((a) => /\/0$/.test(a)) || (p.allowed.includes('0.0.0.0/1') && p.allowed.includes('128.0.0.0/1'))),
    write: (name, networkManager) => (networkManager ? forNetworkManager(name, own, peers) : forWgQuick(own, peers)),
  }
}

type Own = { key: string; addresses: string[]; dns: string[]; search: string[]; mtu: string; port: string }
const some = (key: string, value: string) => (value ? [`${key}=${value}`] : [])

/** As NetworkManager writes it itself when it reads such a file. But it must not connect before the app can watch. */
function forNetworkManager(name: string, own: Own, peers: Peer[]): string {
  const ip = (part: string, six: boolean) => {
    const mine = own.addresses.filter((a) => a.includes(':') === six)
    const dns = mine.length ? own.dns.filter((d) => d.includes(':') === six) : []
    return ['', `[${part}]`, `method=${mine.length ? 'manual' : 'disabled'}`, ...mine.map((a, i) => `address${i + 1}=${a}`),
      ...(dns.length ? [`dns=${dns.join(';')};`, `dns-search=${own.search.length ? own.search.join(';') : '~'};`] : [])]
  }
  return [
    '[connection]', `id=${name}`, 'uuid=', 'type=wireguard', `interface-name=${name}`, 'autoconnect=false', '',
    '[wireguard]', `private-key=${own.key}`, ...some('mtu', own.mtu), ...some('listen-port', own.port),
    ...peers.flatMap((p) => ['', `[wireguard-peer.${p.key}]`, ...some('endpoint', p.server), ...(p.shared ? [`preshared-key=${p.shared}`, 'preshared-key-flags=0'] : []),
      ...(p.allowed.length ? [`allowed-ips=${p.allowed.join(';')};`] : []), ...some('persistent-keepalive', p.alive)]),
    ...ip('ipv4', false), ...ip('ipv6', true), '',
  ].join('\n')
}

const forWgQuick = (own: Own, peers: Peer[]) => [
  '[Interface]', `PrivateKey=${own.key}`, `Address=${own.addresses.join(', ')}`, ...some('DNS', [...own.dns, ...own.search].join(', ')), ...some('MTU', own.mtu), ...some('ListenPort', own.port),
  ...peers.flatMap((p) => ['', '[Peer]', `PublicKey=${p.key}`, ...some('PresharedKey', p.shared), ...some('Endpoint', p.server), ...some('AllowedIPs', p.allowed.join(', ')), ...some('PersistentKeepalive', p.alive)]), '',
].join('\n')

/** What a client may need, without all that names a program, another file or a place to write to. */
const OPENVPN = new Set(`client tls-client pull nobind float proto proto-force remote remote-random remote-random-hostname resolv-retry server-poll-timeout connect-timeout connect-retry connect-retry-max
  rport explicit-exit-notify tun-mtu tun-mtu-extra tun-mtu-max link-mtu fragment mssfix mtu-disc sndbuf rcvbuf socket-flags txqueuelen fast-io persist-key persist-tun topology
  cipher ciphers data-ciphers data-ciphers-fallback ncp-ciphers ncp-disable auth tls-cipher tls-ciphersuites tls-groups tls-version-min tls-version-max tls-cert-profile ecdh-curve key-direction
  remote-cert-tls remote-cert-ku remote-cert-eku ns-cert-type verify-x509-name verify-hash peer-fingerprint x509-username-field compress comp-lzo comp-noadapt allow-compression
  redirect-gateway redirect-private route route-ipv6 route-metric route-delay route-nopull pull-filter dhcp-option block-ipv6 block-outside-dns ifconfig-nowarn allow-recursive-routing
  ping ping-restart ping-exit ping-timer-rem keepalive inactive reneg-sec reneg-bytes reneg-pkts tran-window hand-window tls-timeout replay-window mute-replay-warnings mute verb auth-nocache auth-retry
  auth-token-user push-peer-info key-derivation tls-exit single-session`.split(/\s+/))
const OPENVPN_PARTS = new Set(['ca', 'cert', 'key', 'extra-certs', 'tls-auth', 'tls-crypt', 'tls-crypt-v2', 'dh', 'peer-fingerprint', 'crl-verify'])
/** Without harm if they are missing, so nobody has to hear about them. */
const NOT_NEEDED = new Set(['dev', 'dev-type', 'dev-node', 'auth-user-pass', 'setenv', 'setenv-safe', 'user', 'group', 'script-security', 'status', 'log', 'log-append', 'daemon', 'route-method', 'win-sys', 'register-dns', 'block-outside-dns', 'ignore-unknown-option', 'mode', 'port', 'lport', 'local', 'bind'])

function readOpenVpn(text: string): VpnFile | string {
  const kept: string[] = []
  const left: string[] = []
  const have = new Set<string>()
  let server = ''
  let port = '1194'
  let login = false
  let tap = false
  let all: boolean | null = null
  let connection = false
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim()
    if (!line || /^[#;]/.test(line)) continue
    const part = /^<([a-z0-9-]+)>$/.exec(line)?.[1]
    if (part === 'connection') { connection = true; kept.push(line); continue }
    if (line === '</connection>' && connection) { connection = false; kept.push(line); continue }
    if (part) {
      const end = lines.findIndex((l, n) => n > i && l.trim() === `</${part}>`)
      if (end < 0) return `The end of the part <${part}> is missing`
      if (OPENVPN_PARTS.has(part)) {
        // A line of its own that looks like the end of a part would let more settings in.
        const body = lines.slice(i + 1, end).map((l) => l.trim())
        if (body.some((l) => l.startsWith('<'))) return `The part <${part}> is not right`
        have.add(part)
        kept.push(line, ...body, `</${part}>`)
      } else left.push(line)
      i = end
      continue
    }
    const [word = '', first = '', second = ''] = line.replace(/\s[#;].*$/, '').split(/\s+/)
    const name = word.replace(/^--/, '').toLowerCase()
    if (name === 'remote') {
      if (!isHost(first) || (second && !isNumber(second, 65535))) return `The line "${line.slice(0, 60)}" is not right`
      server ||= second ? `${first}:${second}` : first
    }
    if (name === 'port' || name === 'rport') {
      if (!isNumber(first, 65535)) return `The line "${line.slice(0, 60)}" is not right`
      port = first
      // On the device it may not choose the port it sends from, which "port" would do too.
      if (name === 'port') kept.push(`rport ${port}`)
    }
    if (name === 'dev' || name === 'dev-type') tap ||= first.startsWith('tap')
    if (name === 'redirect-gateway') all = true
    if (name === 'secret') return 'This file uses one shared key, which newer versions of OpenVPN no longer take'
    if (name === 'auth-user-pass') login = true
    else if (OPENVPN_PARTS.has(name) && first && first !== '[inline]') {
      return `This needs the file "${first.slice(0, 60)}" too. Ask for one file with all in it, often called "unified" or "inline"`
    } else if (OPENVPN.has(name)) kept.push(line)
    else if (!NOT_NEEDED.has(name) && !(OPENVPN_PARTS.has(name) && first === '[inline]')) left.push(line.slice(0, 200))
  }
  if (connection) return 'The end of the part <connection> is missing'
  if (!server) return 'The address of the server is missing. It is in the line "remote"'
  if (!have.has('ca') && !have.has('peer-fingerprint')) return 'The certificate of the server is missing. It is in the part <ca>'
  return {
    kind: 'openvpn', server: /:\d+$/.test(server) ? server : `${server}:${port}`, all, dns: [], login, left,
    // The card gets the name of the VPN, so the app finds it again.
    write: (name) => [`dev ${name}`, `dev-type ${tap ? 'tap' : 'tun'}`, 'script-security 1', ...(login ? [`auth-user-pass ${name}.login`, 'auth-retry none'] : []), ...kept.filter((l) => !(login && /^(--)?auth-retry\s/.test(l))), ''].join('\n'),
  }
}

/** A name for the card of the VPN, from the name of its file. */
export const nameFrom = (file: string) => file.replace(/\.[^.]*$/, '').normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 15).replace(/[-_]+$/, '')
export function nameProblem(name: string, taken: string[]): string | null {
  if (!name) return 'Give it a name'
  if (name.length > 15) return 'The name has 15 characters at most, as Linux wants it'
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) return 'The name can only have plain letters, digits, - and _, and starts with a letter or digit'
  if (/^(all|default|lo)$/.test(name)) return 'Linux keeps this name for itself'
  return taken.some((t) => t.toLowerCase() === name.toLowerCase()) ? `There is already a VPN called ${name}` : null
}
/** The number of a ZeroTier network. */
export const isZeroTierId = (s: string) => /^[0-9a-f]{16}$/i.test(s)
