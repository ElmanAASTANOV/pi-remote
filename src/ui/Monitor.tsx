import { useEffect, useState, type ReactNode } from 'react'
import { age, bytes, percent, rate, span } from '../format'
import { RATES, setEvery, showPage, showProcess, startWatching, stopWatching, useMonitor, type MonitorPage } from '../monitor'
import { gpuOf } from '../probe/graphics'
import type { Observed, Process, Rate, Sample } from '../probe/monitor'
import { useSpace } from '../space'
import { openSettings, useApp, type AppName } from '../store'
import { shortModel } from '../board/boards'
import { BoardView } from './BoardView'
import { Chart, Legend, Ring, Spark, Stick, type Part, type Series } from './Chart'
import { GpuPage, hasGpu } from './Gpu'
import { Icon, type IconName } from './icons'
import { LogView } from './LogView'
import { isCard, Medium, partOf } from './Medium'
import { Processes } from './Processes'

const RANGES = [{ seconds: 120, name: '2 min' }, { seconds: 300, name: '5 min' }, { seconds: 600, name: '10 min' }]

/** Tells whether this page can be seen at all. */
function usePageVisible() {
  const [visible, setVisible] = useState(!document.hidden)
  useEffect(() => {
    const change = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', change)
    return () => document.removeEventListener('visibilitychange', change)
  }, [])
  return visible
}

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
    { id: 'overview', name: 'Overview', icon: 'gauge' },
    { id: 'cpu', name: 'CPU', icon: 'cpu', value: last && percent(last.cpu), spark: recent('cpu'), max: 100 },
    ...(withGpu ? [{ id: 'gpu' as const, name: 'GPU', icon: 'gpu' as const, value: last ? (last.gpu !== null ? percent(last.gpu) : last.v3d ? mhz(last.v3d) : undefined) : undefined, spark: recent(last?.gpu != null ? 'gpu' : 'v3d'), max: last?.gpu != null ? 100 : Math.max(gpuOf(board)?.v3d ?? 1, ...recent('v3d')) }] : []),
    { id: 'memory', name: 'Memory', icon: 'memory', value: now ? percent((now.memory.used / now.memory.total) * 100) : undefined, spark: recent('memory'), max: now?.memory.total },
    { id: 'storage', name: 'Storage', icon: 'storage', value: last && rate(last.read + last.write), spark: now?.samples.slice(-30).map((s) => s.read + s.write) },
    { id: 'network', name: 'Network', icon: 'network', value: last && rate(last.down + last.up), spark: now?.samples.slice(-30).map((s) => s.down + s.up) },
    { id: 'processes', name: 'Processes', icon: 'tree', value: now ? String(now.processes.length) : undefined },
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
        {problem && <p className="problem strip" role="alert">{problem} Trying again…</p>}
        {limited && (
          <p className="acting">
            <Icon name="lock" size={15} />
            <span>Ports, folders and use of other users' processes are hidden from {useApp.getState().info?.user}.</span>
            <button onClick={() => startWatching(true)}>Show everything</button>
          </p>
        )}
        {!now ? (
          <div className="empty big"><span className="spinner" /> Reading the device…</div>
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
  return <PaceBar readAt={readAt} live={live} paused={paused}><button className="round" title={paused ? 'Go on' : 'Pause'} aria-label={paused ? 'Go on' : 'Pause'} onClick={() => useMonitor.setState({ paused: !paused })}><Icon name={paused ? 'play' : 'pause'} size={15} /></button></PaceBar>
}

/** Above every page with live numbers: how often the device is read, which counts for all of them, and if it still answers. */
const paceName = (seconds: number) => (seconds < 60 ? `${seconds} s` : `${seconds / 60} min`)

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
  const state = paused ? 'Paused' : !readAt || !live ? 'Asking the device…' : late ? `Nothing new for ${quiet} s` : own ? `Read ${age(quiet * 1000)}` : 'Live'
  return (
    <div className="pace">
      <span className={paused ? 'beat' : late ? 'beat late' : live ? 'beat live' : 'beat'} role="status">{!paused && !live ? <span className="spinner" /> : <i key={readAt} />}{state}</span>
      <span className="pace-name">Refresh every</span>
      <Choice label="Refresh every" value={every} options={(own?.rates ?? RATES).map((r) => ({ value: r, name: paceName(r) }))} onChange={own?.choose ?? setEvery} />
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
      <Choice label="Time shown" value={range} options={RANGES.map((r) => ({ value: r.seconds, name: r.name }))} onChange={(range) => useMonitor.setState({ range })} />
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
            <button onClick={() => showProcess(p.pid)} title={`${p.command}\nShow this process`}>
              <span>{p.name}</span><small>{show(p)}</small>
              <i style={{ width: `${(of(p) / top) * 100}%` }} />
            </button>
          </li>
        ))}
        {most.length === 0 && <li className="none">Nothing right now</li>}
      </ol>
      {note && <p className="foot">{note}</p>}
    </Card>
  )
}

