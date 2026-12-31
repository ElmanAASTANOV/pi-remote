import { useEffect, useState, type ReactNode } from 'react'
import { digits, rich, say, sentences } from '../language'
import { age, bytes, percent, rate, since } from '../format'
import { RATES, setEvery, showPage, showProcess, startWatching, stopWatching, useMonitor, type MonitorPage } from '../monitor'
import { gpuOf } from '../probe/graphics'
import type { Observed, Process, Rate, Sample } from '../probe/monitor'
import { usePageVisible } from '../pace'
import { useSpace } from '../space'
import { openSettings, useApp, type AppName } from '../store'
import { shortModel } from '../board/boards'
import { BoardView } from './BoardView'
import { Chart, Legend, Ring, Spark, Stick, type Part, type Series } from './Chart'
import { hasGpu } from './Die'
import { GpuPage } from './Gpu'
import { Icon, type IconName } from './icons'
import { LogView } from './LogView'
import { isCard, Medium, partOf } from './Medium'
import { Processes } from './Processes'

const RANGES = [{ seconds: 120, name: say('monitor.n2Min') }, { seconds: 300, name: say('monitor.n5Min') }, { seconds: 600, name: say('monitor.n10Min') }]

/** Tells whether somebody can see a window of this app. Whatever reads from the device again and again stops when not, so
 *  that the device rests. */
export function useSeen(app: AppName) {
  const open = useApp((s) => s.windows.some((w) => w.app === app && !w.minimized))
  return usePageVisible() && open
}

/** Always in MHz, so that small changes show. */
export const mhz = (n: number) => `${Math.round(n)} MHz`

export function Monitor({ active }: { active: boolean }) {
  const { now, page: chosen, paused, limited, problem, log } = useMonitor()
  const board = useApp((s) => s.info?.model ?? null)
  const withGpu = hasGpu(board, now)
  // The page is kept from the last device, which may have had one.
  const page = chosen === 'gpu' && now && !withGpu ? 'overview' : chosen
  const device = useApp((s) => s.device!.id)
  const watching = useSeen('monitor') && !paused
  useEffect(() => {
    if (!watching) return
    startWatching()
    return stopWatching
  }, [watching, device])

  const last = now?.samples.at(-1)
  const recent = (key: keyof Sample) => now?.samples.slice(-30).map((s) => Number(s[key])) ?? []
  const places: { id: MonitorPage; name: string; icon: IconName; value?: string; spark?: number[]; max?: number }[] = [
    { id: 'overview', name: say('monitor.overview'), icon: 'gauge' },
    { id: 'cpu', name: 'CPU', icon: 'cpu', value: last && percent(last.cpu), spark: recent('cpu'), max: 100 },
    ...(withGpu ? [{ id: 'gpu' as const, name: 'GPU', icon: 'gpu' as const, value: last ? (last.gpu !== null ? percent(last.gpu) : last.v3d ? mhz(last.v3d) : undefined) : undefined, spark: recent(last?.gpu != null ? 'gpu' : 'v3d'), max: last?.gpu != null ? 100 : Math.max(gpuOf(board)?.v3d ?? 1, ...recent('v3d')) }] : []),
    { id: 'memory', name: say('monitor.memory'), icon: 'memory', value: now ? percent((now.memory.used / now.memory.total) * 100) : undefined, spark: recent('memory'), max: now?.memory.total },
    { id: 'storage', name: say('monitor.storage'), icon: 'storage', value: last && rate(last.read + last.write), spark: now?.samples.slice(-30).map((s) => s.read + s.write) },
    { id: 'network', name: say('monitor.network'), icon: 'network', value: last && rate(last.down + last.up), spark: now?.samples.slice(-30).map((s) => s.down + s.up) },
    { id: 'processes', name: say('monitor.processes'), icon: 'tree', value: now ? String(now.processes.length) : undefined },
  ]

  return (
    <div className="split monitor">
      <nav className="sidebar">
        {places.map((p) => (
          <button key={p.id} aria-current={p.id === page ? 'page' : undefined} onClick={() => showPage(p.id)}>
            <Icon name={p.icon} />
            <span className="place"><span>{p.name}</span>{p.value && <small>{p.value}</small>}</span>
            {p.spark && <Spark values={p.spark} max={p.max} />}
          </button>
        ))}
      </nav>
      <div className="monitor-main">
        <Pace />
        {problem && <p className="problem strip" role="alert">{say('monitor.tryingAgain', { problem })}</p>}
        {limited && (
          <p className="acting">
            <Icon name="lock" size={15} />
            <span>{say('monitor.portsFoldersUseOther', { user: useApp.getState().info?.user })}</span>
            <button onClick={() => startWatching(true)}>{say('monitor.showEverything')}</button>
          </p>
        )}
        {!now ? (
          <div className="empty big"><span className="spinner" /> {say('monitor.readingDevice')}</div>
        ) : log ? (
          <LogView key={`${log.pid}:${log.start}`} process={log} />
        ) : page === 'processes' ? (
          <Processes now={now} active={active} />
        ) : (
          <div className="page">
            {page === 'overview' && <Overview now={now} />}
            {page === 'cpu' && <Cpu now={now} />}
            {page === 'gpu' && <GpuPage now={now} />}
            {page === 'memory' && <Memory now={now} />}
            {page === 'storage' && <Storage now={now} />}
            {page === 'network' && <Network now={now} />}
          </div>
        )}
      </div>
    </div>
  )
}

