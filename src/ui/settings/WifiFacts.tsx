import { useEffect, useState, type ReactNode } from 'react'
import { toSshError } from '../../backend'
import type { Lock, Network, WifiDetails } from '../../probe/wifi'
import { maskOf } from '../../probe/address'
import { readPassword } from '../../wifi'
import { Copy, Tile } from './parts'
import { COMPUTER } from '../../system'

const LOCKS: Record<Lock, string> = { open: 'None, open to all', password: 'Password, WPA2 or WPA3', wpa3: 'Password, only WPA3', company: 'User name and password', wep: 'WEP, not safe' }
/** What people read instead of the number the device sorts its networks by. */
export const ORDERS = [{ value: 10, name: 'Before others' }, { value: 0, name: 'Normal' }, { value: -10, name: 'After others' }]
export const orderName = (n: number) => ORDERS.find((o) => o.value === n)?.name ?? `Number ${n}`

const time = (at: number) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: new Date(at).getFullYear() === new Date().getFullYear() ? undefined : 'numeric', hour: '2-digit', minute: '2-digit' }).format(at)
const country = (code: string) => new Intl.DisplayNames('en', { type: 'region' }).of(code) ?? code

/** All that the device knows about a saved network. `network` is what its radio says, if it is on that network. */
export function WifiFacts({ id, details: d, network }: { id: string; details: WifiDetails; network: Network | null }) {
  const live = d.live
  const byHand = d.byHand
  return (
    <section className={network ? 'group wifi-facts live' : 'group wifi-facts'}>
      {d.lock === 'open' ? null : <Password key={id} id={id} />}
      <Facts title="Network">
        <Fact name="Name" copy>{d.name}</Fact>
        <Fact name="Security">{network?.security ? `${LOCKS[d.lock].split(',')[0]}, ${network.security.replace(' ', ' and ')}` : LOCKS[d.lock]}</Fact>
        <Fact name="User name" copy>{d.user}</Fact>
        <Fact name="Joins by itself">{d.auto ? 'Yes' : 'No'}</Fact>
        <Fact name="Order">{orderName(d.priority)}</Fact>
        <Fact name="Hidden network">{d.hidden ? 'Yes' : 'No'}</Fact>
        <Fact name="Last used">{live ? 'Now' : d.lastUsed ? time(d.lastUsed) : 'Never'}</Fact>
        <Fact name="Saved as">{d.label !== d.name && d.label}</Fact>
      </Facts>
      {network && (
        <Facts title="Radio">
          <Fact name="Signal">{network.signal}%</Fact>
          <Fact name="Band">{network.band}{network.channel > 0 && `, channel ${network.channel}`}</Fact>
          <Fact name="Top speed">{network.rate}</Fact>
          <Fact name="Router's radio" copy>{network.station}</Fact>
          <Fact name="Country">{live?.country && country(live.country)}</Fact>
          <Fact name="Power saving">{live?.powerSaving === null || !live ? null : live.powerSaving ? 'On' : 'Off'}</Fact>
        </Facts>
      )}
      <Facts title="Addresses">
        <Fact name="Set">{byHand ? 'By hand' : live?.until ? `By the router, until ${time(live.until)}` : 'By the router'}</Fact>
        <Fact name="IP address" copy>{live?.address ?? byHand?.address.split('/')[0]}</Fact>
        <Fact name="Subnet mask" copy>{live?.mask ?? (byHand && maskOf(Number(byHand.address.split('/')[1])))}</Fact>
        <Fact name="Router" copy>{live?.router ?? byHand?.router}</Fact>
        {(live?.dns ?? byHand?.dns ?? []).map((a, i) => <Fact key={a} name={i ? 'Other DNS server' : 'DNS server'} copy>{a}</Fact>)}
        {live?.ipv6.map((a) => <Fact key={a} name="IPv6 address" copy>{a}</Fact>)}
        <Fact name="Hardware address" copy>{live?.hardware}</Fact>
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
      if (!text) setNote('The device has no password saved for this network.')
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
    if (/^[0-9a-f]{64}$/i.test(text)) setNote('The device keeps only this key, made from the password. The password itself is not on it. The key works in its place.')
  }
  async function copy() {
    if (password) return void navigator.clipboard.writeText(password).then(() => setNote('Copied.'))
    // The Mac only lets a page copy right after a click, so it gets the promise of the text.
    const text = read()
    const blob = text.then((t) => (t ? new Blob([t], { type: 'text/plain' }) : Promise.reject(new Error('nothing to copy'))))
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]).then(() => setNote('Copied.'), async () => { if (await text) setNote(`The ${COMPUTER} did not let the app copy it. Use Show instead.`) })
  }
  return (
    <div className="secret">
      <Tile icon="lock" tint="blue" size={34} />
      <div>
        <small>Password</small>
        <code aria-label={password === null ? 'Hidden' : 'Password'}>{password ?? '••••••••••••'}</code>
        {note && <small role="status">{note}</small>}
      </div>
      {busy && <span className="spinner" />}
      <button className="pill" disabled={busy} onClick={() => (password === null ? void show() : setPassword(null))}>{password === null ? 'Show' : 'Hide'}</button>
      <button className="pill" disabled={busy} onClick={() => void copy()}>Copy</button>
    </div>
  )
}
