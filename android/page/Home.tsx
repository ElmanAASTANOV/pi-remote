/** How the device does, at a glance. The tiles fill up as far as the thing they stand for. */
import { useEffect, useState, type CSSProperties } from 'react'
import { age, bytes, span } from '../../src/format'
import { useMonitor, type MonitorPage } from '../../src/monitor'
import { askToRestart, askToShutDown } from '../../src/power'
import { phaseText, titleOf } from '../../src/probe/services'
import { leaveServices, openServices, useServices } from '../../src/services'
import { leaveDevice, refresh, useApp } from '../../src/store'
import { useWallpaper } from '../../src/wallpaper'
import { explain } from '../../src/ui/errors'
import { BoardView } from '../../src/ui/BoardView'
import { Icon, type IconName } from '../../src/ui/icons'
import { Picture } from '../../src/ui/Wallpaper'
import { Lost } from './Devices'
import { open, showTab } from './nav'
import { buzz, copy, IconButton, Next, Row, Scroll, showActions } from './parts'
import { losesAnswers } from './phone'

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
  if (!info || !device) return null
  const running = info.bootedAt ? info.clock.now + (now - takenAt) - info.bootedAt : null
  const waits = login || hostKey
  const problem = error && !waits && explain(error, device)
  const state = away ? 'Restarting' : reading ? 'Reading…' : waits ? 'Waits for you' : problem ? 'Not reachable' : live ? 'Connected' : 'Last seen'
  return (
    <Scroll className="home" onRefresh={refresh}>
      <div className="scene tall">
        <Picture id={wallpaper === 'own' ? 'dusk' : wallpaper} />
        <div className="scene-top"><span className={problem || away ? 'state bad' : reading || !live ? 'state old' : 'state'} role="status"><i />{state}</span><IconButton icon="dots" label="Restart, shut down and more" onClick={powerActions} /></div>
        <div className="scene-board"><BoardView model={info.model} /></div>
      </div>
      <div className="over-scene">
        <header className="who"><h1>{info.host}</h1><p>{[shortModel(info.model) ?? info.os, running !== null && `on for ${span(running)}`].filter(Boolean).join(', ')}</p></header>
        {away && <p className="strip"><i className="spinner" /><span>{away.gone ? 'It is starting again. This page comes back by itself.' : 'It is shutting its programs down.'}</span></p>}
        {problem && !away && losesAnswers(error!.message) && <section className="card lost-card"><Lost device={device} again={() => void refresh()} /></section>}
        {problem && !away && !losesAnswers(error!.message) && <div className="problem" role="alert"><b>{problem.title}</b><p>{problem.advice}</p><button className="soft" onClick={() => void refresh()}>Try again</button></div>}
        <Vitals />
        <Running />
        <Reach />
        <p className="footnote">{live ? `Read ${age(now - takenAt)}` : `From ${age(now - takenAt)}`}. Pull down to read again.</p>
      </div>
    </Scroll>
  )
}

function Vital({ name, icon, value, note, part, high = 0.9, to }: { name: string; icon: IconName; value: string; note: string; part: number | null; high?: number; to: MonitorPage }) {
  const full = part === null ? 0 : Math.max(0, Math.min(1, part))
  const bad = part !== null && full >= high
  return (
    <button className={bad ? 'vital high' : 'vital'} style={{ '--part': full } as CSSProperties} onClick={() => { buzz(8); useMonitor.setState({ page: to, log: null }); open({ is: 'monitor' }) }} aria-label={`${name}: ${value}, ${note}${bad ? ', high' : ''}. Show more`}>
      <i className="level" />
      <span className="vital-name"><Icon name={icon} size={20} />{name}{bad && <em>High</em>}</span>
      <b>{value}</b><small>{note}</small>
    </button>
  )
}

function Vitals() {
  const info = useApp((s) => s.info!)
  const disk = info.volumes.find((v) => v.mount === '/') ?? info.volumes[0]
  const load = info.load[0] !== undefined && info.cores ? info.load[0] / info.cores : null
  const memory = info.memory
  return (
    <div className="vitals">
      <Vital name="Processor" icon="cpu" value={load === null ? '–' : `${Math.round(load * 100)}%`} note={info.cores ? `${info.cores} ${info.cores === 1 ? 'core' : 'cores'}, last minute` : 'last minute'} part={load} to="cpu" />
      <Vital name="Memory" icon="memory" value={memory ? `${Math.round((1 - memory.available / memory.total) * 100)}%` : '–'} note={memory ? `${bytes(memory.available, 1024)} free` : ''} part={memory && 1 - memory.available / memory.total} to="memory" />
      <Vital name="Storage" icon="storage" value={disk ? `${Math.round((disk.used / (disk.used + disk.free)) * 100)}%` : '–'} note={disk ? `${bytes(disk.free)} free` : ''} part={disk ? disk.used / (disk.used + disk.free) : null} to="storage" />
      <Vital name="Heat" icon="heat" value={info.temperature === null ? '–' : `${Math.round(info.temperature)}°`} note={info.temperature === null ? 'no sensor' : 'slows down at 80°'} part={info.temperature === null ? null : info.temperature / 85} high={0.88} to="cpu" />
    </div>
  )
}

/** Your services, those with trouble first. */
function Running() {
  const { stoker, list } = useServices()
  const live = useApp((s) => s.live)
  useEffect(() => {
    if (!live) return
    void openServices()
    return leaveServices
  }, [live])
  if (!stoker?.version || !list) return null
  const bad = (p: string) => p === 'failed' || p === 'waiting'
  const all = list.services.toSorted((a, b) => Number(bad(b.phase)) - Number(bad(a.phase)))
  const on = all.filter((s) => s.phase === 'running').length
  return (
    <section className="card">
      <button className="card-head" onClick={() => showTab('services')}><h2>Services</h2><small>{all.length ? `${on} of ${all.length} run` : 'None yet'}</small><Next /></button>
      {all.slice(0, 3).map((s) => (
        <Row key={s.name} lead={<i className={`dot is-${s.phase}`} />} title={titleOf(s)} note={s.message && bad(s.phase) ? s.message : phaseText(s)} onClick={() => open({ is: 'service', name: s.name }, 'services')} />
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