const inOut = (a: number, b: number) => `↓ ${rate(a)}  ↑ ${rate(b)}`
const traffic = (p: Process) => p.down + p.up
const diskUse = (p: Process) => (p.read ?? 0) + (p.write ?? 0)
const ONE_CORE = 'For a process, 100% means one full core.'

function PowerNote({ now }: { now: Observed }) {
  const { power } = now
  if (!power || !(power.weakNow || power.slowNow || power.weakBefore)) return null
  return (
    <p className={power.weakNow || power.slowNow ? 'problem' : 'note'} role="status">
      {power.weakNow ? 'The power supply is too weak right now. The device may slow down or stop. Try a stronger supply or a shorter cable.'
        : power.slowNow ? 'The device is running slower right now to cool down.'
        : 'The power was too weak at least once since the device started. If that happens often, try a stronger supply.'}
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
      <Head title="Overview" />
      <PowerNote now={now} />
      <div className="welcome-row">
        <DeviceCard now={now} />
        <div className="rings">
          <Ring name="CPU" part={(last?.cpu ?? 0) / 100} value={last ? percent(last.cpu) : '–'} note={cores > 1 ? `average of ${cores} cores` : cores ? 'one core' : 'Collecting…'} onClick={() => showPage('cpu')} />
          <Ring name="Memory" part={memory.used / memory.total} value={percent((memory.used / memory.total) * 100)} note={`${bytes(memory.used, 1024)} of ${bytes(memory.total, 1024)}`} onClick={() => showPage('memory')} />
          {disk && <Ring name="Storage" part={disk.used / (disk.used + disk.free)} value={percent((disk.used / (disk.used + disk.free)) * 100)} note={`${bytes(disk.free)} free`} onClick={() => showPage('storage')} />}
          {heat !== null && <Ring name="Temperature" part={heat / 100} high={0.75} value={`${Math.round(heat)}°`} note={heat >= 75 ? 'hot, it may slow down' : heat >= 60 ? 'warm' : 'normal'} onClick={() => showPage('cpu')} />}
        </div>
      </div>
      <div className="cards two">
        <Card title="CPU" value={last && percent(last.cpu)} onClick={() => showPage('cpu')}>
          <Lines now={now} label="CPU use" height={96} max={100} format={percent} lines={[{ name: 'CPU', tone: 1, of: (s) => s.cpu }]} />
        </Card>
        <Card title="Network" onClick={() => showPage('network')} value={last && <Legend items={[{ name: 'Down', tone: 1, value: rate(last.down) }, { name: 'Up', tone: 2, value: rate(last.up) }]} />}>
          <Lines now={now} label="Network use" height={96} atLeast={10_000} format={rate} lines={[{ name: 'down', tone: 1, of: (s) => s.down }, { name: 'up', tone: 2, of: (s) => s.up }]} />
        </Card>
        <Card title="Memory" value={bytes(memory.used, 1024)} onClick={() => showPage('memory')}>
          <Lines now={now} label="Memory use" height={96} max={memory.total} format={(n) => bytes(n, 1024)} lines={[{ name: 'in use', tone: 1, of: (s) => s.memory }]} />
        </Card>
        <Card title="Storage" onClick={() => showPage('storage')} value={last && <Legend items={[{ name: 'Read', tone: 1, value: rate(last.read) }, { name: 'Write', tone: 2, value: rate(last.write) }]} />}>
          <Lines now={now} label="Storage use" height={96} atLeast={100_000} format={rate} lines={[{ name: 'read', tone: 1, of: (s) => s.read }, { name: 'written', tone: 2, of: (s) => s.write }]} />
        </Card>
      </div>
      <div className="cards three">
        <Top title="Most CPU" now={now} of={(p) => p.cpu} show={(p) => percent(p.cpu)} />
        <Top title="Most memory" now={now} of={(p) => p.memory} show={(p) => bytes(p.memory, 1024)} />
        <Top title="Most network" now={now} of={traffic} show={(p) => rate(traffic(p))} />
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
      <p>{[info.os, cores && `${cores} ${cores === 1 ? 'core' : 'cores'}`, `on for ${span(now.uptime * 1000)}`].filter(Boolean).join(', ')}</p>
      <Speeds now={now} />
    </section>
  )
}

