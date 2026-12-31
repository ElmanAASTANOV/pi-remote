import { useEffect, useState, type ReactNode } from 'react'
import { rich, say } from '../language'
import { takers } from '../drag'
import { bytes, percent, rate } from '../format'
import { addressesOf, knowsFlue, loadFlue, useFlue, useKnown } from '../flue'
import { FLUE } from '../probe/flue'
import { copyPorts, shortSpan, titleOf, USES, type Sample, type Service, type Use } from '../probe/services'
import { chooseFiles, goTo, installStoker, leaveServices, openServices, openUrl, takeFiles, useServices, webAddress } from '../services'
import { goToPage, useManager, type ManagerPage } from '../manager'
import { useMonitor } from '../monitor'
import { openApp, showMenu, useApp } from '../store'
import { Past, Spark } from './Chart'
import { FlueSign, FlueUpdate } from './FlueSign'
import { showInStore, useUpdateOf } from '../shop'
import { AppIcon, Icon, type IconName } from './icons'
import { Choice, PaceBar, useSeen } from './Monitor'
import { NewService } from './ServiceForm'
import { ServicePage } from './ServicePage'
import { Controls, isOn, menuFor, Phase, RUNNERS, RunnerTile } from './ServiceParts'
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
  { id: 'apps', name: say('services.myApps'), icon: 'program', tint: 'orange' },
  { id: 'web', name: say('services.web'), icon: 'network', tint: 'mint' },
  { id: 'names', name: say('services.localNames'), icon: 'tag', tint: 'berry' },
  { id: 'units', name: say('services.systemServices'), icon: 'gear', tint: 'slate' },
  { id: 'jobs', name: say('services.scheduled'), icon: 'clock', tint: 'indigo' },
  { id: 'startup', name: say('services.atStartup'), icon: 'power', tint: 'green' },
  { id: 'certs', name: say('services.certificates'), icon: 'lock', tint: 'blue' },
  { id: 'logs', name: say('services.logs'), icon: 'log', tint: 'teal' },
]

export function Services() {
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
      <nav className="sidebar mg-side" aria-label={say('services.pages')}>
        {PAGES.map((p) => <button key={p.id} aria-current={p.id === page ? 'page' : undefined} title={p.name} onClick={() => goToPage(p.id)}><Tile icon={p.icon} tint={p.tint} /><span>{p.name}</span>{marks[p.id] ? <em title={say('services.failed2', { marks: marks[p.id] })}>{marks[p.id]}</em> : null}</button>)}
      </nav>
      {page === 'apps' ? <Apps /> : <div className="sm mg-main" key={page} {...(page === 'web' && ready && { 'data-take': 'web', 'data-hint': say('services.dropPutWebsiteOnline') })}>{page === 'web' ? <Web /> : page === 'names' ? <LocalNames /> : page === 'units' ? <SystemServices /> : page === 'jobs' ? <Scheduled /> : page === 'startup' ? <Startup /> : page === 'certs' ? <Certificates /> : <Logs />}</div>}
      {sheet && settings && <SiteSheet key={JSON.stringify(sheet)} f={settings} asked={sheet} apps={apps} />}
    </div>
  )
}

