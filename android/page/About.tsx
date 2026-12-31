/** What this device is, and how it is doing. All of it was read as the app connected. */
import { say } from '../../src/language'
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
      <Bar title={say('about.about')} note={info.host} />
      <Scroll>
        <div className="stack">
          <section className="about-face"><div><BoardView model={info.model} /></div><b>{info.model?.replace(/ Rev [\d.]+$/, '') ?? info.host}</b></section>
          {newer && <div className="card list"><Row lead={<Badge icon="download" tint="green" />} title={say('updateCard.piRemoteOut', { version: newer.version })} note={version ? say('about.youHave', { version }) : undefined} end={<Next />} onClick={() => open({ is: 'updates' })} /></div>}
          {command && <Group title={say('about.signFromTerminal')}><div className="sign-in"><i aria-hidden="true">$</i><code>{command}</code><IconButton icon="copy" label={say('about.copyLine')} onClick={() => copy(command, say('about.lineCopied'))} /></div></Group>}
          <Facts facts={[
            [say('monitor.system'), info.os], [say('about.kernel'), kernel ? <>{kernel.version}<small>{say('about.bitFor', { bits: kernel.bits, chip: kernel.chip })}</small></> : info.kernel],
            [say('about.processor'), cores !== null && (cores === 1 ? say('about.oneCore2') : say('about.cores', { cores }))], [say('about.memory2'), memory && say('about.ofInUse', { used: bytes(used, 1024), total: bytes(memory.total, 1024) })],
            [say('monitor.swap'), swap && say('about.ofInUse2', { total: bytes(swap.total - swap.free, 1024), total2: bytes(swap.total, 1024) })], [say('monitor.storage'), main && say('sidebar.ofFree', { free: bytes(main.free), size: bytes(main.size) })],
            [say('about.temperature'), info.temperature !== null && `${info.temperature.toFixed(1)} °C`],
            [say('about.load1515'), load.length === 3 && <>{load.map((n) => n.toFixed(2)).join(' / ')}<small>{loadInWords(load, cores ?? 1).now}</small></>],
            [say('about.runningFor'), info.bootedAt !== null && span(Math.max(0, deviceNow() - info.bootedAt))], [say('aboutCards.timeZone'), clock.zone ? <>{placeOf(clock.zone).place}<small>{offset}</small></> : offset], ['Pi Remote', version],
          ]} />
          <div className="card list"><Row lead={<Badge icon="gauge" tint="teal" />} title={say('about.seeLive')} note={say('about.processorMemoryDisksNetwork')} end={<Next />} onClick={() => openMonitor('overview')} /></div>
        </div>
      </Scroll>
    </>
  )
}