/** How fast the three parts run. A click shows more. */
function Speeds({ now }: { now: Observed }) {
  const last = now.samples.at(-1)
  const ram = ramOf(now, useApp((s) => s.info!.model))
  const parts: { page: MonitorPage; name: string; value: string | null; title: string }[] = [
    { page: 'cpu', name: 'CPU', value: last?.clock ? mhz(last.clock) : null, title: 'The CPU runs at this speed right now' },
    { page: 'gpu', name: 'GPU', value: last?.v3d ? mhz(last.v3d) : null, title: 'The 3D part of the GPU runs at this speed right now' },
    { page: 'memory', name: 'RAM', value: ram && mhz(ram.speed), title: 'The top speed of the RAM' },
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
  { name: 'In use', kind: 'used', value: memory.used },
  { name: 'Cache', kind: 'cache', value: memory.cache },
  { name: 'Free', kind: 'free', value: memory.free },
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
      <Head title="CPU">{cores.length > 1 && <Choice label="Show" value={view} options={[{ value: 'average', name: 'Average' }, { value: 'cores', name: 'Each core' }]} onChange={setView} />}</Head>
      <PowerNote now={now} />
      {view === 'average' || cores.length < 2 ? (
        <Card title={cores.length === 1 ? 'The only core' : `Average of ${cores.length || 'all'} cores`} value={last ? percent(last.cpu) : '–'}>
          <Lines now={now} label="CPU use, average of all cores" height={170} max={100} format={percent} lines={[{ name: 'CPU', tone: 1, of: (s) => s.cpu }]} />
          {cores.length > 1 && (
            <div className="core-bars">
              {cores.map((c, i) => <div key={i}><small>Core {i + 1}</small><div className="meter"><i style={{ width: `${c}%` }} /></div><small>{percent(c)}</small></div>)}
            </div>
          )}
        </Card>
      ) : (
        <div className="cards two">
          {cores.map((c, i) => (
            <Card key={i} title={`Core ${i + 1}`} value={<>{clock(i) && <small>{clock(i)}</small>} {percent(c)}</>}>
              <Lines now={now} label={`Use of core ${i + 1}`} height={92} max={100} format={percent} lines={[{ name: `core ${i + 1}`, tone: 1, of: (s) => s.cores[i] ?? 0 }]} />
            </Card>
          ))}
          {cores.length === 0 && <p className="empty">Collecting…</p>}
        </div>
      )}
      <dl className="facts">
        <Fact name="Programs">{percent(now.split.programs)}</Fact>
        <Fact name="System">{percent(now.split.system)}</Fact>
        <Fact name="Waiting for disks">{percent(now.split.waiting)}</Fact>
        <Fact name="Load, 1, 5, 15 min" title={`How many processes wanted a core. Above ${cores.length || 'the number of cores'}, some had to wait.`}>{now.load.map((n) => n.toFixed(2)).join('  ')}</Fact>
        {range && <Fact name="Frequency from, to">{range.min === range.max ? mhz(range.max) : `${Math.round(range.min)} to ${mhz(range.max)}`}</Fact>}
        {range?.governor && <Fact name="Chosen by" title="The part of Linux that decides how fast the CPU runs.">{range.governor}</Fact>}
        <Fact name="Processes">{now.processes.length}</Fact>
        <Fact name="Threads">{now.threads}</Fact>
        {!range && <Fact name="Running for">{span(now.uptime * 1000)}</Fact>}
      </dl>
      <div className="cards two">
        {last?.clock != null && (
          <Card title="Frequency" value={mhz(last.clock)}>
            <Lines now={now} label="Frequency of the CPU" height={110} max={Math.max(range?.max ?? 0, ...now.samples.map((s) => s.clock ?? 0))} format={mhz} lines={[{ name: 'frequency', tone: 1, of: (s) => s.clock ?? 0 }]} />
            <p className="foot">{range && range.min < range.max ? 'It goes up when there is work, and down to stay cool.' : 'It stays the same.'}{cores.length > 1 && ' The fastest core counts.'}</p>
          </Card>
        )}
        {last && last.temperature !== null ? (
          <Card title="Temperature" value={`${last.temperature.toFixed(1)} °C`}>
            <Lines now={now} label="Temperature" height={110} max={100} format={(n) => `${Math.round(n)} °C`} limit={isPi ? { value: 80, name: 'slows down at 80 °C' } : undefined} lines={[{ name: 'temperature', tone: 2, of: (s) => s.temperature ?? 0 }]} />
            <p className="foot">{now.sensors.length > 1 ? now.sensors.map((s) => `${s.name} ${s.degrees.toFixed(1)} °C`).join(', ') : cores.length > 1 ? 'All cores share one sensor.' : 'Measured inside the chip.'}</p>
          </Card>
        ) : (
          <Card title="Temperature"><p className="none">{last ? 'This device has no sensor the app can read.' : 'Collecting…'}</p></Card>
        )}
        {last?.clock == null && <Top title="Most CPU" now={now} of={(p) => p.cpu} show={(p) => percent(p.cpu)} count={6} note={ONE_CORE} />}
      </div>
      {last?.clock != null && <Top title="Most CPU" now={now} of={(p) => p.cpu} show={(p) => percent(p.cpu)} count={6} note={ONE_CORE} />}
    </>
  )
}