// ---- shared pieces

function Pace() {
  const { readAt, live, paused } = useMonitor()
  return <PaceBar readAt={readAt} live={live} paused={paused}><button className="round" title={paused ? say('monitor.goOn') : say('monitor.pause')} aria-label={paused ? say('monitor.goOn') : say('monitor.pause')} onClick={() => useMonitor.setState({ paused: !paused })}><Icon name={paused ? 'play' : 'pause'} size={15} /></button></PaceBar>
}

/** Above every page with live numbers: how often the device is read, which counts for all of them, and if it still answers. */
const paceName = (seconds: number) => (seconds < 60 ? `${seconds} s` : say('monitor.min', { seconds: seconds / 60 }))

/** `own` is for a page that reads seldom and has a choice of its own. All others share one. */
export function PaceBar({ readAt, live, paused = false, own, children }: { readAt: number; live: boolean; paused?: boolean; own?: { rates: number[]; every: number; choose: (every: number) => void }; children?: ReactNode }) {
  const shared = useMonitor((s) => s.every)
  const every = own?.every ?? shared
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const quiet = Math.max(0, Math.round((now - readAt) / 1000))
  // A slow line only shifts the readings. A gap means that nothing comes through.
  const late = !paused && readAt > 0 && quiet > every * 2 + 3
  const state = paused ? say('monitor.paused') : !readAt || !live ? say('monitor.askingDevice') : late ? say('monitor.nothingNewS', { quiet }) : own ? say('monitor.read', { quiet: age(quiet * 1000) }) : say('monitor.live')
  return (
    <div className="pace">
      <span className={paused ? 'beat' : late ? 'beat late' : live ? 'beat live' : 'beat'} role="status">{!paused && !live ? <span className="spinner" /> : <i key={readAt} />}{state}</span>
      <span className="pace-name">{say('monitor.refreshEvery')}</span>
      <Choice label={say('monitor.refreshEvery')} value={every} options={(own?.rates ?? RATES).map((r) => ({ value: r, name: paceName(r) }))} onChange={own?.choose ?? setEvery} />
      {children}
    </div>
  )
}

/** The title of a page with the controls for all charts below it. */
export function Head({ title, children }: { title: string; children?: ReactNode }) {
  const range = useMonitor((s) => s.range)
  return (
    <div className="page-head">
      <h2>{title}</h2>
      {children}
      <Choice label={say('monitor.timeShown')} value={range} options={RANGES.map((r) => ({ value: r.seconds, name: r.name }))} onChange={(range) => useMonitor.setState({ range })} />
    </div>
  )
}

export function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; name: string }[]; onChange: (value: T) => void }) {
  return (
    <div className="choice" role="radiogroup" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>{o.name}</button>)}
    </div>
  )
}

