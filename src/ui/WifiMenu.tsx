import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Network } from '../probe/wifi'
import { openSettings, useApp } from '../store'
import { chooseNetwork, loadWifi, otherNetwork, savedAs, useWifi } from '../wifi'
import { Icon, WifiIcon } from './icons'

export const signalWord = (signal: number) => (signal >= 65 ? 'strong' : signal >= 35 ? 'fair' : 'weak')

/** A sign in the menu bar with a small window below it. */
export function Popup({ name, title, sign, side = 'right', onOpen, children }: { name: string; title: string; sign: ReactNode; side?: 'left' | 'right'; onOpen: () => void; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    onOpen()
    const outside = (e: Event) => !box.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    addEventListener('pointerdown', outside, true)
    addEventListener('keydown', onKey)
    return () => {
      removeEventListener('pointerdown', outside, true)
      removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div className="popup-place" ref={box}>
      <button aria-label={name} aria-expanded={open} className={open ? 'open' : ''} title={title} onClick={() => setOpen(!open)}>{sign}</button>
      {open && <div className={`popup ${side}`} role="dialog" aria-label={name}>{children(() => setOpen(false))}</div>}
    </div>
  )
}

export function WifiMenu() {
  const network = useApp((s) => s.info?.network)
  const { wifi, busy, problem, joining } = useWifi()
  if (!network || !(network.wifi || network.cards.some((c) => c.kind === 'wifi'))) return null
  // Until the device answers, show what we knew when we connected.
  const active = wifi ? wifi.active : network.wifi
  return (
    <Popup name="Wi-Fi" title={joining ? `Joining ${joining}…` : active ? `${active.name}, signal ${active.signal}%` : 'Wi-Fi, not connected'} onOpen={() => void loadWifi()}
      sign={joining ? <span className="spinner" /> : <WifiIcon signal={active?.signal ?? 0} />}>
      {(close) => (
        <>
          <header><b>Wi-Fi</b>{busy ? <span className="spinner" /> : wifi?.known && <small>{wifi.on ? 'On' : 'Off'}</small>}</header>
          {active ? (
            <div className="net now"><span className="disc"><WifiIcon signal={active.signal} /></span><span><b>{active.name}</b><small>Connected, {signalWord(active.signal)} signal</small></span></div>
          ) : (
            <p>Not connected to a Wi-Fi network.</p>
          )}
          {joining && <div className="net now"><span className="disc"><span className="spinner" /></span><span><b>{joining}</b><small>Joining. The device may be away for a moment.</small></span></div>}
          {problem && <p className="problem">{problem}</p>}
          {wifi && wifi.nearby.length > 0 && (
            <>
              <h4>Nearby</h4>
              {wifi.nearby.slice(0, 6).map((n) => <Nearby key={n.name} network={n} disabled={joining !== null} choose={() => { close(); chooseNetwork(n.name, n.security) }} />)}
            </>
          )}
          <hr />
          {wifi?.known && <button className="more" onClick={() => { close(); otherNetwork(true) }}>Other network…</button>}
          <button className="more" onClick={() => { close(); openSettings('network') }}>Wi-Fi details…</button>
        </>
      )}
    </Popup>
  )
}

const Nearby = ({ network: n, disabled, choose }: { network: Network; disabled: boolean; choose: () => void }) => (
  <button className="net" disabled={disabled} title={`Join ${n.name}`} onClick={choose}>
    <span>{n.name}</span>{savedAs(n.name) && <small>saved</small>}{n.security && <Icon name="lock" size={13} />}<WifiIcon signal={n.signal} />
  </button>
)
