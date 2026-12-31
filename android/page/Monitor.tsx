/** Live readings: an overview, all processes and the network side by side, and a page for each part of the device. */
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { say } from '../../src/language'
import { bytes, percent, rate, span } from '../../src/format'
import { startWatching, stopWatching, useMonitor, type MonitorPage } from '../../src/monitor'
import { usePageVisible } from '../../src/pace'
import { gpuOf } from '../../src/probe/graphics'
import type { Observed, Process, Sample } from '../../src/probe/monitor'
import { useApp } from '../../src/store'
import { Chart, Legend, Spark, type Series, type Tone } from '../../src/ui/Chart'
import { Die, hasGpu } from '../../src/ui/Die'
import { Icon, type IconName } from '../../src/ui/icons'
import { open, openMonitor, useMonitorTab, type MonitorTab } from './nav'
import { Badge, Bar, buzz, Chips, Empty, Facts, Group, Next, Restarting, Row, Scroll, Spinner, Tabs, type Fact } from './parts'
import { ProcessList, ProcessSearch } from './Processes'
import { RefreshBar } from './Refresh'

export const mhz = (n: number) => `${Math.round(n)} MHz`
export const traffic = (p: Process) => p.down + p.up
const diskUse = (p: Process) => (p.read ?? 0) + (p.write ?? 0)
const RANGES = [30, 120, 300, 600]

// ---- the readings go on while one page gives way to another, and end a moment after the last one is out of sight

let users = 0
let runs = false
let ending: ReturnType<typeof setTimeout> | undefined
export function useWatching(page: MonitorPage) {
  const paused = useMonitor((s) => s.paused)
  const away = useApp((s) => !!s.away)
  const on = usePageVisible() && !paused && !away
  // The device reads only what the open page shows.
  useEffect(() => { if (useMonitor.getState().page !== page) useMonitor.setState({ page }) }, [page])
  useEffect(() => {
    if (!on) return
    users++
    clearTimeout(ending)
    if (!runs) startWatching()
    runs = true
    return () => {
      users--
      ending = setTimeout(() => { if (!users) { stopWatching(); runs = false } }, 700)
    }
  }, [on])
}

/** What stands on a page until there are numbers. */
export function Reading({ children }: { children: (now: Observed) => ReactNode }) {
  const { now, problem, paused } = useMonitor()
  const away = useApp((s) => !!s.away)
  return (
    <>
      <RefreshBar />
      {problem && <p className="problem" role="alert">{problem}</p>}
      {now ? <div className="stack">{children(now)}</div> : away ? <Restarting /> : paused ? <Empty icon="pause" title={say('monitor.paused')} text={say('monitor.tapButtonAboveRead')} /> : !problem && <Spinner text={say('desktop.reading')} />}
    </>
  )
}
export function useLiveNote() {
  const { live, paused } = useMonitor()
  return paused ? say('monitor.paused') : live ? <><i className="dot is-running" />{say('monitor.live')}</> : say('monitor.waitingDevice')
}

const TABS: { value: MonitorTab; name: string; icon: IconName }[] = [{ value: 'overview', name: say('monitor.overview'), icon: 'gauge' }, { value: 'processes', name: say('monitor.processes'), icon: 'tree' }, { value: 'network', name: say('monitor.network'), icon: 'network' }]

export function MonitorHome() {
  const { tab } = useMonitorTab()
  useWatching(tab)
  const note = useLiveNote()
  const count = useMonitor((s) => (tab === 'processes' ? s.now?.processes.length : undefined))
  return (
    <>
      <Bar title={tab === 'overview' ? say('monitor.monitor') : tab === 'processes' ? say('monitor.processes') : say('monitor.network')} note={count ? say('monitor.run', { n: count }) : note}>{tab === 'processes' && <ProcessSearch />}</Bar>
      <Scroll>
        <Reading>{(now) => (tab === 'overview' ? <Overview now={now} /> : tab === 'processes' ? <ProcessList now={now} /> : <Network now={now} />)}</Reading>
      </Scroll>
      <Tabs label={say('monitor.monitor')} value={tab} options={TABS} onChange={(to) => useMonitorTab.setState({ tab: to })} />
    </>
  )
}