export const Card = ({ title, value, children, onClick }: { title: string; value?: ReactNode; children: ReactNode; onClick?: () => void }) => (
  <section className="card">
    <header>{onClick ? <button onClick={onClick}>{title} <Icon name="chevron" size={11} /></button> : <h3>{title}</h3>}{value !== undefined && <b>{value}</b>}</header>
    {children}
  </section>
)

/** A chart of values that were read together. */
export function Lines({ now, label, height, lines, ...scale }: { now: Observed; label: string; height: number; lines: { name: string; tone: 1 | 2; of: (s: Sample) => number }[]; format: (n: number) => string; max?: number; atLeast?: number; limit?: { value: number; name: string } }) {
  const range = useMonitor((s) => s.range)
  const series: Series[] = lines.map((l) => ({ name: l.name, tone: l.tone, values: now.samples.map(l.of) }))
  return <Chart label={label} series={series} times={now.samples.map((s) => s.at)} range={range} height={height} {...scale} />
}

export const Fact = ({ name, children, title }: { name: string; children: ReactNode; title?: string }) => <div title={title}><dt>{name}</dt><dd>{children}</dd></div>

/** The processes that use the most of something. */
function Top({ title, now, of, show, count = 5, note }: { title: string; now: Observed; of: (p: Process) => number; show: (p: Process) => string; count?: number; note?: string }) {
  const most = now.processes.filter((p) => of(p) > 0).toSorted((a, b) => of(b) - of(a)).slice(0, count)
  const top = most[0] ? of(most[0]) : 1
  return (
    <Card title={title}>
      <ol className="busiest">
        {most.map((p) => (
          <li key={`${p.pid}:${p.start}`}>
            <button onClick={() => showProcess(p.pid)} title={say('monitor.showProcess', { command: p.command })}>
              <span>{p.name}</span><small>{show(p)}</small>
              <i style={{ width: `${(of(p) / top) * 100}%` }} />
            </button>
          </li>
        ))}
        {most.length === 0 && <li className="none">{say('monitor.nothingRightNow')}</li>}
      </ol>
      {note && <p className="foot">{note}</p>}
    </Card>
  )
}

const inOut = (a: number, b: number) => `↓ ${rate(a)}  ↑ ${rate(b)}`
const traffic = (p: Process) => p.down + p.up
const diskUse = (p: Process) => (p.read ?? 0) + (p.write ?? 0)
const ONE_CORE = say('monitor.process100MeansOne')

function PowerNote({ now }: { now: Observed }) {
  const { power } = now
  if (!power || !(power.weakNow || power.slowNow || power.weakBefore)) return null
  return (
    <p className={power.weakNow || power.slowNow ? 'problem' : 'note'} role="status">
      {power.weakNow ? say('monitor.powerSupplyTooWeak')
        : power.slowNow ? say('monitor.deviceRunningSlowerRight')
        : say('monitor.powerWasTooWeak')}
    </p>
  )
}

// ---- pages

