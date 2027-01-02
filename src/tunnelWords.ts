/** How both apps speak about the Cloudflare Tunnel. */
import { say } from './language'
import { bytes } from './format'
import { today, type Traffic } from './probe/traffic'
import type { PublicName, Tunnel, Visit } from './probe/tunnel'
import type { TunnelChange, TunnelDoing, TunnelStep } from './tunnel'

const BUSY: Record<TunnelChange, string> = {
  on: say('vpnWords.connecting'), off: say('vpnWords.disconnecting'), pause: say('tunnel.pausing'), resume: say('tunnel.resuming'), remove: say('vpnWords.removing'),
  removeAll: say('vpnWords.removing'), check: say('tunnel.checking'), signIn: say('tunnel.askingCloudflare'), signOut: say('tunnel.signingOut'), count: say('tunnel.startsCounting'),
}
export const sayBusy = (what: TunnelChange) => BUSY[what]

/** How the tunnel is, in a few words. */
export function sayTunnel(t: Tunnel): string {
  if (!t.names.length) return say('tunnel.noAddressYet')
  switch (t.state) {
    case 'on': return say('vpnWords.connected')
    case 'starting': return say('vpnWords.connecting')
    case 'lost': return say('tunnel.noLine')
    case 'gone': return say('tunnel.gone')
    default: return say('tunnel.turnedOff')
  }
}
export const isBad = (t: Tunnel) => t.names.length > 0 && (t.state === 'lost' || t.state === 'gone')

/** How a visit from outside went, and what to do about it. */
const VISITS: Record<Visit, string> = {
  works: say('tunnel.visitWorks'), error: say('tunnel.visitError'), name: say('tunnel.visitName'), lock: say('tunnel.visitLock'),
  tunnel: say('tunnel.visitTunnel'), app: say('tunnel.visitApp'), answer: say('tunnel.visitAnswer'),
}
export const sayVisit = (v: Visit) => VISITS[v]

/** What an address leads to, and if anybody gets through. */
export const sayName = (n: PublicName, t: Tunnel, title: string | undefined) => {
  const to = title ? say('tunnel.toApp', { title, port: n.port }) : say('tunnel.port', { port: n.port })
  return n.on ? (t.state === 'off' ? say('tunnel.toOff', { to }) : to) : say('tunnel.toPaused', { to })
}

export const STEPS: { id: TunnelStep; name: string }[] = [{ id: 'install', name: say('tunnel.stepInstall') }, { id: 'signIn', name: say('tunnel.stepSignIn') }, { id: 'address', name: say('tunnel.stepAddress') }, { id: 'done', name: say('tunnel.stepCheck') }]
export const DOING: Record<TunnelDoing, string> = { install: say('tunnel.installing'), signIn: say('tunnel.askingCloudflare'), look: say('tunnel.looking'), add: say('tunnel.adding'), check: say('tunnel.checking') }

/** What came to one address today, for its line in the list. Of two with the same port, the first one has the numbers of both. */
export function sayToday(t: Traffic | null, n: PublicName, names: PublicName[]): string {
  if (!t?.counts || (n.on && names.find((o) => o.on && o.port === n.port)?.name !== n.name)) return ''
  const { asks, from, to } = today(t, n.name)
  if (!from && !to) return n.on ? say('traffic.nobodyToday') : ''
  return asks === null ? say('traffic.dataToday', { data: bytes(from + to) }) : say('traffic.today', { n: asks, data: bytes(from + to) })
}
