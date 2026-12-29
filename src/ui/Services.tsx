import { useEffect, useState, type ReactNode } from 'react'
import { takers } from '../drag'
import { bytes, percent, rate } from '../format'
import { addressesOf, askToRemoveFlue, hasFlue, knowsFlue, loadFlue, useFlue, useKnown } from '../flue'
import { FLUE } from '../probe/flue'
import { copyPorts, shortSpan, titleOf, type Sample, type Service } from '../probe/services'
import { askToRemoveStoker, chooseFiles, goTo, installStoker, leaveServices, openServices, openUrl, takeFiles, useServices, webAddress } from '../services'
import { goToPage, useManager, type ManagerPage } from '../manager'
import { useMonitor } from '../monitor'
import { openApp, showMenu, useApp, type Win } from '../store'
import { Past, Spark } from './Chart'
import { FlueSign, FlueUpdate } from './FlueSign'
import { AppIcon, Icon, type IconName } from './icons'
import { Choice, PaceBar, usePageVisible } from './Monitor'
import { NewService } from './ServiceForm'
import { ServicePage } from './ServicePage'
import { Controls, isOn, menuFor, Phase, RUNNERS, RunnerTile, USES, type Use } from './ServiceParts'
import { Certificates } from './manager/Certificates'
import { LocalNames } from './manager/LocalNames'
import { Logs } from './manager/Logs'
import { Scheduled } from './manager/Scheduled'
import { Startup } from './manager/Startup'
import { Web } from './manager/Web'
import { SiteSheet } from './manager/SiteSheet'
import { SystemServices } from './manager/SystemServices'
import { Copy, Meter, Tile, type Tint } from './settings/parts'

takers.set('service', (paths) => void takeFiles(paths))

const PAGES: { id: ManagerPage; name: string; icon: IconName; tint: Tint }[] = [
  { id: 'apps', name: 'My apps', icon: 'program', tint: 'orange' },
  { id: 'web', name: 'Web', icon: 'network', tint: 'mint' },
  { id: 'names', name: 'Local names', icon: 'tag', tint: 'berry' },
  { id: 'units', name: 'System services', icon: 'gear', tint: 'slate' },
  { id: 'jobs', name: 'Scheduled', icon: 'clock', tint: 'indigo' },
  { id: 'startup', name: 'At startup', icon: 'power', tint: 'green' },
  { id: 'certs', name: 'Certificates', icon: 'lock', tint: 'blue' },
  { id: 'logs', name: 'Logs', icon: 'log', tint: 'teal' },
]

export function Services({ win }: { win: Win }) {
  const page = useManager((s) => s.page)
  const { sheet, settings } = useFlue()
  const ready = !!settings
  const apps = useServices((s) => s.list)?.services.filter((s) => s.name !== FLUE) ?? []
  const failed = useManager((s) => s.units?.filter((u) => u.state === 'failed').length ?? 0)
  const tasks = useManager((s) => s.tasks)
  const lost = tasks?.filter((t) => t.last && !t.last.ok) ?? []
  const marks: Partial<Record<ManagerPage, number>> = { units: failed, jobs: lost.filter((t) => t.id.startsWith('job-')).length, startup: lost.filter((t) => t.id.startsWith('startup-')).length }
  return (
    <div className="split mg">
      <nav className="sidebar mg-side" aria-label="Pages">
        {PAGES.map((p) => <button key={p.id} aria-current={p.id === page ? 'page' : undefined} title={p.name} onClick={() => goToPage(p.id)}><Tile icon={p.icon} tint={p.tint} /><span>{p.name}</span>{marks[p.id] ? <em title={`${marks[p.id]} failed`}>{marks[p.id]}</em> : null}</button>)}
      </nav>
      {page === 'apps' ? <Apps win={win} /> : <div className="sm mg-main" key={page} {...(page === 'web' && ready && { 'data-take': 'web', 'data-hint': 'Drop to put a website online' })}>{page === 'web' ? <Web /> : page === 'names' ? <LocalNames /> : page === 'units' ? <SystemServices /> : page === 'jobs' ? <Scheduled /> : page === 'startup' ? <Startup /> : page === 'certs' ? <Certificates /> : <Logs />}</div>}
      {sheet && settings && <SiteSheet key={JSON.stringify(sheet)} f={settings} asked={sheet} apps={apps} />}
    </div>
  )
}