function Overview({ now }: { now: Observed }) {
  const last = now.samples.at(-1)
  const { memory } = now
  const disk = now.volumes.find((v) => v.mount === '/') ?? now.volumes[0]
  const heat = last?.temperature ?? now.sensors[0]?.degrees ?? null
  const cores = last?.cores.length ?? 0
  return (
    <>
      <Head title={say('monitor.overview')} />
      <PowerNote now={now} />
      <div className="welcome-row">
        <DeviceCard now={now} />
        <div className="rings">
          <Ring name="CPU" part={(last?.cpu ?? 0) / 100} value={last ? percent(last.cpu) : '–'} note={cores > 1 ? say('monitor.averageCores', { cores }) : cores ? say('monitor.oneCore') : say('monitor.collecting')} onClick={() => showPage('cpu')} />
          <Ring name={say('monitor.memory')} part={memory.used / memory.total} value={percent((memory.used / memory.total) * 100)} note={say('monitor.of', { used: bytes(memory.used, 1024), total: bytes(memory.total, 1024) })} onClick={() => showPage('memory')} />
          {disk && <Ring name={say('monitor.storage')} part={disk.used / (disk.used + disk.free)} value={percent((disk.used / (disk.used + disk.free)) * 100)} note={say('monitor.free', { free: bytes(disk.free) })} onClick={() => showPage('storage')} />}
          {heat !== null && <Ring name={say('monitor.temperature')} part={heat / 100} high={0.75} value={`${Math.round(heat)}°`} note={heat >= 75 ? say('monitor.hotMaySlowDown') : heat >= 60 ? say('monitor.warm') : say('monitor.normal')} onClick={() => showPage('cpu')} />}
        </div>
      </div>
      <div className="cards two">
        <Card title="CPU" value={last && percent(last.cpu)} onClick={() => showPage('cpu')}>
          <Lines now={now} label={say('monitor.cpuUse')} height={96} max={100} format={percent} lines={[{ name: 'CPU', tone: 1, of: (s) => s.cpu }]} />
        </Card>
        <Card title={say('monitor.network')} onClick={() => showPage('network')} value={last && <Legend items={[{ name: say('monitor.down'), tone: 1, value: rate(last.down) }, { name: say('monitor.up'), tone: 2, value: rate(last.up) }]} />}>
          <Lines now={now} label={say('monitor.networkUse')} height={96} atLeast={10_000} format={rate} lines={[{ name: say('monitor.lineDown'), tone: 1, of: (s) => s.down }, { name: say('monitor.lineUp'), tone: 2, of: (s) => s.up }]} />
        </Card>
        <Card title={say('monitor.memory')} value={bytes(memory.used, 1024)} onClick={() => showPage('memory')}>
          <Lines now={now} label={say('monitor.memoryUse')} height={96} max={memory.total} format={(n) => bytes(n, 1024)} lines={[{ name: say('monitor.lineInUse'), tone: 1, of: (s) => s.memory }]} />
        </Card>
        <Card title={say('monitor.storage')} onClick={() => showPage('storage')} value={last && <Legend items={[{ name: say('monitor.read2'), tone: 1, value: rate(last.read) }, { name: say('monitor.write'), tone: 2, value: rate(last.write) }]} />}>
          <Lines now={now} label={say('monitor.storageUse')} height={96} atLeast={100_000} format={rate} lines={[{ name: say('monitor.lineRead'), tone: 1, of: (s) => s.read }, { name: say('monitor.lineWritten'), tone: 2, of: (s) => s.write }]} />
        </Card>
      </div>
      <div className="cards three">
        <Top title={say('monitor.mostCpu')} now={now} of={(p) => p.cpu} show={(p) => percent(p.cpu)} />
        <Top title={say('monitor.mostMemory')} now={now} of={(p) => p.memory} show={(p) => bytes(p.memory, 1024)} />
        <Top title={say('monitor.mostNetwork')} now={now} of={traffic} show={(p) => rate(traffic(p))} />
      </div>
    </>
  )
}

function DeviceCard({ now }: { now: Observed }) {
  const info = useApp((s) => s.info!)
  const cores = now.samples.at(-1)?.cores.length || info.cores
  return (
    <section className="card machine">
      <BoardView model={info.model} />
      <h3>{info.model ? shortModel(info.model) : info.host}</h3>
      <p>{[info.os, cores && say('monitor.cores', { n: cores }), say('monitor.onFor', { uptime: since(now.uptime * 1000) })].filter(Boolean).join(', ')}</p>
      <Speeds now={now} />
    </section>
  )
}

/** How fast the three parts run. A click shows more. */
function Speeds({ now }: { now: Observed }) {
  const last = now.samples.at(-1)
  const ram = ramOf(now, useApp((s) => s.info!.model))
  const parts: { page: MonitorPage; name: string; value: string | null; title: string }[] = [
    { page: 'cpu', name: 'CPU', value: last?.clock ? mhz(last.clock) : null, title: say('monitor.cpuRunsSpeedRight') },
    { page: 'gpu', name: 'GPU', value: last?.v3d ? mhz(last.v3d) : null, title: say('monitor.n3dPartGpuRuns') },
    { page: 'memory', name: 'RAM', value: ram && mhz(ram.speed), title: say('monitor.topSpeedRam') },
  ]
  if (!parts.some((p) => p.value)) return null
  return <div className="speeds">{parts.map((p) => p.value && <button key={p.name} title={p.title} onClick={() => showPage(p.page)}><small>{p.name}</small><b>{p.value}</b></button>)}</div>
}