const PARTS = { cpu: say('monitor.processorHeat'), gpu: say('find.graphics'), memory: say('monitor.memory'), storage: say('monitor.disks') }
export function PartPage({ part }: { part: keyof typeof PARTS }) {
  useWatching(part)
  const note = useLiveNote()
  const range = useMonitor((s) => s.range)
  return (
    <>
      <Bar title={PARTS[part]} note={note} />
      <Scroll>
        <Reading>{(now) => <>
          <Chips label={say('monitor.timeShown')} value={String(range)} options={RANGES.map((r) => ({ value: String(r), name: r < 60 ? `${r} s` : say('monitor.min2', { name: r / 60 }) }))} onChange={(r) => { buzz(6); useMonitor.setState({ range: Number(r) }) }} />
          {part === 'cpu' ? <Cpu now={now} /> : part === 'gpu' ? <Graphics now={now} /> : part === 'memory' ? <Memory now={now} /> : <Disks now={now} />}
        </>}</Reading>
      </Scroll>
    </>
  )
}

// ---- shared pieces

/** What there is so far fills the chart, and it grows from there. */
function useRange(now: Observed) {
  const longest = useMonitor((s) => s.range)
  const known = (now.samples.at(-1)?.at ?? 0) - (now.samples[0]?.at ?? 0)
  return Math.min(longest, RANGES.find((r) => known <= r) ?? longest)
}
interface Of { name: string; tone: Tone; of: (s: Sample) => number | null }
interface Scale { format: (n: number) => string; max?: number; atLeast?: number; limit?: { value: number; name: string }; height?: number }
function Lines({ now, label, lines, height = 130, ...scale }: { now: Observed; label: string; lines: Of[] } & Scale) {
  const range = useRange(now)
  const series: Series[] = lines.map((l) => ({ name: l.name, tone: l.tone, values: now.samples.map(l.of) }))
  return <Chart label={label} series={series} times={now.samples.map((s) => s.at)} range={range} height={height} {...scale} />
}
const Big = ({ title, value, children }: { title: string; value?: ReactNode; children?: ReactNode }) => <section className="card big-card"><header><h2>{title}</h2>{value !== undefined && <b>{value}</b>}</header>{children}</section>

/** The processes that use the most of something. */
function Top({ title, now, of, show, tone, note }: { title: string; now: Observed; of: (p: Process) => number; show: (p: Process) => string; tone: Tone; note?: string }) {
  const most = useMemo(() => now.processes.filter((p) => of(p) > 0).toSorted((a, b) => of(b) - of(a)).slice(0, 4), [now, of])
  const top = most[0] ? of(most[0]) : 1
  return (
    <section className="card big-card">
      <button type="button" className="top-head" onClick={() => openMonitor('processes')}><h2>{title}</h2><Next /></button>
      <div className={`tops tone${tone}`}>
        {most.map((p) => <button type="button" key={`${p.pid}:${p.start}`} onClick={() => open({ is: 'process', pid: p.pid, start: p.start })}><span>{p.name}</span><i><u style={{ transform: `scaleX(${of(p) / top})` }} /></i><b>{show(p)}</b></button>)}
        {!most.length && <p>{say('monitor.nothingRightNow')}</p>}
      </div>
      {note && <small>{note}</small>}
    </section>
  )
}
const byCpu = (p: Process) => p.cpu
const byMemory = (p: Process) => p.memory

