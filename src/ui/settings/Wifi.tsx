import { useEffect } from 'react'
import { whole } from '../../format'
import { LOCALE, rich, say } from '../../language'
import type { DeviceInfo, NetworkCard } from '../../probe/read'
import type { SavedNetwork } from '../../probe/wifi'
import { showMenu } from '../../store'
import { aboutNearby, askToForget, changeSaved, chooseNetwork, joinSaved, loadWifi, otherNetwork, showNetwork, turnOn, useWifi } from '../../wifi'
import { Icon, WifiIcon } from '../icons'
import { strength } from '../WifiMenu'
import { Copy, MoreAddresses, State, Switch } from './parts'
import { WifiFacts } from './WifiFacts'

const day = (at: number) => new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }).format(at)

const SIGNAL = { strong: 'wifi.signalStrong', fair: 'wifi.signalFair', weak: 'wifi.signalWeak' } as const

/** The Wi-Fi of the device: what it is connected to, what is in reach, and what it has saved. */
export function Wifi({ network, card }: { network: NonNullable<DeviceInfo['network']>; card: NetworkCard | undefined }) {
  const { wifi, busy, problem, search, joining, details } = useWifi()
  const inUse = wifi?.saved.find((s) => s.id === wifi.activeId)
  const all = inUse && details[inUse.id]
  useEffect(() => void loadWifi(), [])
  const active = wifi?.active
  const about = aboutNearby({ wifi, search, busy })
  // Until the device answers, show what we knew when we connected.
  const now = wifi ? active : network.wifi
  const address = all?.live?.address ?? card?.ipv4[0]
  const saved = new Set(wifi?.saved.map((s) => s.name))
  return (
    <>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {wifi && !wifi.known && <p className="note">{say('wifi.deviceDoesNotUse')}</p>}
      <section className={now ? 'signal-card' : 'signal-card none'}>
        <Waves signal={joining ? 0 : (now?.signal ?? 0)} busy={joining !== null} />
        <div>
          <small>{say('network.wiFi')}{card && <> <span className="card-name">{card.name}</span></>}</small>
          <h3>{joining ? say('wifi.joining', { joining }) : (now?.name ?? (wifi && !wifi.on ? say('wifi.turnedOff') : say('wifi.notConnected')))}</h3>
          {joining ? <p>{say('wifi.deviceMayBeOut')}</p>
            : now ? <p>{say(SIGNAL[strength(now.signal)], { signal: now.signal })}</p>
              : wifi && !wifi.on ? <button className="pill" onClick={() => void turnOn()}>{say('wifi.turnWiFi')}</button> : <p>{say('wifi.chooseNetworkBelow')}</p>}
          {active && !joining && (
            <p className="chips">
              <span>{active.security ? <><Icon name="lock" size={12} /> {active.security}</> : say('wifi.openOthersCanRead')}</span>
              <span>{active.band}</span>{active.channel > 0 && <span>{say('wifi.channel', { channel: active.channel })}</span>}<span>{active.rate}</span>
            </p>
          )}
          {address && now && !joining && <p className="address small">{address}<Copy text={address} /></p>}
          {card && !joining && !all && <MoreAddresses card={card} />}
        </div>
      </section>

      {inUse && all && !joining && (
        <>
          <h3 className="over">{rich('wifi.passwordSettingsChange', { link: (words) => <button className="pill" onClick={() => showNetwork('change', inUse)}>{words}</button> })}</h3>
          <WifiFacts id={inUse.id} details={all} network={active ?? null} />
        </>
      )}

      {!wifi && busy && <div className="reading"><span className="spinner" /> {say('wifi.readingNetworksAroundDevice')}</div>}
      {wifi?.known && (
        <>
          <h3 className="over">{say('wifi.networksNearby')} <button className="pill" disabled={busy !== null} onClick={() => void loadWifi(true)}>{busy === 'scanning' ? <><span className="spinner" /> {say('wifi.searching')}</> : search ? say('wifi.searchAgain') : say('wifi.search')}</button></h3>
          <ul className="group nets">
            {wifi.nearby.map((n) => (
              <li key={n.name}>
                <span className="disc"><WifiIcon signal={n.signal} size={17} /></span>
                <span className="net-text"><b>{n.name}</b><small>{[n.security || say('wifi.openAll'), n.band, whole(n.signal)].filter(Boolean).join(', ')}</small></span>
                {saved.has(n.name) && <small className="tag">{say('wifi.saved')}</small>}
                {!saved.has(n.name) && joining !== n.name && <button className="pill" title={say('wifi.setUpDeviceWithout')} onClick={() => chooseNetwork(n.name, n.security, false)}>{say('wifi.save2')}</button>}
                {joining === n.name ? <span className="spinner" /> : <button className="pill" disabled={joining !== null} onClick={() => chooseNetwork(n.name, n.security)}>{say('wifi.join')}</button>}
              </li>
            ))}
            {about && <li><span className="net-text"><b>{about.title}</b><small>{about.note}</small></span></li>}
          </ul>
          <h3 className="over">{say('wifi.savedDevice')} <small>{say('wifi.withSwitchDeviceJoins')}</small><button className="pill" onClick={() => otherNetwork(false)}>{say('wifi.addNetwork')}</button></h3>
          <ul className="group nets">
            {wifi.saved.map((n) => <Saved key={n.id} network={n} active={n.id === wifi.activeId} busy={joining !== null} />)}
            {wifi.saved.length === 0 && <li><span className="net-text"><small>{say('wifi.noneYetCanAdd')}</small></span></li>}
          </ul>
        </>
      )}
    </>
  )
}