/** The device tells the speed of its RAM only sometimes. Then the normal speed of the model stands in. */
function ramOf(now: Observed, board: string | null) {
  const model = gpuOf(board)
  const speed = now.chip?.ram.speed ?? model?.ram
  if (!speed) return null
  return { speed, said: !!now.chip?.ram.speed, varies: !!model && model.ramLow < speed, type: model?.ramType ?? null }
}

const memoryParts = ({ memory }: Observed): Part[] => [
  { name: say('monitor.inUse'), kind: 'used', value: memory.used },
  { name: say('monitor.cache'), kind: 'cache', value: memory.cache },
  { name: say('monitor.free2'), kind: 'free', value: memory.free },
]
const inWords = (parts: Part[]) => parts.map((p) => `${p.name} ${bytes(p.value, 1024)}`).join(', ')

function Cpu({ now }: { now: Observed }) {
  const [view, setView] = useState<'average' | 'cores'>('average')
  const info = useApp((s) => s.info!)
  const last = now.samples.at(-1)
  const cores = last?.cores ?? []
  const clock = (i: number) => (now.clocks[i] ? mhz(now.clocks[i]!) : null)
  const range = now.chip?.cpu
  const isPi = /raspberry/i.test(info.model ?? '')
  return (
    <>
      <Head title="CPU">{cores.length > 1 && <Choice label={say('monitor.show')} value={view} options={[{ value: 'average', name: say('monitor.average') }, { value: 'cores', name: say('monitor.eachCore') }]} onChange={setView} />}</Head>
      <PowerNote now={now} />
      {view === 'average' || cores.length < 2 ? (
        <Card title={cores.length === 1 ? say('monitor.onlyCore') : cores.length ? say('monitor.averageOf', { n: cores.length }) : say('monitor.averageAll')} value={last ? percent(last.cpu) : '–'}>
          <Lines now={now} label={say('monitor.cpuUseAverageAll')} height={170} max={100} format={percent} lines={[{ name: 'CPU', tone: 1, of: (s) => s.cpu }]} />
          {cores.length > 1 && (
            <div className="core-bars">
              {cores.map((c, i) => <div key={i}><small>{say('monitor.core', { name: i + 1 })}</small><div className="meter"><i style={{ width: `${c}%` }} /></div><small>{percent(c)}</small></div>)}
            </div>
          )}
        </Card>
      ) : (
        <div className="cards two">
          {cores.map((c, i) => (
            <Card key={i} title={say('monitor.core', { name: i + 1 })} value={<>{clock(i) && <small>{clock(i)}</small>} {percent(c)}</>}>
              <Lines now={now} label={say('monitor.useCore', { name: i + 1 })} height={92} max={100} format={percent} lines={[{ name: say('monitor.lineCore', { name: i + 1 }), tone: 1, of: (s) => s.cores[i] ?? 0 }]} />
            </Card>
          ))}
          {cores.length === 0 && <p className="empty">{say('monitor.collecting')}</p>}
        </div>
      )}
      <dl className="facts">
        <Fact name={say('monitor.programs')}>{percent(now.split.programs)}</Fact>
        <Fact name={say('monitor.system')}>{percent(now.split.system)}</Fact>
        <Fact name={say('monitor.waitingDisks')}>{percent(now.split.waiting)}</Fact>
        <Fact name={say('monitor.load1515')} title={cores.length ? say('monitor.wantedCore', { n: cores.length }) : say('monitor.wantedCoreAll')}>{now.load.map((n) => digits(n, 2)).join('  ')}</Fact>
        {range && <Fact name={say('monitor.frequencyFrom')}>{range.min === range.max ? mhz(range.max) : say('monitor.to2', { min: Math.round(range.min), max: mhz(range.max) })}</Fact>}
        {range?.governor && <Fact name={say('monitor.chosenBy')} title={say('monitor.partLinuxDecidesHow')}>{range.governor}</Fact>}
        <Fact name={say('monitor.processes')}>{now.processes.length}</Fact>
        <Fact name={say('monitor.threads')}>{now.threads}</Fact>
        {!range && <Fact name={say('monitor.runningFor')}>{since(now.uptime * 1000)}</Fact>}
      </dl>
      <div className="cards two">
        {last?.clock != null && (
          <Card title={say('monitor.frequency')} value={mhz(last.clock)}>
            <Lines now={now} label={say('monitor.frequencyCpu')} height={110} max={Math.max(range?.max ?? 0, ...now.samples.map((s) => s.clock ?? 0))} format={mhz} lines={[{ name: say('monitor.lineFrequency'), tone: 1, of: (s) => s.clock ?? 0 }]} />
            <p className="foot">{sentences(range && range.min < range.max ? say('monitor.goesUpWhenThere') : say('monitor.staysSame'), cores.length > 1 && say('monitor.fastestCoreCounts'))}</p>
          </Card>
        )}
        {last && last.temperature !== null ? (
          <Card title={say('monitor.temperature')} value={`${digits(last.temperature, 1)} °C`}>
            <Lines now={now} label={say('monitor.temperature')} height={110} max={100} format={(n) => `${Math.round(n)} °C`} limit={isPi ? { value: 80, name: say('monitor.slowsDown80C') } : undefined} lines={[{ name: say('monitor.lineTemperature'), tone: 2, of: (s) => s.temperature ?? 0 }]} />
            <p className="foot">{now.sensors.length > 1 ? now.sensors.map((s) => `${s.name} ${digits(s.degrees, 1)} °C`).join(', ') : cores.length > 1 ? say('monitor.allCoresShareOne') : say('monitor.measuredInsideChip')}</p>
          </Card>
        ) : (
          <Card title={say('monitor.temperature')}><p className="none">{last ? say('monitor.deviceHasNoSensor') : say('monitor.collecting')}</p></Card>
        )}
        {last?.clock == null && <Top title={say('monitor.mostCpu')} now={now} of={(p) => p.cpu} show={(p) => percent(p.cpu)} count={6} note={ONE_CORE} />}
      </div>
      {last?.clock != null && <Top title={say('monitor.mostCpu')} now={now} of={(p) => p.cpu} show={(p) => percent(p.cpu)} count={6} note={ONE_CORE} />}
    </>
  )
}