function Apps() {
  const { stoker, doing, list, problem, place } = useServices()
  const device = useApp((s) => s.device!.id)
  const watching = useSeen('services')
  const every = useMonitor((s) => s.every)
  const readAt = useServices((s) => s.readAt)
  useEffect(() => {
    if (!watching) return
    void openServices()
    return leaveServices
  }, [watching, device, every])

  if (doing === 'remove') return <Quiet text={say('services.removingStoker')} />
  if (!stoker) return problem ? <Stage title={say('services.deviceGaveNoAnswer')} text={problem} /> : <Quiet text={say('services.lookingStokerDevice')} />
  if (stoker.problem) return <Stage title={say('services.notDevice')} text={stoker.problem} />
  if (!stoker.version || (doing === 'install' && !stoker.running)) return <Setup problem={problem} busy={doing === 'install'} />
  if (!stoker.running) {
    return (
      <Stage title={say('services.stokerNotRunning')} text={problem ?? say('services.deviceButSomebodyStopped')}>
        <button className="sm-go" onClick={() => void installStoker()}>{say('services.startStoker')}</button>
      </Stage>
    )
  }
  const open = place.at === 'service' ? list?.services.find((s) => s.name === place.name) : undefined
  return (
    <div className="sm" data-take="service" data-hint={open ? say('services.dropNewFiles', { open: titleOf(open) }) : say('services.dropMakeService')}>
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
  ['heart', say('services.keepsAppsAlive'), say('services.startsThemWithDevice')],
  ['gauge', say('services.showsWhatTheyUse'), say('services.cpuMemoryNetworkDisk')],
  ['log', say('services.keepsTheirLogs'), say('services.seeWhatAppPrints')],
]

function Setup({ problem, busy }: { problem: string | null; busy: boolean }) {
  const host = useApp((s) => s.info!.host)
  return (
    <div className={busy ? 'sm-stage setup busy' : 'sm-stage setup'}>
      <span className="sm-ember"><AppIcon app="services" /></span>
      <h2>{say('services.runApps', { host })}</h2>
      <p>{say('services.serviceManagerNeedsStoker')}</p>
      <ul>{GOOD_FOR.map(([icon, title, text]) => <li key={title}><Icon name={icon} size={20} /><b>{title}</b><small>{text}</small></li>)}</ul>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button className="sm-go" autoFocus disabled={busy} onClick={() => showInStore('stoker')}>{busy ? <><span className="spinner" /> {say('services.installingStoker')}</> : say('services.getStokerFromStore')}</button>
      <small>{say('services.about1MbDisk')}</small>
    </div>
  )
}

// ---- all services ----

type Order = 'Name' | Use
const ORDERS: Order[] = [say('services.name'), 'CPU', say('services.memory'), say('services.network'), say('services.disk')]

function Dashboard() {
  const { list, history, looking, stoker } = useServices()
  const total = useApp((s) => s.info!.memory?.total)
  const [order, setOrder] = useState<Order>(say('services.name'))
  const newer = useUpdateOf('stoker')
  useEffect(() => { if (knowsFlue()) void loadFlue() }, [])
  if (!list) return <Quiet text={say('services.readingServices')} />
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
  const more = [{ label: say('services.showSettingsFilesStoker'), run: () => openApp('files', true, '/etc/stoker/services', 'root') }, null, { label: say('services.showStokerStore'), run: () => showInStore('stoker') }]
  const memory = sum((s) => s.memory)

  return (
    <div className="sm-page">
      <header className="sm-hero">
        <div className="sm-hero-top">
          <div>
            <h2>{services.length === 0 ? say('services.readyFirstApp') : trouble ? say('services.needLook', { n: trouble }) : running === services.length ? say('services.allServicesRun') : say('services.ofRun', { running, n: services.length })}</h2>
            <p>{services.length > 0 ? say('services.keptBy', { n: services.length, version: stoker?.version }) : say('services.stokerRuns', { version: stoker?.version })}</p>
            {newer && <Update to={newer.version} />}
          </div>
          <button className="sm-go" onClick={() => goTo({ at: 'new' })}><Icon name="plus" size={15} /> {say('services.newService')}</button>
          <button className="sm-dots" title={say('services.more')} aria-label={say('services.more')} onClick={(e) => showMenu(e, more)}><Icon name="dots" size={17} /></button>
        </div>
        {services.length > 0 && (
          <dl className="sm-totals">
            <div><Past values={past((s) => s.cpu)} atLeast={5} /><dt>{say('services.cpu')}</dt><dd>{percent(sum((s) => s.cpu))}</dd><small>{say('services.oneCore')}</small></div>
            <div><Past values={past((s) => s.memory)} atLeast={total ?? 1} /><dt>{say('services.memory')}</dt><dd>{bytes(memory, 1024)}</dd>{total ? <><Meter part={memory / total} label={say('services.memoryAllServices')} /><small>{say('services.of', { total: bytes(total, 1024) })}</small></> : null}</div>
            <div><Past values={past((s) => s.down)} other={past((s) => s.up)} atLeast={2000} /><dt>{say('services.network')}</dt><dd>{rate(sum((s) => s.down) + sum((s) => s.up))}</dd><small className="sm-both"><span>{say('services.in', { rate: rate(sum((s) => s.down)) })}</span><span>{say('services.out', { rate: rate(sum((s) => s.up)) })}</span></small></div>
            <div><Past values={past((s) => s.read)} other={past((s) => s.write)} atLeast={2000} /><dt>{say('services.disk')}</dt><dd>{rate(sum((s) => s.read) + sum((s) => s.write))}</dd><small className="sm-both"><span>{say('services.read', { rate: rate(sum((s) => s.read)) })}</span><span>{say('services.write', { rate: rate(sum((s) => s.write)) })}</span></small></div>
          </dl>
        )}
      </header>
      {services.length === 0 ? (
        <button className="sm-drop" disabled={looking} onClick={chooseFiles}>
          <span className="sm-stack" aria-hidden="true"><i><Icon name="node" size={26} /></i><i><Icon name="folder" size={26} /></i><i><Icon name="program" size={26} /></i></span>
          <b>{looking ? say('services.lookingThroughFiles') : say('services.dropAppHere')}</b>
          <span>{rich('services.nodeProjectOrFinished')}</span>
          <small>{say('services.onlyServicesStokerShow')}</small>
        </button>
      ) : (
        <>
          <div className="sm-bar">
            <h3>{say('services.services')}</h3>
            {services.length > 1 && <><small>{say('services.sortBy')}</small><Choice label={say('services.sortBy')} value={order} options={ORDERS.map((o) => ({ value: o, name: o }))} onChange={setOrder} /></>}
          </div>
          <ul className="sm-units">{shown.map((s) => <Unit key={s.name} service={s} samples={history[s.name] ?? []} />)}</ul>
        </>
      )}
      {helper && <OwnUse service={helper} samples={history[FLUE] ?? []} />}
      {broken.map(([file, why]) => <p key={file} className="problem">{say('services.cantBeUsed', { file, why })}</p>)}
    </div>
  )
}

function Update({ to }: { to: string }) {
  const doing = useServices((s) => s.doing)
  if (doing) return <p className="sm-update"><span className="spinner" /> {say('services.updatingTo', { to })}</p>
  return (
    <p className="sm-update">
      <span>{say('services.versionAvailable', { to })}</span>
      <button onClick={() => showInStore('stoker')}>{say('services.showStore')}</button>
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
      <div className="sm-bar"><h3>{say('services.behindApps')}</h3><small>{say('services.notTotalsAbove')}</small></div>
      <ul className="sm-units"><li className={`sm-unit is-${s.phase}`} onClick={open}>
        <span className="sm-tile fl-tile"><FlueSign size={26} /></span>
        <div className="sm-who">
          <button onClick={(e) => { e.stopPropagation(); open() }}><span>{'Flue'}</span></button>
          <span><Phase service={s} />{s.uptime_s !== null && <small>{say('services.for', { uptime_s: shortSpan(s.uptime_s) })}</small>}</span>
          <small>{say('services.leadsVisitorsApps')}</small>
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
        <button onClick={(e) => { e.stopPropagation(); open() }}><span>{titleOf(s)}</span>{(s.copies?.length ?? 0) > 1 && <em className="fl-times" title={say('services.copiesShareVisitors', { times })}>×{times}</em>}</button>
        <span><Phase service={s} />{s.uptime_s !== null && <small>{say('services.for', { uptime_s: shortSpan(s.uptime_s) })}</small>}</span>
        <small>{say('services.as', { name: RUNNERS[s.runner].name, user: s.user })}{s.restarts > 0 && `, ${say('services.restarts', { n: s.restarts })}`}</small>
        {url && <div className="sm-url" onClick={(e) => e.stopPropagation()}><small title={url}>{url}</small><Copy text={url} /></div>}
      </div>
      {isOn(s) && s.pid !== null ? <UsesNow samples={samples} /> : <p className="sm-why">{s.message ?? (s.phase === 'stopped' ? say('services.startWhenNeed') : '')}</p>}
      <div className="sm-ports">{addresses.filter((a) => a.way?.at !== 'site' || a.way.site.host === '*').slice(0, 4).map((a) => <button key={a.key} title={say('services.openPortBrowser', { port: a.port })} disabled={s.pid === null} onClick={(e) => { e.stopPropagation(); openUrl(a.url) }}>{a.inside === null ? a.port : `${a.port} → ${a.inside}`}</button>)}</div>
      <Controls service={s} />
    </li>
  )
}