function PowerNote({ now }: { now: Observed }) {
  const { power } = now
  if (!power || !(power.weakNow || power.slowNow || power.weakBefore)) return null
  const bad = power.weakNow || power.slowNow
  return (
    <div className={bad ? 'power-note bad' : 'power-note'} role="status"><span><Icon name={power.slowNow && !power.weakNow ? 'heat' : 'warning'} size={22} /></span>
      <p><b>{power.weakNow ? say('monitor.powerSupplyTooWeak2') : power.slowNow ? say('monitor.runsSlowerCoolDown') : say('monitor.powerWasTooWeakTimes')}</b>
        <small>{power.weakNow ? say('monitor.deviceMaySlowDown') : power.slowNow ? say('monitor.giveSomeAirOr') : say('monitor.sinceDeviceStartedIf')}</small></p></div>
  )
}
/** Other users' processes stay hidden until root looks. */
export function Limited() {
  const limited = useMonitor((s) => s.limited)
  const user = useApp((s) => s.info?.user)
  return limited ? <button type="button" className="strip" onClick={() => startWatching(true)}><Icon name="lock" size={20} /><span>{say('monitor.whatOtherUsersRun', { user })}</span></button> : null
}

// ---- the overview

function PartCard({ part, icon, name, value, note, tone, values, max }: { part: 'cpu' | 'gpu' | 'memory' | 'storage'; icon: IconName; name: string; value: string; note: string; tone: Tone; values: number[]; max?: number }) {
  return (
    <button type="button" className="card part-card" style={{ '--t': `var(--chart${tone})` } as CSSProperties} onClick={() => openMonitor(part)}>
      <span><Icon name={icon} size={19} />{name}</span><b>{value}<small>{note}</small></b>
      <Spark values={values} max={max} width={172} height={48} />
    </button>
  )
}

function Overview({ now }: { now: Observed }) {
  const board = useApp((s) => s.info?.model ?? null)
  const last = now.samples.at(-1)
  const lately = now.samples.slice(-30)
  const { memory } = now
  const amount = last ? rate(last.read + last.write).split(' ') : ['–', '']
  return (
    <>
      <PowerNote now={now} />
      <div className="part-cards">
        <PartCard part="cpu" icon="cpu" name={say('about.processor')} tone={1} value={last ? percent(last.cpu) : '–'} note={last?.temperature != null ? `${Math.round(last.temperature)} °C` : last?.clock ? mhz(last.clock) : ''} values={lately.map((s) => s.cpu)} max={100} />
        {hasGpu(board, now) && <PartCard part="gpu" icon="gpu" name={say('find.graphics')} tone={3} value={last?.gpu != null ? percent(last.gpu) : last?.v3d ? mhz(last.v3d) : '–'} note={last?.gpu != null && last.v3d ? mhz(last.v3d) : ''} values={lately.map((s) => (last?.gpu != null ? s.gpu : s.v3d) ?? 0)} max={last?.gpu != null ? 100 : Math.max(gpuOf(board)?.v3d ?? 1, ...lately.map((s) => s.v3d ?? 0))} />}
        <PartCard part="memory" icon="memory" name={say('monitor.memory')} tone={4} value={percent((memory.used / memory.total) * 100)} note={say('monitor.free3', { total: bytes(memory.total - memory.used, 1024) })} values={lately.map((s) => s.memory)} max={memory.total} />
        <PartCard part="storage" icon="storage" name={say('monitor.disks')} tone={2} value={amount[0]!} note={amount.slice(1).join(' ')} values={lately.map((s) => s.read + s.write)} />
      </div>
      <Top title={say('monitor.useMostCpu')} now={now} of={byCpu} show={(p) => percent(p.cpu)} tone={1} />
      <Top title={say('monitor.useMostMemory')} now={now} of={byMemory} show={(p) => bytes(p.memory, 1024)} tone={4} />
      <Top title={say('monitor.useMostNetwork')} now={now} of={traffic} show={(p) => rate(traffic(p))} tone={2} />
      <Facts facts={[[say('monitor.onFor2'), span(now.uptime * 1000)], [say('monitor.processes'), String(now.processes.length)], [say('monitor.load1515'), now.load.map((n) => n.toFixed(2)).join('  ')]]} />
    </>
  )
}