function Memory({ now }: { now: Observed }) {
  const { memory, swap } = now
  const parts = memoryParts(now)
  const swapParts: Part[] = [{ name: 'Swap in use', kind: 'swap', value: swap.used }, { name: 'Free', kind: 'free', value: swap.total - swap.used }]
  const share = (n: number) => percent((n / memory.total) * 100)
  const high = memory.used / memory.total >= 0.9
  const ram = ramOf(now, useApp((s) => s.info!.model))
  const volts = now.chip?.ram.volts
  const reserved = now.chip?.reserved
  return (
    <>
      <Head title="Memory" />
      <section className="card ram">
        <div className="sticks">
          <figure>
            <Stick label={inWords(parts)} parts={parts} high={high} />
            <figcaption>RAM<b>{bytes(memory.total, 1024)}</b></figcaption>
          </figure>
          <dl>
            <div><dt><i className="free" />Free</dt><dd>{bytes(memory.free, 1024)}</dd></div>
            <div><dt><i className="cache" />Cache</dt><dd>{bytes(memory.cache, 1024)}</dd><small>free when needed</small></div>
            <div className="main"><dt><i className={high ? 'used high' : 'used'} />In use{high && <em> High</em>}</dt><dd>{share(memory.used)}</dd><small>{bytes(memory.used, 1024)}</small></div>
          </dl>
          {swap.total > 0 && (
            <figure>
              <Stick size="thin" label={inWords(swapParts)} parts={swapParts} />
              <figcaption title="Swap holds what does not fit into memory. It is much slower.">Swap<b>{bytes(swap.total, 1024)}</b></figcaption>
            </figure>
          )}
        </div>
        <div className="ram-charts">
          <header><h3>RAM in use</h3><b>{bytes(memory.used, 1024)}</b></header>
          <Lines now={now} label="Memory use" height={swap.total > 0 ? 138 : 250} max={memory.total} format={(n) => bytes(n, 1024)} lines={[{ name: 'in use', tone: 1, of: (s) => s.memory }]} />
          {swap.total > 0 && (
            <>
              <header><h3>Swap in use</h3><b>{bytes(swap.used, 1024)}</b></header>
              <Lines now={now} label="Swap use" height={70} max={swap.total} format={(n) => bytes(n, 1024)} lines={[{ name: 'swap', tone: 2, of: (s) => s.swap }]} />
            </>
          )}
        </div>
      </section>
      {ram && (
        <dl className="facts">
          <Fact name={ram.said ? 'Frequency' : 'Normal frequency'} title={ram.varies ? 'It may run slower when there is little to do. The device does not tell its speed of the moment.' : undefined}>{ram.varies ? `up to ${mhz(ram.speed)}` : mhz(ram.speed)}</Fact>
          {ram.type && <Fact name="Kind">{ram.type}</Fact>}
          {volts && <Fact name="Voltage">{volts.toFixed(2)} V</Fact>}
          {reserved && <Fact name="Only for the GPU" title="This part of the RAM is not in the numbers above.">{bytes(reserved, 1024)}</Fact>}
        </dl>
      )}
      <Card title="Most memory">
        <Columns now={now} of={(p) => p.memory} show={(p) => bytes(p.memory, 1024)} more={(p) => share(p.memory)} />
        <p className="foot">Memory that processes share counts for each of them, so the sum can be larger than what is in use.{swap.total === 0 && ' This device uses no swap.'}</p>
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
          <button onClick={() => showProcess(p.pid)} title={`${p.command}\nShow this process`}>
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
    <thead><tr><th /><th>{words[0]}</th><th>{words[1]}</th><th>{words[0]} in all</th><th>{words[1]} in all</th></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.name}><th scope="row">{r.name}</th><td>{rate(r.in)}</td><td>{rate(r.out)}</td><td>{bytes(r.totalIn)}</td><td>{bytes(r.totalOut)}</td></tr>)}</tbody>
  </table>
)

