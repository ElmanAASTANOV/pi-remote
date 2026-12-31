import { useEffect, useState, type ReactNode } from 'react'
import { whole } from '../../format'
import { list, LOCALE, say } from '../../language'
import { toSshError } from '../../backend'
import type { Lock, Network, WifiDetails } from '../../probe/wifi'
import { maskOf } from '../../probe/address'
import { readPassword } from '../../wifi'
import { Copy, Tile } from './parts'

const LOCKS: Record<Lock, string> = { open: say('wifiFacts.noneOpenAll'), password: say('wifiFacts.passwordWpa2OrWpa3'), wpa3: say('wifiFacts.passwordOnlyWpa3'), company: say('wifiFacts.userNamePassword'), wep: say('wifiFacts.wepNotSafe') }
/** The same without what comes after it, for a network that tells more itself. */
const SHORT: Record<Lock, string> = { open: say('wifiFacts.lockNone'), password: say('wifiFacts.lockPassword'), wpa3: say('wifiFacts.lockPassword'), company: say('wifiFacts.lockCompany'), wep: 'WEP' }
/** What people read instead of the number the device sorts its networks by. */
export const ORDERS = [{ value: 10, name: say('wifiFacts.beforeOthers') }, { value: 0, name: say('wifiFacts.normal') }, { value: -10, name: say('wifiFacts.afterOthers') }]
export const orderName = (n: number) => ORDERS.find((o) => o.value === n)?.name ?? say('wifiFacts.number', { n })

const time = (at: number) => new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: new Date(at).getFullYear() === new Date().getFullYear() ? undefined : 'numeric', hour: '2-digit', minute: '2-digit' }).format(at)
const country = (code: string) => new Intl.DisplayNames(LOCALE, { type: 'region' }).of(code) ?? code

/** All that the device knows about a saved network. `network` is what its radio says, if it is on that network. */
export function WifiFacts({ id, details: d, network }: { id: string; details: WifiDetails; network: Network | null }) {
  const live = d.live
  const byHand = d.byHand
  return (
    <section className={network ? 'group wifi-facts live' : 'group wifi-facts'}>
      {d.lock === 'open' ? null : <Password key={id} id={id} />}
      <Facts title={say('wifiFacts.network')}>
        <Fact name={say('wifiFacts.name')} copy>{d.name}</Fact>
        <Fact name={say('wifiFacts.security')}>{network?.security ? say('wifiFacts.lockKind', { lock: SHORT[d.lock], kind: list(network.security.split(' ')) }) : LOCKS[d.lock]}</Fact>
        <Fact name={say('wifiFacts.userName')} copy>{d.user}</Fact>
        <Fact name={say('wifiFacts.joinsByItself')}>{d.auto ? say('wifiFacts.yes') : say('wifiFacts.no')}</Fact>
        <Fact name={say('wifiFacts.order')}>{orderName(d.priority)}</Fact>
        <Fact name={say('wifiFacts.hiddenNetwork')}>{d.hidden ? say('wifiFacts.yes') : say('wifiFacts.no')}</Fact>
        <Fact name={say('wifiFacts.lastUsed')}>{live ? say('wifiFacts.now') : d.lastUsed ? time(d.lastUsed) : say('wifiFacts.never')}</Fact>
        <Fact name={say('wifiFacts.savedAs')}>{d.label !== d.name && d.label}</Fact>
      </Facts>
      {network && (
        <Facts title={say('wifiFacts.radio')}>
          <Fact name={say('wifiFacts.signal')}>{whole(network.signal)}</Fact>
          <Fact name={say('wifiFacts.band')}>{network.channel > 0 ? say('wifiFacts.channel', { band: network.band, channel: network.channel }) : network.band}</Fact>
          <Fact name={say('wifiFacts.topSpeed')}>{network.rate}</Fact>
          <Fact name={say('wifiFacts.routersRadio')} copy>{network.station}</Fact>
          <Fact name={say('wifiFacts.country')}>{live?.country && country(live.country)}</Fact>
          <Fact name={say('wifiFacts.powerSaving')}>{live?.powerSaving === null || !live ? null : live.powerSaving ? say('wifiFacts.on') : say('wifiFacts.off')}</Fact>
        </Facts>
      )}
      <Facts title={say('wifiFacts.addresses')}>
        <Fact name={say('wifiFacts.set')}>{byHand ? say('wifiFacts.byHand') : live?.until ? say('wifiFacts.byRouterUntil', { until: time(live.until) }) : say('wifiFacts.byRouter')}</Fact>
        <Fact name={say('wifiFacts.ipAddress')} copy>{live?.address ?? byHand?.address.split('/')[0]}</Fact>
        <Fact name={say('wifiFacts.subnetMask')} copy>{live?.mask ?? (byHand && maskOf(Number(byHand.address.split('/')[1])))}</Fact>
        <Fact name={say('wifiFacts.router')} copy>{live?.router ?? byHand?.router}</Fact>
        {(live?.dns ?? byHand?.dns ?? []).map((a, i) => <Fact key={a} name={i ? say('wifiFacts.otherDnsServer') : say('wifiFacts.dnsServer')} copy>{a}</Fact>)}
        {live?.ipv6.map((a) => <Fact key={a} name={say('wifiFacts.ipv6Address')} copy>{a}</Fact>)}
        <Fact name={say('wifiFacts.hardwareAddress')} copy>{live?.hardware}</Fact>
      </Facts>
    </section>
  )
}

