/** How the device does, at a glance. The tiles fill up as far as the thing they stand for. */
import { useEffect, useState, type CSSProperties } from 'react'
import { age, bytes, span } from '../../src/format'
import { useMonitor, type MonitorPage } from '../../src/monitor'
import { askToRestart, askToShutDown } from './careful'
import { phaseText, titleOf } from '../../src/probe/services'
import { useServices } from '../../src/services'
import { leaveDevice, refresh, useApp } from '../../src/store'
import { useWallpaper } from '../../src/wallpaper'
import { explain } from '../../src/ui/errors'
import { BoardView } from '../../src/ui/BoardView'
import { Icon, type IconName } from '../../src/ui/icons'
import { Picture } from '../../src/ui/Wallpaper'
import { mainOf, SIGNS } from '../../src/vpnWords'
import { connected } from '../../src/probe/vpn'
import { useVpn } from '../../src/vpn'
import { Lost } from './Devices'
import { startGlance, stopGlance, useGlance } from './glance'
import { open, showTab } from './nav'
import { buzz, copy, IconButton, Next, Row, Scroll, showActions } from './parts'
import { losesAnswers } from './phone'
import { RefreshBar } from './Refresh'
import { useList } from './Services'

export const powerActions = () => showActions({
  title: useApp.getState().info!.host,
  note: useApp.getState().device!.name,
  items: [
    { label: 'Read again', icon: 'refresh', run: () => void refresh() },
    { label: 'Restart', icon: 'power', run: askToRestart },
    { label: 'Shut down', icon: 'power', bad: true, run: askToShutDown },
    null,
    { label: 'Other devices', icon: 'leave', note: 'Disconnects from this one', run: leaveDevice },
  ],
})

const shortModel = (model: string | null) => model?.replace(/^Raspberry /, '').replace(/ Rev [\d.]+$/, '') ?? null

function useNow(every: number) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(timer)
  }, [every])
  return now
}

export function Home() {
  const { info, live, takenAt, reading, error, device, away, login, hostKey } = useApp()
  const wallpaper = useWallpaper((s) => s.id)
  const now = useNow(10_000)
  const off = useGlance((s) => s.off)
  if (!info || !device) return null
  const running = info.bootedAt ? info.clock.now + (now - takenAt) - info.bootedAt : null
  const waits = login || hostKey
  const problem = error && !waits && explain(error, device)
  const state = away ? 'Restarting' : reading ? 'Reading…' : waits ? 'Waits for you' : problem ? 'Not reachable' : live ? 'Connected' : 'Last seen'
  return (
    <Scroll className={off ? 'home is-off' : 'home'} onRefresh={refresh}>
      <div className="scene tall">
        <Picture id={wallpaper === 'own' ? 'dusk' : wallpaper} />
        <div className="scene-top"><span className={problem || away ? 'state bad' : reading || !live ? 'state old' : 'state'} role="status"><i />{state}</span><VpnSign /><IconButton icon="dots" label="Restart, shut down and more" onClick={powerActions} /></div>
        <div className="scene-board"><BoardView model={info.model} /></div>
      </div>
      <div className="over-scene">
        <header className="who"><h1>{info.host}</h1><p>{[shortModel(info.model) ?? info.os, running !== null && !off && `on for ${span(running)}`].filter(Boolean).join(', ')}</p></header>
        {away && <p className="strip restart-strip"><i className="spinner" /><span>{away.gone ? 'It is starting again. This page comes back by itself.' : 'It is shutting its programs down.'}</span></p>}
        {problem && !away && losesAnswers(error!.message) && <section className="card lost-card"><Lost device={device} again={() => void refresh()} /></section>}
        {problem && !away && !losesAnswers(error!.message) && <div className="problem" role="alert"><b>{problem.title}</b><p>{problem.advice}</p><button className="soft" onClick={() => void refresh()}>Try again</button></div>}
        <Vitals />
        <RefreshBar />
        <Running />
        <Reach />
        <p className="footnote">{live ? `Read ${age(now - takenAt)}` : `From ${age(now - takenAt)}`}. Pull down to read again.</p>
      </div>
    </Scroll>
  )
}

/** The VPN or virtual network in use. Without one there is nothing to see. */
function VpnSign() {
  const { vpns, busy } = useVpn()
  const live = useApp((s) => s.live && !s.away)
  const on = connected(vpns)
  const first = mainOf(on)
  if (!first || !live) return null
  return (
    <button className="state vpn-sign" aria-label={`VPN: ${on.map((v) => v.name).join(', ')}. Show more`} onClick={() => { buzz(8); open({ is: 'vpn' }) }}>
      {busy?.what === 'up' || busy?.what === 'down' ? <em className="spinner small" /> : <Icon name={SIGNS[first.kind]} size={18} />}<span>{first.name}</span>{on.length > 1 && <small>+{on.length - 1}</small>}
    </button>
  )
}