function Storage({ now }: { now: Observed }) {
  const last = now.samples.at(-1)
  const limited = useMonitor((s) => s.limited)
  const spaces = useSpace()
  return (
    <>
      <Head title="Storage" />
      <div className="cards volumes">
        {now.volumes.map((v) => {
          const part = partOf(v)
          return (
            <section className="card volume" key={v.mount} role="meter" aria-label={`Space used on ${v.mount}`} aria-valuenow={Math.round(part * 100)} aria-valuemin={0} aria-valuemax={100}>
              <Medium small={v.mount !== '/'} card={isCard(v.source)} part={part} shares={spaces[v.mount]?.space?.shares} size={v.mount === '/' ? v.size : undefined} />
              <div>
                <h3>{v.mount === '/' ? 'System' : v.mount}</h3>
                <p className="big"><b>{percent(part * 100)}</b><span>in use</span></p>
                <p className="foot">{bytes(v.free)} free<br />of {bytes(v.size)}, {v.type}<br />{v.source}</p>
                {v.mount === '/' && <button className="link" onClick={() => openSettings('storage')}>What takes up the space</button>}
              </div>
            </section>
          )
        })}
      </div>
      <Card title="Activity" value={last && <Legend items={[{ name: 'Read', tone: 1, value: rate(last.read) }, { name: 'Write', tone: 2, value: rate(last.write) }]} />}>
        <Lines now={now} label="Storage activity" height={150} atLeast={100_000} format={rate} lines={[{ name: 'read', tone: 1, of: (s) => s.read }, { name: 'written', tone: 2, of: (s) => s.write }]} />
      </Card>
      <div className="cards two">
        <Top title="Most reading and writing" now={now} of={diskUse} show={(p) => rate(diskUse(p))} count={6} note={limited ? 'Only your own processes. Choose "Show everything" for all.' : undefined} />
        <Card title="Disks">{now.disks.length ? <RateRows rows={now.disks} words={['Read', 'Written']} /> : <p className="none">The device names no disks.</p>}</Card>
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
      <Head title="Network" />
      <Card title="All network cards" value={last && <Legend items={[{ name: 'Download', tone: 1, value: rate(last.down) }, { name: 'Upload', tone: 2, value: rate(last.up) }]} />}>
        <Lines now={now} label="Network use" height={170} atLeast={10_000} format={rate} lines={[{ name: 'download', tone: 1, of: (s) => s.down }, { name: 'upload', tone: 2, of: (s) => s.up }]} />
      </Card>
      <div className="cards two">
        <Top title="Most network" now={now} of={traffic} show={(p) => inOut(p.down, p.up)} count={7} note="Counts TCP connections. The device keeps no count for UDP, such as video calls or DNS." />
        <Card title="Network cards"><RateRows rows={now.cards} words={['Down', 'Up']} /></Card>
        <Card title="Open connections" value={now.connections.length}>
          <ul className="rows">
            {now.connections.slice(0, 10).map((c) => {
              const p = c.pid === null ? undefined : byPid.get(c.pid)
              return (
                <li key={c.key}>
                  <span><b>{c.peer}</b><small>port {c.port}{p && <>, <button onClick={() => showProcess(p.pid)}>{p.name}</button></>}</small></span>
                  <small>{inOut(c.down, c.up)}</small>
                </li>
              )
            })}
            {now.connections.length === 0 && <li className="none">None right now</li>}
          </ul>
        </Card>
        <Card title="Ports that programs listen on" value={ports.length}>
          <ul className="rows">
            {ports.map(({ port, p }) => (
              <li key={`${port.protocol}${port.number}`}>
                <span><b>{port.number}</b><small>{port.protocol}, <button onClick={() => showProcess(p.pid)}>{p.name}</button></small></span>
                <small>{port.open ? 'open to the network' : 'this device only'}</small>
              </li>
            ))}
            {ports.length === 0 && <li className="none">None the app can see</li>}
          </ul>
        </Card>
      </div>
    </>
  )
}