// ---- one part

function Cpu({ now }: { now: Observed }) {
  const model = useApp((s) => s.info!.model)
  const last = now.samples.at(-1)
  const cores = last?.cores ?? []
  const lately = now.samples.slice(-40)
  const range = now.chip?.cpu
  return (
    <>
      <PowerNote now={now} />
      <Big title={say('monitor.inUse')} value={last ? percent(last.cpu) : '–'}><Lines now={now} label={say('monitor.processorUse')} height={150} max={100} format={percent} lines={[{ name: say('about.processor'), tone: 1, of: (s) => s.cpu }]} /></Big>
      {cores.length > 1 && <Big title={say('monitor.eachCore')}><div className="core-grid">{cores.map((c, i) => <div key={i} style={{ '--t': `var(--chart${(i % 8) + 1})` } as CSSProperties}><p><span>{say('monitor.coreNumber', { number: i + 1 })}{now.clocks[i] ? <small>{mhz(now.clocks[i]!)}</small> : null}</span><b>{percent(c)}</b></p><Spark values={lately.map((s) => s.cores[i] ?? 0)} max={100} width={150} height={44} /></div>)}</div></Big>}
      {last && last.temperature !== null ? (
        <Big title={say('home.heat')} value={`${last.temperature.toFixed(1)} °C`}>
          <Lines now={now} label={say('home.heat')} height={110} max={100} format={(n) => `${Math.round(n)} °C`} limit={/raspberry/i.test(model ?? '') ? { value: 80, name: say('monitor.slowsDown80C') } : undefined} lines={[{ name: say('home.heat'), tone: 5, of: (s) => s.temperature }]} />
          {now.sensors.length > 1 && <small>{now.sensors.map((s) => `${s.name} ${s.degrees.toFixed(1)} °C`).join(', ')}</small>}
        </Big>
      ) : <Big title={say('home.heat')}><p>{last ? say('monitor.deviceHasNoSensor') : say('monitor.collecting')}</p></Big>}
      {last?.clock != null && (
        <Big title={say('monitor.frequency')} value={mhz(last.clock)}>
          <Lines now={now} label={say('monitor.frequency')} height={90} max={Math.max(range?.max ?? 0, ...now.samples.map((s) => s.clock ?? 0))} format={mhz} lines={[{ name: say('monitor.frequency'), tone: 2, of: (s) => s.clock }]} />
          <small>{range && range.min < range.max ? say('monitor.fromGoesUpWhen', { min: Math.round(range.min), max: mhz(range.max) }) : say('monitor.staysSame')}</small>
        </Big>
      )}
      <Facts facts={[[say('monitor.programs'), percent(now.split.programs)], [say('monitor.system'), percent(now.split.system)], [say('monitor.waitsDisks'), percent(now.split.waiting)], [say('monitor.load1515'), now.load.map((n) => n.toFixed(2)).join('  ')], [say('monitor.threads'), String(now.threads)], [say('monitor.speedChosenBy'), range?.governor], [say('monitor.onFor2'), span(now.uptime * 1000)]]} />
      <Top title={say('monitor.useMostCpu')} now={now} of={byCpu} show={(p) => percent(p.cpu)} tone={1} note={cores.length > 1 ? say('monitor.process100MeansOne') : undefined} />
    </>
  )
}