function Memory({ now }: { now: Observed }) {
  const { memory, swap } = now
  const parts = memoryParts(now)
  const swapParts: Part[] = [{ name: say('monitor.swapUse'), kind: 'swap', value: swap.used }, { name: say('monitor.free2'), kind: 'free', value: swap.total - swap.used }]
  const share = (n: number) => percent((n / memory.total) * 100)
  const high = memory.used / memory.total >= 0.9
  const ram = ramOf(now, useApp((s) => s.info!.model))
  const volts = now.chip?.ram.volts
  const reserved = now.chip?.reserved
  return (
    <>
      <Head title={say('monitor.memory')} />
      <section className="card ram">
        <div className="sticks">
          <figure>
            <Stick label={inWords(parts)} parts={parts} high={high} />
            <figcaption>{say('monitor.ram')}<b>{bytes(memory.total, 1024)}</b></figcaption>
          </figure>
          <dl>
            <div><dt><i className="free" />{say('monitor.free2')}</dt><dd>{bytes(memory.free, 1024)}</dd></div>
            <div><dt><i className="cache" />{say('monitor.cache')}</dt><dd>{bytes(memory.cache, 1024)}</dd><small>{say('monitor.freeWhenNeeded')}</small></div>
            <div className="main"><dt><i className={high ? 'used high' : 'used'} />{high ? rich('monitor.inUseHigh') : say('monitor.inUse')}</dt><dd>{share(memory.used)}</dd><small>{bytes(memory.used, 1024)}</small></div>
          </dl>
          {swap.total > 0 && (
            <figure>
              <Stick size="thin" label={inWords(swapParts)} parts={swapParts} />
              <figcaption title={say('monitor.swapHoldsWhatDoes')}>{say('monitor.swap')}<b>{bytes(swap.total, 1024)}</b></figcaption>
            </figure>
          )}
        </div>
        <div className="ram-charts">
          <header><h3>{say('monitor.ramUse')}</h3><b>{bytes(memory.used, 1024)}</b></header>
          <Lines now={now} label={say('monitor.memoryUse')} height={swap.total > 0 ? 138 : 250} max={memory.total} format={(n) => bytes(n, 1024)} lines={[{ name: say('monitor.lineInUse'), tone: 1, of: (s) => s.memory }]} />
          {swap.total > 0 && (
            <>
              <header><h3>{say('monitor.swapUse')}</h3><b>{bytes(swap.used, 1024)}</b></header>
              <Lines now={now} label={say('monitor.swapUse2')} height={70} max={swap.total} format={(n) => bytes(n, 1024)} lines={[{ name: say('monitor.lineSwap'), tone: 2, of: (s) => s.swap }]} />
            </>
          )}
        </div>
      </section>
      {ram && (
        <dl className="facts">
          <Fact name={ram.said ? say('monitor.frequency') : say('monitor.normalFrequency')} title={ram.varies ? say('monitor.mayRunSlowerWhen') : undefined}>{ram.varies ? say('monitor.upTo', { speed: mhz(ram.speed) }) : mhz(ram.speed)}</Fact>
          {ram.type && <Fact name={say('monitor.kind')}>{ram.type}</Fact>}
          {volts && <Fact name={say('monitor.voltage')}>{digits(volts, 2)} V</Fact>}
          {reserved && <Fact name={say('monitor.onlyGpu')} title={say('monitor.partRamNotNumbers')}>{bytes(reserved, 1024)}</Fact>}
        </dl>
      )}
      <Card title={say('monitor.mostMemory')}>
        <Columns now={now} of={(p) => p.memory} show={(p) => bytes(p.memory, 1024)} more={(p) => share(p.memory)} />
        <p className="foot">{sentences(say('monitor.sharedCounts'), swap.total === 0 && say('monitor.usesNoSwap'))}</p>
      </Card>
    </>
  )
}