function Apps({ win }: { win: Win }) {
  const { stoker, doing, list, problem, place } = useServices()
  const device = useApp((s) => s.device!.id)
  const watching = usePageVisible() && !win.minimized
  const every = useMonitor((s) => s.every)
  const readAt = useServices((s) => s.readAt)
  useEffect(() => {
    if (!watching) return
    void openServices()
    return leaveServices
  }, [watching, device, every])

  if (doing === 'remove') return <Quiet text="Removing Stoker…" />
  if (!stoker) return problem ? <Stage title="The device gave no answer" text={problem} /> : <Quiet text="Looking for Stoker on the device…" />
  if (stoker.problem) return <Stage title="Not on this device" text={stoker.problem} />
  if (!stoker.version || (doing === 'install' && !stoker.running)) return <Setup problem={problem} busy={doing === 'install'} />
  if (!stoker.running) {
    return (
      <Stage title="Stoker is not running" text={problem ?? 'It is on the device, but somebody stopped it. None of its services run.'}>
        <button className="sm-go" onClick={() => void installStoker()}>Start Stoker</button>
      </Stage>
    )
  }
  const open = place.at === 'service' ? list?.services.find((s) => s.name === place.name) : undefined
  return (
    <div className="sm" data-take="service" data-hint={open ? `Drop new files for ${titleOf(open)}` : 'Drop to make a service of it'}>
      {problem && <p className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>{problem}</span></p>}
      {place.at !== 'new' && list && <PaceBar readAt={readAt} live={!problem} />}
      {place.at === 'new' ? <NewService /> : open ? <ServicePage key={open.name} service={open} /> : <Dashboard />}
    </div>
  )
}

const Quiet = ({ text }: { text: string }) => <div className="empty big"><span className="spinner" /> {text}</div>

/** A page with one thing on it. */
const Stage = ({ title, text, children }: { title: string; text: string; children?: ReactNode }) => (
  <div className="sm-stage"><span className="sm-ember"><AppIcon app="services" /></span><h2>{title}</h2><p>{text}</p>{children}</div>
)

const GOOD_FOR: [IconName, string, string][] = [
  ['heart', 'Keeps apps alive', 'Starts them with the Pi, and again when they fail.'],
  ['gauge', 'Shows what they use', 'CPU, memory, network and disk of each one, live.'],
  ['log', 'Keeps their logs', 'See what an app prints, the moment it does.'],
]

function Setup({ problem, busy }: { problem: string | null; busy: boolean }) {
  const host = useApp((s) => s.info!.host)
  return (
    <div className={busy ? 'sm-stage setup busy' : 'sm-stage setup'}>
      <span className="sm-ember"><AppIcon app="services" /></span>
      <h2>Run your apps on {host}</h2>
      <p>Service Manager needs Stoker, a small program on your Pi. Shall the app install it?</p>
      <ul>{GOOD_FOR.map(([icon, title, text]) => <li key={title}><Icon name={icon} size={20} /><b>{title}</b><small>{text}</small></li>)}</ul>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button className="sm-go" autoFocus disabled={busy} onClick={() => void installStoker()}>{busy ? <><span className="spinner" /> Installing Stoker…</> : 'Install Stoker'}</button>
      <small>About 1 MB of disk and 1 MB of memory. You can remove it here at any time.</small>
    </div>
  )
}

// ---- all services ----

type Order = 'Name' | Use
const ORDERS: Order[] = ['Name', 'CPU', 'Memory', 'Network', 'Disk']