function Memory({ now }: { now: Observed }) {
  const model = gpuOf(useApp((s) => s.info!.model))
  const { memory: m, swap } = now
  const grow = (n: number) => ({ flexGrow: n / m.total })
  const speed = now.chip?.ram.speed ?? model?.ram
  const size = (n: number) => bytes(n, 1024)
  return (
    <>
      <Big title={say('monitor.inUse')} value={size(m.used)}>
        <Lines now={now} label={say('about.memoryUse')} height={150} max={m.total} format={size} lines={[{ name: say('monitor.memory'), tone: 4, of: (s) => s.memory }]} />
        <div className="split" aria-hidden="true"><i className="used" style={grow(m.used)} /><i className="cache" style={grow(m.cache)} /><i className="free" style={grow(m.free)} /></div>
        <p className="split-names"><span><i className="used" />{say('monitor.inUse3', { used: size(m.used) })}</span><span><i className="cache" />{say('monitor.keptSpeed', { cache: size(m.cache) })}</span><span><i className="free" />{say('monitor.free4', { free: size(m.free) })}</span></p>
      </Big>
      {swap.total > 0 && <Big title={say('monitor.swap')} value={size(swap.used)}><Lines now={now} label={say('monitor.swapUse')} height={80} max={swap.total} format={size} lines={[{ name: say('monitor.swap'), tone: 5, of: (s) => s.swap }]} /><small>{say('monitor.holdsWhatDoesNot')}</small></Big>}
      <Facts facts={[[say('monitor.builtIn'), size(m.total)], [say('speed.speed'), speed ? (model && model.ramLow < speed ? say('monitor.upTo', { speed: mhz(speed) }) : mhz(speed)) : null], [say('monitor.kind'), model?.ramType], [say('monitor.voltage'), now.chip?.ram.volts && `${now.chip.ram.volts.toFixed(2)} V`], [say('monitor.onlyGraphics'), now.chip?.reserved && size(now.chip.reserved)], [say('monitor.swap'), swap.total ? null : say('monitor.none')]]} />
      <Top title={say('monitor.useMostMemory')} now={now} of={byMemory} show={(p) => size(p.memory)} tone={4} note={say('monitor.memoryProcessesShareCounts')} />
    </>
  )
}

function Disks({ now }: { now: Observed }) {
  const last = now.samples.at(-1)
  return (
    <>
      <Big title={say('monitor.allDisks')} value={last && rate(last.read + last.write)}>
        {last && <Legend items={[{ name: say('monitor.reads'), tone: 1, value: rate(last.read) }, { name: say('monitor.writes'), tone: 2, value: rate(last.write) }]} />}
        <Lines now={now} label={say('monitor.readsWrites')} atLeast={100_000} format={rate} lines={[{ name: 'reads', tone: 1, of: (s) => s.read }, { name: 'writes', tone: 2, of: (s) => s.write }]} />
      </Big>
      {now.volumes.map((v) => {
        const part = v.used / (v.used + v.free)
        return (
          <section key={v.mount} className="card big-card">
            <div className="disk-head"><Badge icon={/^\/(media|mnt|run\/media)/.test(v.mount) ? 'usb' : 'storage'} tint={v.mount === '/' ? 'amber' : 'violet'} /><span className="row-text"><b>{v.mount === '/' ? say('monitor.system') : v.mount.slice(v.mount.lastIndexOf('/') + 1)}</b><small>{say('monitor.of3', { used: bytes(v.used), size: bytes(v.size), type: v.type })}</small></span><b>{percent(part * 100)}</b></div>
            <div className={part > 0.9 ? 'meter high' : 'meter'} role="meter" aria-valuenow={Math.round(part * 100)} aria-label={say('monitor.isFull', { mount: v.mount, part: Math.round(part * 100) })}><i style={{ transform: `scaleX(${part})` }} /></div>
            <small>{say('monitor.free5', { free: bytes(v.free), source: v.source })}</small>
          </section>
        )
      })}
      <div className="card list"><Row lead={<Badge icon="folder" tint="amber" />} title={say('monitor.whatTakesUpSpace')} note={say('monitor.folderByFolder')} end={<Next />} onClick={() => open({ is: 'disk', name: '/' }, 'disks')} /></div>
      {now.disks.length > 0 && <Facts facts={now.disks.map((d): Fact => [d.name, <>{say('monitor.readWritten', { in: rate(d.in), out: rate(d.out) })}<small>{say('monitor.sinceStart', { totalIn: bytes(d.totalIn), totalOut: bytes(d.totalOut) })}</small></>])} />}
      <Limited />
      <Top title={say('monitor.useDisksMost')} now={now} of={diskUse} show={(p) => rate(diskUse(p))} tone={2} />
    </>
  )
}