/** The processes that use the most of something, as columns side by side. */
function Columns({ now, of, show, more }: { now: Observed; of: (p: Process) => number; show: (p: Process) => string; more: (p: Process) => string }) {
  const most = now.processes.filter((p) => of(p) > 0).toSorted((a, b) => of(b) - of(a)).slice(0, 8)
  const top = most[0] ? of(most[0]) : 1
  return (
    <ol className="towers">
      {most.map((p) => (
        <li key={`${p.pid}:${p.start}`}>
          <button onClick={() => showProcess(p.pid)} title={say('monitor.showProcess', { command: p.command })}>
            <span className="tower"><b>{show(p)}</b><i style={{ height: `${(of(p) / top) * 100}%` }} /></span>
            <span className="who">{p.name}</span><small>{more(p)}</small>
          </button>
        </li>
      ))}
    </ol>
  )
}

const RateRows = ({ rows, words }: { rows: Rate[]; words: [string, string] }) => (
  <table className="rates">
    <thead><tr><th /><th>{words[0]}</th><th>{words[1]}</th><th>{say('monitor.inAll', { what: words[0] })}</th><th>{say('monitor.inAll', { what: words[1] })}</th></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.name}><th scope="row">{r.name}</th><td>{rate(r.in)}</td><td>{rate(r.out)}</td><td>{bytes(r.totalIn)}</td><td>{bytes(r.totalOut)}</td></tr>)}</tbody>
  </table>
)

