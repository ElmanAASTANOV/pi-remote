import { useEffect, useRef, useState, type ReactNode } from 'react'
import { say } from '../language'
import type { Network } from '../probe/wifi'
import { openSettings, useApp } from '../store'
import { chooseNetwork, loadWifi, otherNetwork, savedAs, useWifi } from '../wifi'
import { Icon, WifiIcon } from './icons'

const CONNECTED = { strong: 'wifiMenu.connectedStrong', fair: 'wifiMenu.connectedFair', weak: 'wifiMenu.connectedWeak' } as const
export const strength = (signal: number) => (signal >= 65 ? 'strong' : signal >= 35 ? 'fair' : 'weak')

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
    <Popup name={say('wifiMenu.wiFi')} title={joining ? say('wifiMenu.joining', { joining }) : active ? say('wifiMenu.signal', { name: active.name, signal: active.signal }) : say('wifiMenu.wiFiNotConnected')} onOpen={() => void loadWifi()}
      sign={joining ? <span className="spinner" /> : <WifiIcon signal={active?.signal ?? 0} />}>
      {(close) => (
        <>
          <header><b>{say('wifiMenu.wiFi')}</b>{busy ? <span className="spinner" /> : wifi?.known && <small>{wifi.on ? say('wifiMenu.on') : say('wifiMenu.off')}</small>}</header>
          {active ? (
            <div className="net now"><span className="disc"><WifiIcon signal={active.signal} /></span><span><b>{active.name}</b><small>{say(CONNECTED[strength(active.signal)])}</small></span></div>
          ) : (
            <p>{say('wifiMenu.notConnectedWiFi')}</p>
          )}
          {joining && <div className="net now"><span className="disc"><span className="spinner" /></span><span><b>{joining}</b><small>{say('wifiMenu.joiningDeviceMayBe')}</small></span></div>}
          {problem && <p className="problem">{problem}</p>}
          {wifi && wifi.nearby.length > 0 && (
            <>
              <h4>{say('wifiMenu.nearby')}</h4>
              {wifi.nearby.slice(0, 6).map((n) => <Nearby key={n.name} network={n} disabled={joining !== null} choose={() => { close(); chooseNetwork(n.name, n.security) }} />)}
            </>
          )}
          <hr />
          {wifi?.known && <button className="more" onClick={() => { close(); otherNetwork(true) }}>{say('wifiMenu.otherNetwork')}</button>}
          <button className="more" onClick={() => { close(); openSettings('network') }}>{say('wifiMenu.wiFiDetails')}</button>
        </>
      )}
    </Popup>
  )
}

const Nearby = ({ network: n, disabled, choose }: { network: Network; disabled: boolean; choose: () => void }) => (
  <button className="net" disabled={disabled} title={say('wifiMenu.join', { name: n.name })} onClick={choose}>
    <span>{n.name}</span>{savedAs(n.name) && <small>{say('wifiMenu.saved')}</small>}{n.security && <Icon name="lock" size={13} />}<WifiIcon signal={n.signal} />
  </button>
)