const Facts = ({ title, children }: { title: string; children: ReactNode }) => <div><h4>{title}</h4><dl>{children}</dl></div>

/** Left out when the device gave no value. */
function Fact({ name, copy, children }: { name: string; copy?: boolean; children: ReactNode }) {
  if (children === null || children === undefined || children === false || children === '') return null
  return <div><dt>{name}</dt><dd><span>{children}</span>{copy && typeof children === 'string' && <Copy text={children} />}</dd></div>
}

/** Dots, until somebody asks. Then the device is asked, and the answer goes away again after a minute. */
function Password({ id }: { id: string }) {
  const [password, setPassword] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  useEffect(() => {
    if (password === null) return
    const timer = setTimeout(() => setPassword(null), 60_000)
    return () => clearTimeout(timer)
  }, [password])

  async function read() {
    setBusy(true)
    setNote(null)
    try {
      const text = await readPassword(id)
      if (!text) setNote(say('wifiFacts.deviceHasNoPassword'))
      return text
    } catch (e) {
      const { kind, message } = toSshError(e)
      if (kind !== 'stopped') setNote(message)
      return ''
    } finally {
      setBusy(false)
    }
  }
  async function show() {
    const text = await read()
    if (!text) return
    setPassword(text)
    // Raspberry Pi Imager stores only this key.
    if (/^[0-9a-f]{64}$/i.test(text)) setNote(say('wifiFacts.deviceKeepsOnlyKey'))
  }
  async function copy() {
    if (password) return void navigator.clipboard.writeText(password).then(() => setNote(say('wifiFacts.copied')))
    // The Mac only lets a page copy right after a click, so it gets the promise of the text.
    const text = read()
    const blob = text.then((t) => (t ? new Blob([t], { type: 'text/plain' }) : Promise.reject(new Error(say('wifiFacts.nothingCopy')))))
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]).then(() => setNote(say('wifiFacts.copied')), async () => { if (await text) setNote(say('wifiFacts.didNotLetApp')) })
  }
  return (
    <div className="secret">
      <Tile icon="lock" tint="blue" size={34} />
      <div>
        <small>{say('wifiFacts.password')}</small>
        <code aria-label={password === null ? say('wifiFacts.hidden') : say('wifiFacts.password')}>{password ?? '••••••••••••'}</code>
        {note && <small role="status">{note}</small>}
      </div>
      {busy && <span className="spinner" />}
      <button className="pill" disabled={busy} onClick={() => (password === null ? void show() : setPassword(null))}>{password === null ? say('wifiFacts.show') : say('wifiFacts.hide')}</button>
      <button className="pill" disabled={busy} onClick={() => void copy()}>{say('wifiFacts.copy')}</button>
    </div>
  )
}
