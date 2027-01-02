/** Reads what src-tauri/src/tools/tunnel-facts.sh prints: the Cloudflare Tunnel of this app, and those that somebody set up by hand. */

/** An address on the internet that leads to an app of the device. */
export interface PublicName { name: string; scheme: 'http' | 'https'; port: number; on: boolean }
export type TunnelState = 'on' | 'starting' | 'off'
  /** It was there, and no line to Cloudflare stands now. */
  | 'lost'
  /** Cloudflare no longer knows it. */
  | 'gone'

export interface Tunnel {
  /** This kind of device can run Cloudflare's program. */
  fits: boolean
  /** The version of Cloudflare's program, if it is there. */
  program: string | null
  /** Null until there is a tunnel. */
  state: TunnelState | null
  domain: string | null
  names: PublicName[]
  /** Names whose DNS entry is still at Cloudflare. */
  left: string[]
  /** The sign-in is there. */
  signed: boolean
  /** The domain that somebody chose there, as far as Cloudflare says so. */
  signedFor: string | null
  /** Somebody signs in right now. */
  signing: boolean
  /** Tunnels that others set up, only to see. No unit means that a program runs by itself, such as in a container. */
  others: { unit: string | null; on: boolean; names: string[] }[]
  ports: { port: number; program: string }[]
  /** Only root may see the sign-in and the programs. */
  hidden: boolean
}

export function readTunnel(out: string): Tunnel {
  const t: Tunnel = { fits: true, program: null, state: null, domain: null, names: [], left: [], signed: false, signedFor: null, signing: false, others: [], ports: [], hidden: false }
  let part = ''
  let lines = 0
  let active = ''
  for (const line of out.split('\n')) {
    const [, name, rest = ''] = /^@([a-z]+)(?: (.*))?$/.exec(line) ?? []
    if (name) {
      part = name
      if (name === 'board') t.fits = false
      else if (name === 'program') t.program = rest || '?'
      else if (name === 'domain') t.domain = rest || null
      else if (name === 'state') { active = rest.split(' ')[0]!; t.state = 'off' }
      else if (name === 'lines') lines = Number(rest) || 0
      else if (name === 'gone') t.state = 'gone'
      else if (name === 'signed') { t.signed = true; t.signedFor = rest || null }
      else if (name === 'signing') t.signing = true
      else if (name === 'hidden') t.hidden = true
      else if (name === 'other') { const [unit, state] = rest.split(' '); t.others.push({ unit: unit === '-' ? null : unit!, on: state === 'active', names: [] }) }
    } else if (!line) continue
    else if (part === 'addresses') {
      const [address, scheme, port, on] = line.split(' ')
      if (on) t.names.push({ name: address!, scheme: scheme === 'https' ? 'https' : 'http', port: Number(port), on: on === 'on' })
    } else if (part === 'left') t.left.push(line)
    else if (part === 'other') t.others.at(-1)!.names.push(line)
    else if (part === 'ports') {
      const [port, ...program] = line.split(' ')
      t.ports.push({ port: Number(port), program: program.join(' ') })
    }
  }
  // systemd says "active" from the first connection on, also when the internet is gone since.
  if (t.state === 'off') t.state = active === 'active' ? (lines > 0 ? 'on' : 'lost') : /^(activating|reloading)$/.test(active) ? 'starting' : 'off'
  t.ports.sort((a, b) => a.port - b.port)
  return t
}

/** Programs that never have a page for a browser, or that nobody should open to the internet. */
const NEVER = /^(sshd|dropbear|cloudflared|smbd|nmbd|cupsd|rpcbind|systemd.*|dnsmasq|named|avahi.*|mysqld|mariadbd|postgres|redis-server|mongod|mosquitto|stoker|flue|x11vnc|Xvnc|Xtigervnc|wayvnc|xrdp|master|exim4|containerd|dockerd)$/
const NEVER_PORTS = new Set([21, 22, 23, 25, 53, 111, 139, 445, 631, 2375, 3306, 3389, 5432, 5900, 6379, 27017])
/** The ports that may have a website. The device asks each before it gets an address. */
export const mayBePublic = (t: Tunnel) => t.ports.filter((p) => !NEVER.test(p.program) && !NEVER_PORTS.has(p.port))

/** "music" and "example.com" make a whole name. An empty one means the domain itself. */
export const fullName = (label: string, domain: string) => [label.trim().toLowerCase(), domain.trim().toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, '').replace(/[/.]+$/, '')].filter(Boolean).join('.')
const PART = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/
export const isLabel = (label: string) => label.trim() === '' || PART.test(label.trim().toLowerCase())
export const isDomain = (domain: string) => { const parts = fullName('', domain).split('.'); return parts.length > 1 && parts.every((p) => PART.test(p)) && !domain.endsWith('.local') }
/** A name made from that of an app: "My Music!" becomes "my-music". */
export const labelFrom = (title: string) => title.normalize('NFKD').replace(/ə/gi, 'e').replace(/ı/g, 'i').replace(/ß/g, 'ss').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '')

/** What the device said about a port. */
export interface Look { scheme: 'http' | 'https'; /** It asks for a password, as far as one sees from outside. */ login: boolean; title: string }
export function readLook(out: string): Look {
  const value = (name: string) => new RegExp(`^${name} (.*)$`, 'm').exec(out)?.[1]?.trim() ?? ''
  return { scheme: value('scheme') === 'https' ? 'https' : 'http', login: value('login') === 'yes', title: value('title') }
}

/** How a visit from outside went. */
export type Visit = 'works' | 'error' | 'name' | 'lock' | 'tunnel' | 'app' | 'answer'
export function readVisit(out: string): Visit {
  const [is, more = ''] = out.trim().split(' ')
  if (is === 'yes') return Number(more) >= 500 ? 'error' : 'works'
  return (['name', 'lock', 'tunnel', 'app'] as const).find((v) => v === more) ?? 'answer'
}
