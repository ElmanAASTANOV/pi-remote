/** Your apps on the device, kept running by Stoker. */
import { useUpdateOf } from '../../src/shop'
import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { addressesOf, knowsFlue, loadFlue, openSite, useFlue, useKnown } from '../../src/flue'
import { bytes, percent, rate } from '../../src/format'
import { useMonitor } from '../../src/monitor'
import { BALANCES, balanceOf, FLUE, listed, waysTo } from '../../src/probe/flue'
import { copyKey, copyPorts, phaseText, shortSpan, titleOf, USES, type Sample, type Service, type Use } from '../../src/probe/services'
import { change, followLog, installStoker, leaveServices, openServices, sizeOf, useServices, webAddress } from '../../src/services'
import { useApp } from '../../src/store'
import { Chart, Legend, Spark, type Series, type Tone } from '../../src/ui/Chart'
import { Icon, type IconName } from '../../src/ui/icons'
import { CODES, kindOf } from '../../src/ui/LogView'
import { Fan, toneOf } from '../../src/ui/ServiceCopies'
import { askToDeleteService, askToStopService } from './careful'
import { back, open } from './nav'
import { Badge, Bar, buzz, Chips, Empty, Group, IconButton, Next, Restarting, Row, Scroll, showActions, Spinner, Tabs } from './parts'
import { RefreshBar } from './Refresh'
import { Access, Address } from './ServiceAccess'
import { UnitsPage } from './Units'
import { FlueBadge, UpdateStrip } from './WebParts'

const isOn = (s: Service) => s.pid !== null || s.phase === 'waiting' || !!s.copies?.some((c) => c.pid !== null)
const NONE: Sample[] = []
const STOKER = '/etc/stoker/services'

/** The list comes in as long as a page of this kind is in sight. A page with a button to pause stops once it has one. */
export function useList(mayPause = false) {
  const live = useApp((s) => s.live && !s.away)
  const { every, paused } = useMonitor()
  const rests = useServices((s) => mayPause && paused && !!s.list)
  useEffect(() => {
    if (!live || rests) return
    void openServices()
    return leaveServices
  }, [live, every, rests])
}

/** Which addresses lead to the apps. It never asks for a password by itself. */
function useAddresses() {
  const live = useApp((s) => s.live && !s.away)
  useEffect(() => { if (live && knowsFlue()) void loadFlue() }, [live])
}

const useSide = create<{ side: 'apps' | 'system'; order: Order }>(() => ({ side: 'apps', order: 'Needs a look' }))
type Order = 'Needs a look' | 'Name' | Use
const ORDERS: Order[] = ['Needs a look', 'Name', ...USES.map((u) => u.name)]

export function ServicesHome() {
  const side = useSide((s) => s.side)
  return (
    <>
      {side === 'apps' ? <Apps /> : <UnitsPage />}
      <Tabs label="Whose services" value={side} options={[{ value: 'apps', name: 'My apps', icon: 'program' }, { value: 'system', name: 'System', icon: 'gear' }]} onChange={(to) => useSide.setState({ side: to })} />
    </>
  )
}

function Apps() {
  useList()
  useAddresses()
  const { stoker, list, problem, doing } = useServices()
  const away = useApp((s) => !!s.away)
  const more = () => showActions({ title: 'Service Manager', note: stoker?.version ? `Stoker ${stoker.version}` : undefined, items: [{ label: 'Show Stoker in the Store', icon: 'store', run: () => open({ is: 'store-app', id: 'stoker' }, 'store') }] })
  const ready = stoker?.version && stoker.running && !stoker.problem
  const mine = list?.services.filter((s) => s.name !== FLUE) ?? []
  const bad = mine.filter(needsLook).length
  const on = mine.filter((s) => s.phase === 'running').length
  return (
    <>
      <Bar title="Services" note={!ready || !mine.length || away ? undefined : bad ? `${bad} ${bad === 1 ? 'needs' : 'need'} a look` : on === mine.length ? 'All run' : `${on} of ${mine.length} run`}>{ready && <IconButton icon="dots" label="More" onClick={more} />}</Bar>
      <Scroll onRefresh={openServicesOnce}>
        {away ? <Restarting /> : !stoker ? problem ? <Empty icon="warning" title="No answer yet" text={`${problem} The app keeps trying.`} /> : <Spinner text="Asking the device…" />
          : stoker.problem ? <Empty icon="warning" title="Not on this device" text={stoker.problem} />
            : !ready ? <Setup stopped={!!stoker.version} busy={doing === 'install'} problem={problem} />
              : !list ? <Spinner text="Reading the services…" /> : <List />}
      </Scroll>
      {ready && list && !away && <button className="fab wide" onClick={() => open({ is: 'new-service' })}><Icon name="plus" size={26} /> New</button>}
    </>
  )
}
const needsLook = (s: Service) => s.phase === 'failed' || (s.phase === 'waiting' && s.retry_in_s !== null)
const openServicesOnce = () => Promise.race([openServices(), new Promise((done) => setTimeout(done, 900))])