function Saved({ network: n, active, busy }: { network: SavedNetwork; active: boolean; busy: boolean }) {
  return (
    <li>
      <span className={active ? 'disc on' : 'disc'}><Icon name={active ? 'check' : 'wifi'} size={16} /></span>
      <button className="net-text" title={say('wifi.showPasswordAllSettings')} onClick={() => showNetwork('details', n)}><b>{n.name}</b><small>{[n.label && say('wifi.savedAs', { label: n.label }), active ? '' : n.lastUsed ? say('wifi.lastUsed', { lastUsed: day(n.lastUsed) }) : say('wifi.neverUsed')].filter(Boolean).join(', ')}</small></button>
      {active && <State good>{say('wifi.inUse')}</State>}
      {!active && <button className="pill" disabled={busy} onClick={() => joinSaved(n)}>{say('wifi.join')}</button>}
      <Switch on={n.auto} label={say('wifi.joinByItself2', { name: n.name })} onChange={(on) => void changeSaved(n, on ? 'auto' : 'manual')} />
      <button className="round" aria-label={say('wifi.moreFor', { name: n.name })} onClick={(e) => showMenu(e, [{ label: say('wifi.passwordSettings'), run: () => showNetwork('details', n) }, { label: say('wifi.change'), disabled: busy, run: () => showNetwork('change', n) }, null, { label: say('wifi.forget'), disabled: busy, run: () => askToForget(n) }])}><Icon name="dots" size={15} /></button>
    </li>
  )
}

/** The signal as large bows. While the device joins a network, they light up one after the other. */
function Waves({ signal, busy }: { signal: number; busy: boolean }) {
  const steps = [1, 30, 50, 70]
  return (
    <svg className={busy ? 'waves busy' : 'waves'} viewBox="0 0 120 96" aria-hidden="true">
      {steps.map((from, i) => i === 0
        ? <circle key={i} cx="60" cy="80" r="7" className={signal >= from ? 'on' : ''} />
        : <path key={i} d={`M${60 - 20 * i * 0.94} ${80 - 20 * i * 0.72} A${22 * i + 4} ${22 * i + 4} 0 0 1 ${60 + 20 * i * 0.94} ${80 - 20 * i * 0.72}`} className={signal >= from ? 'on' : ''} />)}
    </svg>
  )
}