const speedOf = (n: number | undefined) => (n === undefined ? null : n > 0 ? mhz(n) : 'asleep')
function Graphics({ now }: { now: Observed }) {
  const { model: board, user } = useApp((s) => s.info!)
  const limited = useMonitor((s) => s.limited)
  const { gpu, chip } = now
  const model = gpuOf(board)
  const { clocks } = gpu
  const [cores, groups] = [chip?.cores ?? model?.cores ?? null, chip?.groups ?? model?.groups ?? null]
  const answers = Object.keys(clocks).length > 0
  const top = Math.max(model?.v3d ?? 0, model?.core ?? 0, 1, ...now.samples.map((s) => Math.max(s.v3d ?? 0, s.core ?? 0)))
  return (
    <>
      <section className="gpu-hero"><Die cores={cores} groups={groups} busy={gpu.busy} />
        <div><b>{gpu.busy !== null ? percent(gpu.busy) : (model?.name ?? say('find.graphics'))}</b>{gpu.busy !== null && model && <span>{model.name}</span>}{clocks.v3d !== undefined && <span>{say('monitor.n3dPart', { v3d: speedOf(clocks.v3d) })}</span>}{clocks.core !== undefined && <span>{say('monitor.core3', { core: speedOf(clocks.core) })}</span>}{gpu.volts && <span>{gpu.volts.toFixed(2)} V</span>}</div></section>
      {!answers && chip && <p className="problem">{say('monitor.graphicsChipDidNot', { user })} {limited ? say('monitor.showEverythingAsRoot') : say('gpu.deviceLacksProgramVcgencmd')}</p>}
      <Limited />
      {gpu.busy !== null && <Big title={say('monitor.inUse')} value={percent(gpu.busy)}><Lines now={now} label={say('monitor.graphicsUse')} height={130} max={100} format={percent} lines={[{ name: say('find.graphics'), tone: 3, of: (s) => s.gpu }]} /><div className="tops tone3 jobs">{gpu.jobs.map((j) => <p key={j.name}><span>{j.name}</span><i><u style={{ transform: `scaleX(${j.busy / 100})` }} /></i><b>{percent(j.busy)}</b></p>)}</div></Big>}
      {answers && <Big title={say('monitor.frequency')}><Legend items={[{ name: say('gpu.n3dPart'), tone: 3, value: mhz(clocks.v3d ?? 0) }, { name: say('gpu.core'), tone: 2, value: mhz(clocks.core ?? 0) }]} /><Lines now={now} label={say('monitor.frequencyGraphics')} height={100} max={top} format={mhz} lines={[{ name: say('gpu.n3dPart'), tone: 3, of: (s) => s.v3d }, { name: 'core', tone: 2, of: (s) => s.core }]} /></Big>}
      <Group title={say('gpu.screens')}>{gpu.screens.length ? <div className="card list">{gpu.screens.map((s) => <Row key={s.name} lead={<Badge icon="desktop" tint="slate" />} title={s.name} note={s.on ? (s.size ?? say('bluetooth.connected')) : say('monitor.nothingConnected')} end={s.on && <span className="pill good">{say('wifiMenu.on')}</span>} />)}</div> : <p className="hint">{say('gpu.deviceNamesNoScreens')}</p>}</Group>
      {!!chip?.codecs.length && <Group title={say('monitor.videoCanPlayBy')}><p className="pills">{chip.codecs.map((c) => <span key={c.name} className={c.on ? 'pill good' : 'pill'}>{c.on ? c.name : say('monitor.codecNo', { name: c.name })}</span>)}</p></Group>}
      <Facts facts={[[say('monitor.cores2'), cores && (groups ? say('monitor.coresGroups', { cores, groups }) : String(cores))], [say('monitor.speaks'), model?.speaks], [say('gpu.videoPart'), speedOf(clocks.h264)], [say('gpu.cameraPart'), speedOf(clocks.isp)], [say('monitor.picturesMemory'), gpu.used !== null && bytes(gpu.used, 1024)], [say('monitor.canTakeFromMemory'), now.sharedMemory > 0 && bytes(now.sharedMemory, 1024)], [say('monitor.hasItself'), chip?.reserved && bytes(chip.reserved, 1024)], [say('monitor.driver'), chip?.drivers.join(', ')], [say('gpu.firmwareFrom'), chip?.firmware]]} />
      {gpu.busy === null && now.samples.length > 0 && <p className="hint">{say('monitor.oneDoesNotTell')}</p>}
    </>
  )
}

