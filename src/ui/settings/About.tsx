import { useEffect, type ReactNode } from 'react'
import { digits, say } from '../../language'
import { bytes, since } from '../../format'
import type { DeviceInfo } from '../../probe/read'
import { openMonitor, type MonitorPage } from '../../monitor'
import { loadSpeed } from '../../speed'
import { useApp } from '../../store'
import { useNow } from '../Desktop'
import { BoardView } from '../BoardView'
import type { IconName } from '../icons'
import { SpeedRow } from './SpeedSheet'
import { AboutCards } from './AboutCards'
import { Meter, Page, Tile, type Tint } from './parts'

export function About({ info }: { info: DeviceInfo }) {
  const { takenAt, live } = useApp()
  const now = useNow(30_000)
  useEffect(() => { if (live) void loadSpeed() }, [live])
  // A saved copy can only say how long the device had been running when it was read.
  const deviceNow = info.clock.now + (live ? now - takenAt : 0)
  const { memory, temperature: heat, cores, load } = info
  const used = memory ? memory.total - memory.available : 0
  return (
    <Page icon="board" tint="teal" title={say('about.about')} about={say('about.whatDeviceHowDoing')}>
      <section className="hero-card">
        <div>
          <h3>{info.model ?? info.host}</h3>
          <p>{info.os}</p>
          <p className="chips">{cores && <span>{cores === 1 ? say('about.oneCoreChip') : say('about.cores', { cores })}</span>}{memory && <span>{say('about.memory', { total: bytes(memory.total, 1024) })}</span>}{info.volumes[0] && <span>{say('about.storage', { size: bytes(info.volumes[0].size) })}</span>}</p>
        </div>
        <BoardView model={info.model} />
      </section>
      <div className="stats">
        {heat !== null && <Stat icon="heat" tint="orange" name={say('about.temperature')} value={`${digits(heat, 1)} °C`} note={heat >= 75 ? say('about.hotMaySlowDown') : heat >= 60 ? say('about.warm') : say('about.normal')} page="cpu"><Meter part={heat / 100} label={say('about.temperature')} /></Stat>}
        {memory && <Stat icon="memory" tint="teal" name={say('about.memoryUse')} value={bytes(used, 1024)} note={say('about.of', { total: bytes(memory.total, 1024) })} page="memory"><Meter part={used / memory.total} label={say('about.memoryUse')} /></Stat>}
        {load.length > 0 && <Stat icon="cpu" tint="blue" name={say('about.load')} value={digits(load[0]!, 2)} note={cores === 1 ? say('about.oneCore') : cores ? say('about.ofCores', { cores }) : say('about.lastMinute')} page="cpu"><Meter part={load[0]! / (cores ?? 1)} label={say('about.load')} /></Stat>}
        {info.bootedAt && <Stat icon="clock" tint="green" name={say('about.runningFor')} value={since(deviceNow - info.bootedAt)} note={say('about.sinceLastStart')} page="overview" />}
      </div>
      {live && <SpeedRow />}
      <AboutCards info={info} />
    </Page>
  )
}

const Stat = ({ icon, tint, name, value, note, page, children }: { icon: IconName; tint: Tint; name: string; value: string; note: string; page: MonitorPage; children?: ReactNode }) => (
  <button className={`stat ${tint}`} title={say('about.openSystemMonitor')} onClick={() => openMonitor(page)}>
    <Tile icon={icon} tint={tint} size={28} /><small>{name}</small><b>{value}</b><small>{note}</small>{children}
  </button>
)