function Setup({ stopped, busy, problem }: { stopped: boolean; busy: boolean; problem: string | null }) {
  const host = useApp((s) => s.info!.host)
  return (
    <Empty icon="heart" title={stopped ? 'Stoker is not running' : `Keep your apps running on ${host}`} text={stopped ? 'It is on the device, but somebody stopped it. None of its services run.' : 'This needs Stoker, a small program on your device. It takes about 1 MB of disk and 1 MB of memory. You can remove it here at any time.'}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button className="strong wide" disabled={busy} onClick={() => (stopped ? void installStoker() : open({ is: 'store-app', id: 'stoker' }, 'store'))}>{busy ? <Spinner text="One moment…" /> : stopped ? 'Start Stoker' : 'Get Stoker from the Store'}</button>
    </Empty>
  )
}

function List() {
  const { list, history } = useServices()
  const { broken } = list!
  // Flue is no app of yours, but works behind them.
  const services = list!.services.filter((s) => s.name !== FLUE)
  const flue = list!.services.find((s) => s.name === FLUE)
  const f = useFlue((s) => s.settings)
  const { order } = useSide()
  const doing = useServices((s) => s.doing)
  const newer = useUpdateOf('stoker')
  const last = (s: Service) => history[s.name]?.at(-1)
  /** What all of them use together, once the first numbers are in. */
  const all = (of: (s: Sample) => number, show: (n: number) => string) => (services.some(last) ? show(services.reduce((n, s) => n + (last(s) ? of(last(s)!) : 0), 0)) : '…')
  const use = USES.find((u) => u.name === order)
  const byName = (a: Service, b: Service) => titleOf(a).localeCompare(titleOf(b))
  const uses = (s: Service) => (last(s) ? (use!.of(last(s)!) ?? 0) : -1)
  const shown = services.toSorted((a, b) => (use ? uses(b) - uses(a) : order === 'Name' ? 0 : Number(needsLook(b)) - Number(needsLook(a))) || byName(a, b))
  const behind = flue && (
    <Group title="Behind your apps"><div className="card list"><Row lead={<FlueBadge />} title="Web addresses" note={flue.phase !== 'running' ? <><i className={`dot is-${flue.phase}`} /> Flue: {phaseText(flue)}</> : `${f ? `${(f.site?.length ?? 0) + (f.forward?.length ?? 0)} addresses, ` : ''}Flue uses ${bytes(flue.memory, 1024)}`} end={<Next />} onClick={() => open({ is: 'web' })} /></div></Group>
  )
  if (!services.length) return <><Empty icon="program" title="Ready for your first app" text="Tap New to send an app from your phone. A larger one is easier to send from the desktop app." />{behind}</>
  return (
    <>
      <dl className="card totals">
        <div><dt>CPU</dt><dd>{all((s) => s.cpu, percent)}</dd></div><div><dt>Memory</dt><dd>{all((s) => s.memory, (n) => bytes(n, 1024))}</dd></div>
        <div><dt>Network</dt><dd>{all((s) => (s.down ?? 0) + (s.up ?? 0), rate)}</dd></div><div><dt>Disk</dt><dd>{all((s) => s.read + s.write, rate)}</dd></div>
      </dl>
      <RefreshBar />
      {services.length > 1 && <Chips label="Sort by" value={order} options={ORDERS.map((o) => ({ value: o, name: o }))} onChange={(to) => useSide.setState({ order: to })} />}
      <ul className="services">{shown.map((s) => <Card key={s.name} service={s} samples={history[s.name] ?? NONE} />)}</ul>
      {behind}
      {broken.map(([file, why]) => <p key={file} className="problem">{file} can't be used: {why}</p>)}
      <Group title="Stoker" note="Keeps your apps running">
        <div className="card list">
          {newer && <div className="row"><Badge icon="download" tint="teal" /><span className="row-text"><b>Version {newer.version} is out</b><small>Apps that run start again, one after the other</small></span><button className="soft" disabled={!!doing} onClick={() => void installStoker()}>{doing && <i className="spinner" />}Update</button></div>}
          <Row lead={<Badge icon="gear" tint="slate" />} title="Its settings files" note={STOKER} end={<Next />} onClick={() => open({ is: 'folder', path: STOKER, as: 'root' }, 'files')} />
        </div>
      </Group>
    </>
  )
}

function Card({ service: s, samples }: { service: Service; samples: Sample[] }) {
  const last = samples.at(-1)
  const busy = useServices((x) => x.busy.has(s.name))
  const f = useKnown()
  const ways = addressesOf(s, f, webAddress)
  const named = ways.find((a) => a.way?.at === 'site' && a.way.site.host !== '*')
  const copies = s.copies?.length ?? 0
  return (
    <li className={`service is-${s.phase}`}>
      <button className="service-open" onClick={() => open({ is: 'service', name: s.name })}>
        <Badge icon={s.runner === 'node' ? 'node' : 'program'} tint={s.runner === 'node' ? 'green' : 'amber'} />
        <span className="row-text"><b>{titleOf(s)}</b><small><i className={`dot is-${s.phase}`} />{phaseText(s)}{s.uptime_s !== null && ` for ${shortSpan(s.uptime_s)}`}{copies > 1 && `, ${copies} copies`}</small></span>
      </button>
      <button className="service-power" disabled={busy} aria-label={`${isOn(s) ? 'Stop' : 'Start'} ${titleOf(s)}`} onClick={() => { buzz(); isOn(s) ? void askToStopService(s) : void change(s, 'start') }}>{busy ? <i className="spinner" /> : <Icon name={isOn(s) ? 'stop' : 'play'} size={28} />}</button>
      {isOn(s) && s.pid !== null ? (
        <div className="service-use">
          <span><small>CPU</small><b>{last ? percent(last.cpu) : '…'}</b><Spark values={samples.slice(-40).map((x) => x.cpu)} max={Math.max(5, ...samples.slice(-40).map((x) => x.cpu)) * 1.15} width={64} height={22} /></span>
          <span><small>Memory</small><b>{last ? bytes(last.memory, 1024) : '…'}</b></span>
          {last && last.down !== null && last.up !== null && <span><small>Network</small><b>{rate(last.down + last.up)}</b></span>}
          {named ? <span className="service-at"><Icon name={named.url.startsWith('https') ? 'lock' : 'network'} size={17} /><b>{named.url.replace(/^https?:\/\//, '')}</b></span> : ways[0] && <span><small>Port</small><b>{[...new Set(ways.map((d) => d.port))].join(', ')}</b></span>}
        </div>
      ) : s.message && <p className="service-why">{s.message}</p>}
      <OldSettings service={s} />
    </li>
  )
}

/** After a change that only counts from the next start. */
function OldSettings({ service: s }: { service: Service }) {
  const busy = useServices((x) => x.busy.has(s.name))
  return s.changed && s.pid !== null ? <div className="old-settings"><Icon name="refresh" size={20} /><span>It still runs with the old settings</span><button className="text-button" disabled={busy} onClick={() => { buzz(); void change(s, 'restart') }}>{busy ? <i className="spinner small" /> : 'Restart'}</button></div> : null
}

type Look = 'log' | 'use' | 'access' | 'facts'
export function ServicePage({ name }: { name: string }) {
  const [look, setLook] = useState<Look>('log')
  useList(look === 'use')
  useAddresses()
  const flue = useFlue((x) => x.flue)
  const settings = useKnown()
  const [picked, setPicked] = useState<number[]>([])
  const [logged, setLogged] = useState(0)
  const { list, history, busy, problem } = useServices()
  const s = list?.services.find((x) => x.name === name)
  // Deleted, here or elsewhere: there is nothing to show any more.
  useEffect(() => { if (list && !s) back() }, [list, s])
  if (!s) return <><Bar title={name} />{problem ? <p className="problem">{problem}</p> : <Spinner text="Reading the service…" />}</>
  const waits = busy.has(s.name)
  const on = isOn(s)
  // The app looks after Flue itself: its files, its updates and its settings.
  const own = s.name === FLUE
  const copies = (s.copies?.length ?? 0) > 1 ? s.copies! : []
  const at = Math.max(0, copies.findIndex((c) => c.port === logged))
  // Stoker calls the first copy by the name of the service alone.
  const log = at === 0 ? s.name : copyKey(s.name, copies[at]!.port)
  const ways = addressesOf(s, settings, webAddress)
  const named = settings ? waysTo(settings, copyPorts(s)).some((w) => w.at === 'site' && w.site.host !== '*') : false
  const give = () => void openSite({ host: null, app: s.name })
  const act = (what: 'start' | 'stop' | 'restart', icon: IconName, word: string, strong = false) => (
    <button className={strong ? 'strong' : 'soft'} disabled={waits} onClick={() => { buzz(); void (what === 'stop' ? askToStopService(s) : change(s, what)) }}>{waits && strong ? <i className="spinner" /> : <Icon name={icon} size={22} />}{word}</button>
  )
  return (
    <>
      <Bar title={titleOf(s)} note={<><i className={`dot is-${s.phase}`} />{phaseText(s)}{s.uptime_s !== null && ` for ${shortSpan(s.uptime_s)}`}</>}>
        <IconButton icon="dots" label="More" onClick={() => showActions({ title: titleOf(s), note: s.dir, items: own ? [
          { label: 'Show the addresses', icon: 'network', run: () => open({ is: 'web' }) }, null, { label: 'Show in the Store', icon: 'store', run: () => open({ is: 'store-app', id: 'flue' }, 'store') },
        ] : [
          { label: 'Settings', icon: 'gear', note: 'Name, ports, variables', run: () => open({ is: 'service-settings', name: s.name }) },
          ...(knowsFlue() && flue && s.ports.length ? [{ label: named ? 'Add another web address' : 'Give it a web address', icon: 'network' as const, note: 'A name such as weather.local', run: give }] : []),
          { label: 'New version', icon: 'upload', note: 'Send new files from this phone', run: () => open({ is: 'new-version', name: s.name }) },
          { label: 'Open its folder', icon: 'folder', run: () => open({ is: 'folder', path: s.dir, as: s.user === useApp.getState().info!.user ? null : s.user }, 'files') },
          null,
          { label: 'Delete the service', icon: 'trash', bad: true, run: () => askToDeleteService(s) },
        ] })} />
      </Bar>
      <div className="service-head">
        {s.message && s.phase !== 'running' && <p className="problem">{s.message}</p>}
        <OldSettings service={s} />
        {own && <UpdateStrip />}
        {own ? <div className="card list flue-to"><Row lead={<FlueBadge />} title="Show its addresses" note="And what each of them opens" end={<Next />} onClick={() => open({ is: 'web' })} /></div> : ways[0] && <Address address={named ? ways.find((w) => w.way?.at === 'site' && w.way.site.host !== '*') ?? ways[0] : ways[0]} on={on} copies={copies.length} more={ways.length - 1} show={() => setLook('access')} />}
        <Chips turns label="Show" value={look} onChange={setLook} options={[{ value: 'log', name: 'Log', icon: 'log' }, { value: 'use', name: 'Usage', icon: 'gauge' }, ...(own ? [] : [{ value: 'access' as const, name: 'Access', icon: 'shield' as const }]), { value: 'facts', name: 'Details', icon: 'list' }]} />
      </div>
      {look === 'log' ? <>{copies.length > 0 && <Chips label="Whose log" value={String(copies[at]!.port)} options={copies.map((c) => ({ value: String(c.port), name: `Port ${c.port}` }))} onChange={(p) => setLogged(Number(p))} />}<Log key={log} service={{ name: log, mine: s.mine }} /></>
        : <Scroll>{look === 'use' ? <><RefreshBar />{copies.length > 0 && <CopiesNow service={s} chosen={picked} choose={setPicked} />}{copies.some((c) => picked.includes(c.port)) ? <CopyUsage lines={copies.flatMap((c, i) => (picked.includes(c.port) ? [{ name: `Port ${c.port}`, tone: toneOf(i), samples: history[copyKey(s.name, c.port)] ?? NONE, on: c.pid !== null }] : []))} /> : <Usage samples={history[s.name] ?? NONE} on={on} />}</> : look === 'access' ? <Access service={s} on={on} give={give} /> : <Facts service={s} />}</Scroll>}
      <footer className="thumb two">{on ? <>{act('stop', 'stop', 'Stop')}{act('restart', 'refresh', 'Restart', true)}</> : act('start', 'play', 'Start', true)}</footer>
    </>
  )
}

/** The device has to look at every file for it, so it is asked for once. It is never worth a password. */
function useSize(s: Service) {
  const [size, setSize] = useState<number | null>(null)
  useEffect(() => {
    let current = true
    if (s.mine) sizeOf(s).then((n) => current && setSize(n), () => {})
    return () => void (current = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- each reading brings a new object of the same service
  }, [s.name, s.mine])
  return size
}

function Facts({ service: s }: { service: Service }) {
  const size = useSize(s)
  const facts: [string, string][] = [
    ['Runs as', s.user], ['Kind', s.runner === 'node' ? 'Node app' : 'Program'], ['Starts with the device', s.autostart ? 'Yes' : 'No'], ['Restarts since', String(s.restarts)],
    ...(s.copies && s.copies.length > 1 ? [['Copies on', listed(s.copies.map((c) => String(c.port)))] as [string, string]] : []), ['Folder', s.dir], ...(size !== null ? [['Size of its files', bytes(size)] as [string, string]] : []), ...(s.pid ? [['Process', String(s.pid)] as [string, string]] : []),
  ]
  return <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
}

function UseCard({ title, value, series, times, format, atLeast }: { title: string; value: string; series: Series[]; times: number[]; format: (n: number) => string; atLeast: number }) {
  const known = (times.at(-1) ?? 0) - (times[0] ?? 0)
  return (
    <section className="card chart-card"><div className="card-head"><h2>{title}</h2><b>{value}</b></div>
      {series.length > 1 && <Legend items={series.map((x) => ({ name: x.name, tone: x.tone, value: format(x.values.at(-1) ?? 0) }))} />}
      <Chart label={title} series={series} times={times} range={known <= 30 ? 30 : known <= 60 ? 60 : 120} height={120} format={format} atLeast={atLeast} />
    </section>
  )
}

/** The copies of an app. Those that are chosen get a line of their own in the charts. */
function CopiesNow({ service: s, chosen, choose }: { service: Service; chosen: number[]; choose: (ports: number[]) => void }) {
  const f = useFlue((x) => x.settings)
  const copies = s.copies!
  const up = copies.filter((c) => c.phase === 'running').length
  const balance = f && waysTo(f, copyPorts(s)).length ? balanceOf(f, copyPorts(s)) : null
  const some = copies.some((c) => chosen.includes(c.port))
  return (
    <Group title={up === copies.length ? `${up} copies run` : `${up} of ${copies.length} copies run`} note={balance ? `Visitors: ${BALANCES[balance].name.toLowerCase()}` : 'No address shares visitors between them yet'}>
      <Fan copies={copies.map((c) => ({ port: c.port, up: c.phase === 'running' }))} balance={balance} />
      <div className="clones inset" role="group" aria-label="What the charts show">
        <button aria-pressed={!some} onClick={() => { buzz(6); choose([]) }}><i>{!some && <Icon name="check" size={14} />}</i><b>All together</b><small>{bytes(s.memory, 1024)}</small></button>
        {copies.map((c, i) => {
          const on = chosen.includes(c.port)
          return <button key={c.port} className={`tone${toneOf(i)}`} aria-pressed={on} onClick={() => { buzz(6); choose(on ? chosen.filter((p) => p !== c.port) : [...chosen, c.port]) }}><i>{on && <Icon name="check" size={14} />}</i><b>Port {c.port}<span className={`dot is-${c.phase}`} /></b><small>{c.pid === null ? phaseText(c) : bytes(c.memory, 1024)}{c.restarts > 0 && `, ${c.restarts} ${c.restarts === 1 ? 'restart' : 'restarts'}`}</small></button>
        })}
      </div>
    </Group>
  )
}

function CopyUsage({ lines }: { lines: { name: string; tone: Tone; samples: Sample[]; on: boolean }[] }) {
  // All were read at the same moments, but one that started again misses some of them.
  const times = [...new Set(lines.flatMap((l) => l.samples.map((x) => x.at)))].sort((a, b) => a - b)
  const known = lines.map((l) => new Map(l.samples.map((x) => [x.at, x])))
  const newest = known.map((m, i) => (lines[i]!.on ? m.get(times.at(-1)!) : undefined))
  if (!lines.some((l) => l.on)) return <Empty icon="gauge" title={lines.length > 1 ? 'They do not run' : 'It does not run'} />
  const card = (title: string, of: (s: Sample) => number, format: (n: number) => string, atLeast: number) => (
    <UseCard title={title} value={newest.some(Boolean) ? format(newest.reduce((n, x) => n + (x ? of(x) : 0), 0)) : '…'} times={times} format={format} atLeast={atLeast}
      series={lines.map((l, i) => ({ name: l.name, tone: l.tone, values: times.map((t) => { const x = known[i]!.get(t); return x ? of(x) : null }) }))} />
  )
  return (
    <div className="stack inset">
      {card('CPU', (x) => x.cpu, percent, 5)}
      {card('Memory', (x) => x.memory, (n) => bytes(n, 1024), 1024 * 1024)}
      {lines.every((l) => l.samples.every((x) => x.down !== null)) && card('Network, both ways', (x) => x.down! + x.up!, rate, 1000)}
      {card('Disk, both ways', (x) => x.read + x.write, rate, 1000)}
    </div>
  )
}

function Usage({ samples, on }: { samples: Sample[]; on: boolean }) {
  const last = samples.at(-1)
  const times = samples.map((x) => x.at)
  if (!on) return <Empty icon="gauge" title="It does not run" text="Start it to see what it uses." />
  const card = (title: string, value: string, series: Series[], format: (n: number) => string, atLeast: number) => <UseCard {...{ title, value, series, times, format, atLeast }} />
  return (
    <div className="stack">
      {card('CPU', last ? percent(last.cpu) : '…', [{ name: 'CPU', tone: 1, values: samples.map((x) => x.cpu) }], percent, 5)}
      {card('Memory', last ? bytes(last.memory, 1024) : '…', [{ name: 'Memory', tone: 1, values: samples.map((x) => x.memory) }], (n) => bytes(n, 1024), 1024 * 1024)}
      {last?.down !== null && card('Network', '', [{ name: 'In', tone: 1, values: samples.map((x) => x.down ?? 0) }, { name: 'Out', tone: 2, values: samples.map((x) => x.up ?? 0) }], rate, 1000)}
      {card('Disk', '', [{ name: 'Read', tone: 1, values: samples.map((x) => x.read) }, { name: 'Written', tone: 2, values: samples.map((x) => x.write) }], rate, 1000)}
    </div>
  )
}

const MOST = 1500
/** New lines come in at the bottom. Scroll up to read, and it waits for you. */
export function Log({ service: { name, mine } }: { service: Pick<Service, 'name' | 'mine'> }) {
  const [lines, setLines] = useState<string[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [words, setWords] = useState('')
  const [following, setFollowing] = useState(true)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const quiet = setTimeout(() => setLines((old) => old ?? []), 2500)
    const stop = followLog({ name, mine }, (text, fresh) => {
      const more = text.replace(CODES, '').split('\n').slice(0, -1)
      setProblem(null)
      setLines((old) => [...(fresh ? [] : (old ?? [])), ...more].slice(-MOST))
    }, setProblem)
    return () => { clearTimeout(quiet); stop() }
  }, [name, mine])
  const find = words.trim().toLowerCase()
  const shown = useMemo(() => (find ? lines?.filter((l) => l.toLowerCase().includes(find)) : lines) ?? [], [lines, find])
  useEffect(() => { if (following && box.current) box.current.scrollTop = box.current.scrollHeight }, [shown, following])
  return (
    <section className="log" aria-label={`Log of ${name}`}>
      <label className="log-search"><Icon name="search" size={18} /><input type="search" enterKeyHint="search" placeholder="Search the log" value={words} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setWords(e.target.value)} /></label>
      <div className="log-lines" ref={box} onScroll={(e) => { const b = e.currentTarget; setFollowing(b.scrollHeight - b.scrollTop - b.clientHeight < 24) }}>
        {shown.map((l, i) => {
          const own = l.startsWith('[stoker]', 20)
          return <p key={i} className={own ? 'own' : kindOf(l)}><time>{l.slice(11, 19)}</time>{own ? l.slice(29) : l.slice(20)}</p>
        })}
        {problem ? <p className="bad">{problem}</p> : lines === null ? <p className="own">Reading the log…</p> : !shown.length && <p className="own">{find ? 'No line matches.' : 'Nothing here yet. What the service prints shows up here.'}</p>}
      </div>
      {!following && <button className="newest" onClick={() => setFollowing(true)}><span><Icon name="up" size={18} /></span>Newest</button>}
    </section>
  )
}