// ---- the network

function Network({ now }: { now: Observed }) {
  const [view, setView] = useState<'open' | 'ports'>('open')
  const last = now.samples.at(-1)
  const byPid = useMemo(() => new Map(now.processes.map((p) => [p.pid, p])), [now])
  // Workers share the port of their parent. One line is enough.
  const ports = useMemo(() => now.processes.flatMap((p) => p.ports.map((port) => ({ port, p }))).toSorted((a, b) => a.port.number - b.port.number || a.p.pid - b.p.pid)
    .filter(({ port }, i, all) => !(all[i - 1]?.port.number === port.number && all[i - 1]?.port.protocol === port.protocol)), [now])
  const show = (p: Process | undefined) => (p ? () => open({ is: 'process', pid: p.pid, start: p.start }) : undefined)
  return (
    <>
      <section className="card big-card">
        <div className="in-out"><p><small>{say('monitor.comesIn')}</small><b>{rate(last?.down ?? 0)}</b></p><p><small>{say('monitor.goesOut')}</small><b>{rate(last?.up ?? 0)}</b></p></div>
        <Lines now={now} label={say('monitor.networkOut')} atLeast={10_000} format={rate} lines={[{ name: 'in', tone: 1, of: (s) => s.down }, { name: 'out', tone: 2, of: (s) => s.up }]} />
      </section>
      <Limited />
      <Chips label={say('monitor.show')} turns value={view} options={[{ value: 'open', name: say('monitor.connections', { n: now.connections.length }) }, { value: 'ports', name: say('monitor.openPorts', { n: ports.length }) }]} onChange={(v) => { buzz(6); setView(v) }} />
      {view === 'open' ? (
        <div className="card list">
          {now.connections.slice(0, 60).map((c) => { const p = c.pid === null ? undefined : byPid.get(c.pid); return <Row key={c.key} lead={<Badge icon="network" tint="teal" />} title={p?.name ?? c.peer} note={p ? say('monitor.port2', { peer: c.peer, port: c.port }) : `port ${c.port}`} end={<span className="numbers"><b>{rate(c.down + c.up)}</b></span>} onClick={show(p)} /> })}
          {!now.connections.length && <p className="footnote">{say('monitor.noneRightNow')}</p>}
        </div>
      ) : (
        <div className="card list">
          {ports.map(({ port, p }) => <Row key={`${port.protocol}${port.number}`} lead={<span className="port-sign">{port.number}</span>} title={p.name} note={`${port.protocol}, ${port.open ? say('monitor.openNetwork') : say('monitor.onlyDevice')}`} end={<Next />} onClick={show(p)} />)}
          {!ports.length && <p className="footnote">{say('monitor.noneAppCanSee')}</p>}
        </div>
      )}
      <Facts facts={now.cards.map((c): Fact => [c.name, <>↓ {rate(c.in)}  ↑ {rate(c.out)}<small>{say('monitor.outSinceStart', { totalIn: bytes(c.totalIn), totalOut: bytes(c.totalOut) })}</small></>])} />
      <Top title={say('monitor.useMostNetwork')} now={now} of={traffic} show={(p) => rate(traffic(p))} tone={2} note={say('monitor.countsTcpConnectionsDeviceKeeps')} />
    </>
  )
}