/** While the device is off, the level runs out and the number rolls down to 0. The styles do the rolling. */
function Vital({ name, icon, amount, unit = '%', note, part, high = 0.9, to }: { name: string; icon: IconName; amount: number | null; unit?: string; note: string; part: number | null; high?: number; to: MonitorPage }) {
  const off = useGlance((s) => s.off)
  const shown = off ? 0 : amount === null ? null : Math.round(amount)
  const full = off || part === null ? 0 : Math.max(0, Math.min(1, part))
  const bad = part !== null && full >= high
  return (
    <button className={bad ? 'vital high' : 'vital'} style={{ '--part': full } as CSSProperties} onClick={() => { buzz(8); useMonitor.setState({ page: to, log: null }); open({ is: 'monitor' }) }} aria-label={off ? `${name}: no reading. Show more` : `${name}: ${shown === null ? 'no reading' : shown + unit}, ${note}${bad ? ', high' : ''}. Show more`}>
      <i className="level" />
      <span className="vital-name"><Icon name={icon} size={20} />{name}{bad && <em>High</em>}</span>
      {shown === null ? <b>–</b> : <b className="rolls" style={{ '--n': shown } as CSSProperties}>{unit}</b>}<small>{off ? 'no reading' : note}</small>
    </button>
  )
}

function Vitals() {
  const info = useApp((s) => s.info!)
  const { live, takenAt } = useApp()
  const away = useApp((s) => !!s.away)
  const now = useGlance((s) => s.now)
  const { every, paused } = useMonitor()
  // Whoever pulls the page down reads anew, also what comes only then.
  useEffect(() => {
    if (!live || away) return
    const check = () => (document.hidden ? stopGlance() : startGlance(every, paused))
    check()
    document.addEventListener('visibilitychange', check)
    return () => { document.removeEventListener('visibilitychange', check); stopGlance() }
  }, [live, away, every, paused, paused && takenAt])
  const disk = now?.disk ?? info.volumes.find((v) => v.mount === '/') ?? info.volumes[0]
  const busy = now?.cpu ?? null
  const memory = now?.memory ?? info.memory
  const heat = now?.heat ?? info.temperature
  return (
    <div className="vitals">
      <Vital name="Processor" icon="cpu" amount={busy && busy * 100} note={info.cores ? `${info.cores} ${info.cores === 1 ? 'core' : 'cores'}` : 'in use'} part={busy} to="cpu" />
      <Vital name="Memory" icon="memory" amount={memory && (1 - memory.available / memory.total) * 100} note={memory ? `${bytes(memory.available, 1024)} free` : ''} part={memory && 1 - memory.available / memory.total} to="memory" />
      <Vital name="Storage" icon="storage" amount={disk ? (disk.used / (disk.used + disk.free)) * 100 : null} note={disk ? `${bytes(disk.free)} free` : ''} part={disk ? disk.used / (disk.used + disk.free) : null} to="storage" />
      <Vital name="Heat" icon="heat" amount={heat} unit="°" note={heat === null ? 'no sensor' : 'slows down at 80°'} part={heat === null ? null : heat / 85} high={0.88} to="cpu" />
    </div>
  )
}

/** Your services, those with trouble first. */
function Running() {
  const { stoker, list } = useServices()
  const off = useGlance((s) => s.off)
  useList(true)
  if (!stoker?.version || !list) return null
  const bad = (p: string) => p === 'failed' || p === 'waiting'
  const all = list.services.toSorted((a, b) => Number(bad(b.phase)) - Number(bad(a.phase)))
  const on = all.filter((s) => s.phase === 'running').length
  return (
    <section className="card">
      <button className="card-head" onClick={() => showTab('services')}><h2>Services</h2><small>{all.length ? `${off ? 0 : on} of ${all.length} run` : 'None yet'}</small><Next /></button>
      {all.slice(0, 3).map((s) => (
        <Row key={s.name} lead={<i className={`dot is-${off ? 'stopped' : s.phase}`} />} title={titleOf(s)} note={off ? 'Off, as long as the device is' : s.message && bad(s.phase) ? s.message : phaseText(s)} onClick={() => open({ is: 'service', name: s.name }, 'services')} />
      ))}
    </section>
  )
}

function Reach() {
  const info = useApp((s) => s.info!)
  const cards = info.network?.cards.filter((c) => c.up && c.ipv4.length) ?? []
  if (!cards.length) return null
  return (
    <section className="card">
      <div className="card-head"><h2>Network</h2></div>
      {cards.slice(0, 3).map((c) => {
        const address = c.ipv4[0]!.replace(/\/.*/, '')
        return <Row key={c.name} lead={<span className="row-sign"><Icon name={c.kind === 'wifi' ? 'wifi' : c.kind === 'cable' ? 'cable' : 'mesh'} size={22} /></span>} title={address} note={c.kind === 'wifi' && info.network?.wifi ? `${info.network.wifi.name}, signal ${info.network.wifi.signal}%` : c.name} end={<IconButton icon="copy" label={`Copy ${address}`} onClick={() => copy(address, 'Address copied')} />} />
      })}
    </section>
  )
}
