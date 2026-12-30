/** What this device is, and how it is doing. All of it was read as the app connected. */
import { bytes, span } from '../../src/format'
import { deviceNow } from '../../src/manager'
import { open, openMonitor } from './nav'
import { loadInWords, readKernel, sshCommand } from '../../src/probe/about'
import { onTheWall, placeOf, utc } from '../../src/probe/time'
import { useApp } from '../../src/store'
import { BoardView } from './Board'
import { Badge, Bar, copy, Facts, Group, IconButton, Next, Row, Scroll } from './parts'
import { useNews, useUpdates } from './versions'

export function AboutPage() {
  const info = useApp((s) => s.info!)
  const device = useApp((s) => s.device)
  const newer = useNews()
  const version = useUpdates((s) => s.version)
  const command = device && sshCommand(device)
  const { memory, load, cores, swap, clock } = info
  const kernel = info.kernel ? readKernel(info.kernel) : null
  const used = memory ? memory.total - memory.available : 0
  const offset = utc(onTheWall(clock.now, clock).offset)
  const main = info.volumes.find((v) => v.mount === '/')
  return (
    <>
      <Bar title="About" note={info.host} />
      <Scroll>
        <div className="stack">
          <section className="about-face"><div><BoardView model={info.model} /></div><b>{info.model?.replace(/ Rev [\d.]+$/, '') ?? info.host}</b></section>
          {newer && <div className="card list"><Row lead={<Badge icon="download" tint="green" />} title={`Pi Remote ${newer.version} is out`} note={version ? `You have ${version}` : undefined} end={<Next />} onClick={() => open({ is: 'updates' })} /></div>}
          {command && <Group title="Sign in from a terminal"><div className="sign-in"><i aria-hidden="true">$</i><code>{command}</code><IconButton icon="copy" label="Copy the line" onClick={() => copy(command, 'Line copied')} /></div></Group>}
          <Facts facts={[
            ['System', info.os], ['Kernel', kernel ? <>{kernel.version}<small>{kernel.bits} bit, for {kernel.chip}</small></> : info.kernel],
            ['Processor', cores !== null && (cores === 1 ? 'One core' : `${cores} cores`)], ['Memory', memory && `${bytes(used, 1024)} of ${bytes(memory.total, 1024)} in use`],
            ['Swap', swap && `${bytes(swap.total - swap.free, 1024)} of ${bytes(swap.total, 1024)} in use`], ['Storage', main && `${bytes(main.free)} of ${bytes(main.size)} free`],
            ['Temperature', info.temperature !== null && `${info.temperature.toFixed(1)} °C`],
            ['Load, 1 / 5 / 15 min', load.length === 3 && <>{load.map((n) => n.toFixed(2)).join(' / ')}<small>{loadInWords(load, cores ?? 1).now}</small></>],
            ['Running for', info.bootedAt !== null && span(Math.max(0, deviceNow() - info.bootedAt))], ['Time zone', clock.zone ? <>{placeOf(clock.zone).place}<small>{offset}</small></> : offset], ['Pi Remote', version],
          ]} />
          <div className="card list"><Row lead={<Badge icon="gauge" tint="teal" />} title="See it live" note="Processor, memory, disks and network" end={<Next />} onClick={() => openMonitor('overview')} /></div>
        </div>
      </Scroll>
    </>
  )
}
