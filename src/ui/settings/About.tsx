import { useEffect, type ReactNode } from 'react'
import { bytes, span } from '../../format'
import type { DeviceInfo } from '../../probe/read'
import { openMonitor, type MonitorPage } from '../../monitor'
import { loadSpeed } from '../../speed'
import { useApp } from '../../store'
import { useNow } from '../Desktop'
import { BoardView } from '../BoardView'
import type { IconName } from '../icons'
import { SpeedRow } from './SpeedSheet'
import { Meter, Page, Row, Tile, type Tint } from './parts'

export function About({ info }: { info: DeviceInfo }) {
  const { takenAt, live } = useApp()
  const now = useNow(30_000)
  useEffect(() => { if (live) void loadSpeed() }, [live])
  // A saved copy can only say how long the device had been running when it was read.
  const deviceNow = info.clock.now + (live ? now - takenAt : 0)
  const { memory, swap, temperature: heat, cores, load } = info
  const used = memory ? memory.total - memory.available : 0
  return (
    <Page icon="board" tint="teal" title="About" about="What this device is and how it is doing">
      <section className="hero-card">
        <div>
          <h3>{info.model ?? info.host}</h3>
          <p>{info.os}</p>
          <p className="chips">{cores && <span>{cores} cores</span>}{memory && <span>{bytes(memory.total, 1024)} memory</span>}{info.volumes[0] && <span>{bytes(info.volumes[0].size)} storage</span>}</p>
        </div>
        <BoardView model={info.model} />
      </section>
      <div className="stats">
        {heat !== null && <Stat icon="heat" tint="orange" name="Temperature" value={`${heat.toFixed(1)} °C`} note={heat >= 75 ? 'hot, it may slow down' : heat >= 60 ? 'warm' : 'normal'} page="cpu"><Meter part={heat / 100} label="Temperature" /></Stat>}
        {memory && <Stat icon="memory" tint="teal" name="Memory in use" value={bytes(used, 1024)} note={`of ${bytes(memory.total, 1024)}`} page="memory"><Meter part={used / memory.total} label="Memory in use" /></Stat>}
        {load.length > 0 && <Stat icon="cpu" tint="blue" name="Load" value={load[0]!.toFixed(2)} note={cores ? `of ${cores} cores` : 'last minute'} page="cpu"><Meter part={load[0]! / (cores ?? 1)} label="Load" /></Stat>}
        {info.bootedAt && <Stat icon="clock" tint="green" name="Running for" value={span(deviceNow - info.bootedAt)} note="since the last start" page="overview" />}
      </div>
      {live && <SpeedRow />}
      <dl className="group">
        <Row name="Name">{info.host}</Row>
        <Row name="Signed in as">{info.user}</Row>
        <Row name="Load, last 1, 5 and 15 min">{load.map((n) => n.toFixed(2)).join('   ')}</Row>
        {swap && <Row name="Swap">{bytes(swap.total - swap.free, 1024)} of {bytes(swap.total, 1024)} used</Row>}
        <Row name="Kernel">{info.kernel}</Row>
        <Row name="Time zone">{info.clock.zone}</Row>
      </dl>
    </Page>
  )
}

const Stat = ({ icon, tint, name, value, note, page, children }: { icon: IconName; tint: Tint; name: string; value: string; note: string; page: MonitorPage; children?: ReactNode }) => (
  <button className={`stat ${tint}`} title="Open the System Monitor" onClick={() => openMonitor(page)}>
    <Tile icon={icon} tint={tint} size={28} /><small>{name}</small><b>{value}</b><small>{note}</small>{children}
  </button>
)