function Storage({ now }: { now: Observed }) {
  const last = now.samples.at(-1)
  const limited = useMonitor((s) => s.limited)
  const spaces = useSpace()
  return (
    <>
      <Head title={say('monitor.storage')} />
      <div className="cards volumes">
        {now.volumes.map((v) => {
          const part = partOf(v)
          return (
            <section className="card volume" key={v.mount} role="meter" aria-label={say('monitor.spaceUsed', { mount: v.mount })} aria-valuenow={Math.round(part * 100)} aria-valuemin={0} aria-valuemax={100}>
              <Medium small={v.mount !== '/'} card={isCard(v.source)} part={part} shares={spaces[v.mount]?.space?.shares} size={v.mount === '/' ? v.size : undefined} />
              <div>
                <h3>{v.mount === '/' ? say('monitor.system') : v.mount}</h3>
                <p className="big"><b>{percent(part * 100)}</b><span>{say('monitor.inUse2')}</span></p>
                <p className="foot">{say('monitor.free', { free: bytes(v.free) })}<br />{say('monitor.of2', { size: bytes(v.size), type: v.type })}<br />{v.source}</p>
                {v.mount === '/' && <button className="link" onClick={() => openSettings('storage')}>{say('monitor.whatTakesUpSpace')}</button>}
              </div>
            </section>
          )
        })}
      </div>
      <Card title={say('monitor.activity')} value={last && <Legend items={[{ name: say('monitor.read2'), tone: 1, value: rate(last.read) }, { name: say('monitor.write'), tone: 2, value: rate(last.write) }]} />}>
        <Lines now={now} label={say('monitor.storageActivity')} height={150} atLeast={100_000} format={rate} lines={[{ name: say('monitor.lineRead'), tone: 1, of: (s) => s.read }, { name: say('monitor.lineWritten'), tone: 2, of: (s) => s.write }]} />
      </Card>
      <div className="cards two">
        <Top title={say('monitor.mostReadingWriting')} now={now} of={diskUse} show={(p) => rate(diskUse(p))} count={6} note={limited ? say('monitor.onlyOwnProcessesChoose') : undefined} />
        <Card title={say('monitor.disks')}>{now.disks.length ? <RateRows rows={now.disks} words={[say('monitor.readSoFar'), say('monitor.written')]} /> : <p className="none">{say('monitor.deviceNamesNoDisks')}</p>}</Card>
      </div>
    </>
  )
}

function Network({ now }: { now: Observed }) {
  const last = now.samples.at(-1)
  const byPid = new Map(now.processes.map((p) => [p.pid, p]))
  const ports = now.processes
    .flatMap((p) => p.ports.map((port) => ({ port, p })))
    .toSorted((a, b) => a.port.number - b.port.number || a.p.pid - b.p.pid)
    // Workers share the port of their parent. One line is enough.
    .filter(({ port }, i, all) => !(all[i - 1]?.port.number === port.number && all[i - 1]?.port.protocol === port.protocol))
  return (
    <>
      <Head title={say('monitor.network')} />
      <Card title={say('monitor.allNetworkCards')} value={last && <Legend items={[{ name: say('monitor.download'), tone: 1, value: rate(last.down) }, { name: say('monitor.upload'), tone: 2, value: rate(last.up) }]} />}>
        <Lines now={now} label={say('monitor.networkUse')} height={170} atLeast={10_000} format={rate} lines={[{ name: say('monitor.lineDownload'), tone: 1, of: (s) => s.down }, { name: say('monitor.lineUpload'), tone: 2, of: (s) => s.up }]} />
      </Card>
      <div className="cards two">
        <Top title={say('monitor.mostNetwork')} now={now} of={traffic} show={(p) => inOut(p.down, p.up)} count={7} note={say('monitor.countsTcpConnectionsDevice')} />
        <Card title={say('monitor.networkCards')}><RateRows rows={now.cards} words={[say('monitor.down'), say('monitor.up')]} /></Card>
        <Card title={say('monitor.openConnections')} value={now.connections.length}>
          <ul className="rows">
            {now.connections.slice(0, 10).map((c) => {
              const p = c.pid === null ? undefined : byPid.get(c.pid)
              return (
                <li key={c.key}>
                  <span><b>{c.peer}</b><small>{say('monitor.port', { port: c.port })}{p && <>, <button onClick={() => showProcess(p.pid)}>{p.name}</button></>}</small></span>
                  <small>{inOut(c.down, c.up)}</small>
                </li>
              )
            })}
            {now.connections.length === 0 && <li className="none">{say('monitor.noneRightNow')}</li>}
          </ul>
        </Card>
        <Card title={say('monitor.portsProgramsListen')} value={ports.length}>
          <ul className="rows">
            {ports.map(({ port, p }) => (
              <li key={`${port.protocol}${port.number}`}>
                <span><b>{port.number}</b><small>{port.protocol}, <button onClick={() => showProcess(p.pid)}>{p.name}</button></small></span>
                <small>{port.open ? say('monitor.openNetwork') : say('monitor.deviceOnly')}</small>
              </li>
            ))}
            {ports.length === 0 && <li className="none">{say('monitor.noneAppCanSee')}</li>}
          </ul>
        </Card>
      </div>
    </>
  )
}