function Dashboard() {
  const { list, history, looking, stoker } = useServices()
  const total = useApp((s) => s.info!.memory?.total)
  const [order, setOrder] = useState<Order>('Name')
  useEffect(() => { if (knowsFlue()) void loadFlue() }, [])
  if (!list) return <Quiet text="Reading the services…" />
  const { broken } = list
  const services = list.services.filter((s) => s.name !== FLUE)
  const helper = list.services.find((s) => s.name === FLUE)
  const now = (s: Service): Sample | undefined => history[s.name]?.at(-1)
  const samples = services.map(now).filter((s) => s !== undefined)
  const sum = (of: (s: Sample) => number | null) => samples.reduce((all, s) => all + (of(s) ?? 0), 0)
  // One that is new has fewer readings. The newest of all belong together.
  const lists = services.map((s) => (history[s.name] ?? []).slice(-40))
  const long = Math.max(0, ...lists.map((l) => l.length))
  const past = (of: (s: Sample) => number | null) => Array.from({ length: long }, (_, i) => lists.reduce((n, l) => { const s = l[i - long + l.length]; return n + (s ? (of(s) ?? 0) : 0) }, 0))
  const running = services.filter((s) => s.phase === 'running').length
  const trouble = services.filter((s) => s.phase === 'failed' || (s.phase === 'waiting' && s.retry_in_s !== null)).length
  const use = USES.find((u) => u.name === order)
  const shown = use ? services.toSorted((a, b) => (now(b) ? (use.of(now(b)!) ?? 0) : -1) - (now(a) ? (use.of(now(a)!) ?? 0) : -1)) : services.toSorted((a, b) => titleOf(a).localeCompare(titleOf(b)))
  const more = [{ label: 'Show the settings files of Stoker', run: () => openApp('files', true, '/etc/stoker/services', 'root') }, null, ...(hasFlue() ? [{ label: 'Remove Flue from the device…', run: () => void askToRemoveFlue() }] : []), { label: 'Remove Stoker from the device…', run: askToRemoveStoker }]
  const memory = sum((s) => s.memory)

  return (
    <div className="sm-page">
      <header className="sm-hero">
        <div className="sm-hero-top">
          <div>
            <h2>{services.length === 0 ? 'Ready for your first app' : trouble ? `${trouble} ${trouble === 1 ? 'service needs' : 'services need'} a look` : running === services.length ? 'All services run' : `${running} of ${services.length} run`}</h2>
            <p>{services.length > 0 && `${services.length} ${services.length === 1 ? 'service' : 'services'}, kept running by `}Stoker {stoker?.version}{services.length === 0 && ' is running'}</p>
            {stoker?.old && <Update to={stoker.newest} />}
          </div>
          <button className="sm-go" onClick={() => goTo({ at: 'new' })}><Icon name="plus" size={15} /> New service</button>
          <button className="sm-dots" title="More" aria-label="More" onClick={(e) => showMenu(e, more)}><Icon name="dots" size={17} /></button>
        </div>
        {services.length > 0 && (
          <dl className="sm-totals">
            <div><Past values={past((s) => s.cpu)} atLeast={5} /><dt>CPU</dt><dd>{percent(sum((s) => s.cpu))}</dd><small>of one core</small></div>
            <div><Past values={past((s) => s.memory)} atLeast={total ?? 1} /><dt>Memory</dt><dd>{bytes(memory, 1024)}</dd>{total ? <><Meter part={memory / total} label="Memory of all services" /><small>of {bytes(total, 1024)}</small></> : null}</div>
            <div><Past values={past((s) => s.down)} other={past((s) => s.up)} atLeast={2000} /><dt>Network</dt><dd>{rate(sum((s) => s.down) + sum((s) => s.up))}</dd><small className="sm-both"><span>in {rate(sum((s) => s.down))}</span><span>out {rate(sum((s) => s.up))}</span></small></div>
            <div><Past values={past((s) => s.read)} other={past((s) => s.write)} atLeast={2000} /><dt>Disk</dt><dd>{rate(sum((s) => s.read) + sum((s) => s.write))}</dd><small className="sm-both"><span>read {rate(sum((s) => s.read))}</span><span>write {rate(sum((s) => s.write))}</span></small></div>
          </dl>
        )}
      </header>
      {services.length === 0 ? (
        <button className="sm-drop" disabled={looking} onClick={chooseFiles}>
          <span className="sm-stack" aria-hidden="true"><i><Icon name="node" size={26} /></i><i><Icon name="folder" size={26} /></i><i><Icon name="program" size={26} /></i></span>
          <b>{looking ? 'Looking through the files…' : 'Drop an app here'}</b>
          <span>A Node project or a finished program. Or <u>choose files</u>.</span>
          <small>Only services of Stoker show here. The System Monitor shows everything else.</small>
        </button>
      ) : (
        <>
          <div className="sm-bar">
            <h3>Services</h3>
            {services.length > 1 && <><small>Sort by</small><Choice label="Sort by" value={order} options={ORDERS.map((o) => ({ value: o, name: o }))} onChange={setOrder} /></>}
          </div>
          <ul className="sm-units">{shown.map((s) => <Unit key={s.name} service={s} samples={history[s.name] ?? []} />)}</ul>
        </>
      )}
      {helper && <OwnUse service={helper} samples={history[FLUE] ?? []} />}
      {broken.map(([file, why]) => <p key={file} className="problem">{file} can't be used: {why}</p>)}
    </div>
  )
}

function Update({ to }: { to: string }) {
  const doing = useServices((s) => s.doing)
  if (doing) return <p className="sm-update"><span className="spinner" /> Updating to {to}…</p>
  return (
    <p className="sm-update">
      <span>Version {to} is available</span>
      <button title="Sends it to the device and starts it. Services that run start again, one after the other." onClick={() => void installStoker()}>Update now</button>
    </p>
  )
}

const UsesNow = ({ samples }: { samples: Sample[] }) => USES.map((u) => (
  <div key={u.name} className="sm-use">
    <small>{u.name}</small><b>{samples.length ? u.show(samples.at(-1)!) : '…'}</b>
    <Spark values={samples.map((x) => u.of(x) ?? 0).slice(-40)} max={Math.max(u.atLeast, ...samples.slice(-40).map((x) => u.of(x) ?? 0)) * 1.15} width={96} height={24} />
  </div>
))

/** Flue is no app of yours, but what it uses should not stay hidden. */
function OwnUse({ service: s, samples }: { service: Service; samples: Sample[] }) {
  const open = () => goTo({ at: 'service', name: s.name })
  return (
    <>
      <div className="sm-bar"><h3>Behind your apps</h3><small>Not in the totals above</small></div>
      <ul className="sm-units"><li className={`sm-unit is-${s.phase}`} onClick={open}>
        <span className="sm-tile fl-tile"><FlueSign size={26} /></span>
        <div className="sm-who">
          <button onClick={(e) => { e.stopPropagation(); open() }}><span>Flue</span></button>
          <span><Phase service={s} />{s.uptime_s !== null && <small>for {shortSpan(s.uptime_s)}</small>}</span>
          <small>Leads visitors to your apps</small>
        </div>
        {isOn(s) && s.pid !== null ? <UsesNow samples={samples} /> : <p className="sm-why">{s.message}</p>}
      </li></ul>
      <FlueUpdate />
    </>
  )
}

/** One service with all it uses right now, as a card as wide as the window. */
function Unit({ service: s, samples }: { service: Service; samples: Sample[] }) {
  const addresses = addressesOf(s, useKnown(), webAddress)
  // A name is easier to remember than a number.
  const url = (addresses.find((a) => a.way?.at === 'site' && a.way.site.host !== '*') ?? addresses[0])?.url
  const times = copyPorts(s).length
  const open = () => goTo({ at: 'service', name: s.name })
  return (
    <li className={`sm-unit is-${s.phase}`} onClick={open} onContextMenu={(e) => showMenu(e, menuFor(s))}>
      <RunnerTile runner={s.runner} size={42} />
      <div className="sm-who">
        <button onClick={(e) => { e.stopPropagation(); open() }}><span>{titleOf(s)}</span>{(s.copies?.length ?? 0) > 1 && <em className="fl-times" title={`${times} copies share the visitors`}>×{times}</em>}</button>
        <span><Phase service={s} />{s.uptime_s !== null && <small>for {shortSpan(s.uptime_s)}</small>}</span>
        <small>{RUNNERS[s.runner].name} as {s.user}{s.restarts > 0 && `, ${s.restarts} ${s.restarts === 1 ? 'restart' : 'restarts'}`}</small>
        {url && <div className="sm-url" onClick={(e) => e.stopPropagation()}><small title={url}>{url}</small><Copy text={url} /></div>}
      </div>
      {isOn(s) && s.pid !== null ? <UsesNow samples={samples} /> : <p className="sm-why">{s.message ?? (s.phase === 'stopped' ? 'Start it when you need it.' : '')}</p>}
      <div className="sm-ports">{addresses.filter((a) => a.way?.at !== 'site' || a.way.site.host === '*').slice(0, 4).map((a) => <button key={a.key} title={`Open port ${a.port} in the browser`} disabled={s.pid === null} onClick={(e) => { e.stopPropagation(); openUrl(a.url) }}>{a.inside === null ? a.port : `${a.port} → ${a.inside}`}</button>)}</div>
      <Controls service={s} />
    </li>
  )
}
