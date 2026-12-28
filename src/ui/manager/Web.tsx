import { useEffect, useState, type PointerEvent, type ReactNode } from 'react'
import { bytes, percent } from '../../format'
import { setPorts } from '../../firewall'
import { newApp, addFlue, addKey, askToDisconnect, askToDropSite, askToRemoveFlue, askToRemoveKey, askToTrashWebsite, changeFlue, chooseWebsite, leaveFlue, openFlue, openSite, unlock, useFlue } from '../../flue'
import { takers } from '../../drag'
import { doorsIn, placesOf } from '../../probe/firewall'
import { opensNothing, addressOf, BALANCES, keyOfPort, listed, paceText, shownBy, urlOf, waysTo, type FlueSettings, type FlueTarget, type Shown } from '../../probe/flue'
import { copyPorts, shortSpan, titleOf, type Service } from '../../probe/services'
import { goTo, leaveServices, openServices, openUrl, useServices, webAddress, webHost } from '../../services'
import { goToPage } from '../../manager'
import { ask, openApp, showMenu, useApp, type MenuItem } from '../../store'
import { Spark } from '../Chart'
import { Icon, type IconName } from '../icons'
import { FlueSign, FlueUpdate } from '../FlueSign'
import { usePageVisible } from '../Monitor'
import { RunnerTile } from '../ServiceParts'
import { useWall } from '../ServiceReach'
import { Copy } from '../settings/parts'
import { Loading } from './shared'
import { mayGive, mayTake, Pulled, startPull, usePull } from './Pull'
import { SiteTile } from './WebParts'

takers.set('web', (paths) => void openSite({ host: null, website: true, paths }))

/** The apps that run on the device, without Flue itself. */
const useApps = () => (useServices((s) => s.list)?.services ?? []).filter((s) => s.name !== 'flue')

export function Web() {
  const { flue, settings, locked, doing, problem } = useFlue()
  const device = useApp((s) => s.device!.id)
  const seen = usePageVisible()
  useEffect(() => {
    if (!seen) return
    void openFlue()
    void openServices()
    return () => {
      leaveFlue()
      leaveServices()
    }
  }, [seen, device])
  if (doing?.what === 'remove') return <div className="sm-page"><Loading text="Removing Flue…" /></div>
  if (!flue) return <div className="sm-page">{problem ? <p className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>{problem}</span></p> : <Loading text="Looking for Flue on the device…" />}</div>
  if (!flue.version) return <Setup kept={flue.kept} busy={doing?.step ?? null} problem={problem} />
  if (!settings) {
    return (
      <div className="fl-stage">
        <Scene lanes={3} />
        <h2>Flue is on this Pi</h2>
        <p>{locked ? 'Its addresses and keys are for administrators. Type your password once to see them.' : (problem ?? 'Reading its settings…')}</p>
        {locked && <button className="sm-go fl-go" onClick={unlock}><Icon name="key" size={15} /> Show them</button>}
      </div>
    )
  }
  return <Open settings={settings} />
}

// ---- before it is there ----

const GOOD_FOR: [IconName, string, string][] = [
  ['network', 'Names, not numbers', 'weather.local works on every phone and computer at home.'],
  ['lock', 'https at home', 'Nobody on the way can read along. No domain needed.'],
  ['picture', 'Websites', 'Drop a folder with pages here, and it is online.'],
  ['group', 'Several copies', 'Visitors are shared, and an app restarts without a gap.'],
]

/** Visitors come in on the left, pass Flue in the middle and leave to the apps on the right. */
const Scene = ({ lanes, busy = false }: { lanes: number; busy?: boolean }) => (
  <div className={busy ? 'fl-scene busy' : 'fl-scene'} aria-hidden="true">
    <span className="fl-end"><Icon name="phone" size={22} /><Icon name="mac" size={22} /><Icon name="tablet" size={20} /></span>
    <svg viewBox="0 0 400 120" preserveAspectRatio="none">
      {[20, 60, 100].map((y, i) => <g key={`in-${y}`}><path d={`M0 ${y} C90 ${y} 100 60 180 60`} /><path className="run" d={`M0 ${y} C90 ${y} 100 60 180 60`} pathLength={100} style={{ animationDelay: `${i * -0.9}s` }} /></g>)}
      {Array.from({ length: lanes }, (_, i) => (lanes === 1 ? 60 : 20 + (80 / (lanes - 1)) * i)).map((y, i) => <g key={`out-${y}`}><path d={`M220 60 C300 60 310 ${y} 400 ${y}`} /><path className="run out" d={`M220 60 C300 60 310 ${y} 400 ${y}`} pathLength={100} style={{ animationDelay: `${i * -0.7 - 0.4}s` }} /></g>)}
    </svg>
    <b><FlueSign size={30} /></b>
    <span className="fl-end"><Icon name="node" size={22} /><Icon name="program" size={22} /><Icon name="picture" size={22} /></span>
  </div>
)

function Setup({ kept, busy, problem }: { kept: boolean; busy: string | null; problem: string | null }) {
  const host = useApp((s) => s.info!.host)
  const stoker = useServices((s) => s.stoker)
  return (
    <div className="fl-stage">
      <Scene lanes={3} busy={!!busy} />
      <h2>Give your apps a web address</h2>
      <p>Flue is a small web server for {host}. It stands in front of your apps and leads each visitor to the right one.</p>
      <ul>{GOOD_FOR.map(([icon, title, text]) => <li key={title}><Icon name={icon} size={20} /><b>{title}</b><small>{text}</small></li>)}</ul>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button className="sm-go fl-go" autoFocus disabled={!!busy} onClick={() => void addFlue()}>{busy ? <><span className="spinner" /> {busy}…</> : 'Add Flue'}</button>
      <small>{kept ? 'Your settings from last time are still there. ' : ''}About 3 MB of disk and 3 MB of memory.{stoker && !stoker.version ? ' It comes with Stoker, which keeps it running.' : ''} You can remove it here at any time.</small>
    </div>
  )
}

// ---- the page itself ----

function Open({ settings: f }: { settings: FlueSettings }) {
  const { flue, status, paces, problem, keys, websites } = useFlue()
  const apps = useApps()
  const all = paces['']?.at(-1)
  const cpu = useServices((s) => s.history.flue?.at(-1)?.cpu) ?? undefined
  const sites = f.site ?? []
  const forwards = f.forward ?? []
  const requests = status?.sites.reduce((n, s) => n + s.count.requests, 0) ?? 0
  const cached = status?.sites.reduce((n, s) => n + s.count.cached, 0) ?? 0
  const errors = status ? [...status.sites, ...status.forwards].reduce((n, s) => n + s.count.errors, 0) : 0
  const down = status?.targets.filter((t) => t.down) ?? []
  const shown = shownBy(f, websites, apps.map(copyPorts))
  const served = apps.map((s, i) => ({ s, i })).filter(({ s }) => s.ports.length > 0)
  const put = () => void openSite({ host: null, website: true })
  const more = [
    { label: 'Show what it uses and its log', run: () => { goToPage('apps'); goTo({ at: 'service', name: 'flue' }) } },
    { label: 'Show its settings file', run: () => openApp('files', true, '/etc/flue', 'root') },
    null,
    { label: 'Remove Flue from the device…', run: () => void askToRemoveFlue() },
  ]
  const count = sites.length - shown.free.length + forwards.length
  return (
    <div className="sm-page">
      <header className="mg-hero fl-hero">
        <span className="mg-glow" aria-hidden="true" />
        <div className="mg-hero-top">
          <span className="mg-sign"><FlueSign size={26} /></span>
          <div>
            <h2>{count === 0 ? 'Ready for the first address' : <><b className="mg-count">{count}</b> {count === 1 ? 'address is' : 'addresses are'} online</>}</h2>
            <p>Flue {status?.version ?? flue?.version}{status && `, up for ${shortSpan(status.uptime_s)}. Uses ${cpu === undefined ? '' : `${percent(cpu)} of the processor and `}${bytes(status.memory, 1024)} of memory`}</p>
          </div>
          <button className="sm-dots" title="More" aria-label="More" onClick={(e) => showMenu(e, more)}><Icon name="dots" size={17} /></button>
        </div>
        <dl className="fl-totals">
          <div><dt>Requests</dt><dd>{all ? paceText(all.requests) : '…'}</dd><small>{requests.toLocaleString()} since it started</small></div>
          <div><dt>Open connections</dt><dd>{status?.connections ?? '…'}</dd><small>{status?.turned_away ? `${status.turned_away} turned away` : `room for ${f.max_connections}`}</small></div>
          <div><dt>From its memory</dt><dd>{requests ? percent((cached / requests) * 100) : '–'}</dd><small>answers the app did not have to make</small></div>
          <div className={errors ? 'bad' : ''}><dt>Errors</dt><dd>{status ? errors.toLocaleString() : '…'}</dd><small>{down.length ? `${down.length} ${down.length === 1 ? 'copy does' : 'copies do'} not answer` : 'all apps answer'}</small></div>
        </dl>
      </header>
      <FlueUpdate />
      {[...(problem ? [problem] : []), ...(status?.problems ?? [])].map((p) => <p key={p} className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>{p}</span></p>)}

      <WallHints f={f} apps={apps} />

      <section className="fl-things">
        <header><h3>Addresses</h3><small>{shown.free.length ? 'Pull the arrow to a website or app below' : 'Pull an arrow to change what an address opens'}</small><button className="pill" onClick={() => void openSite({ host: null })}><Icon name="plus" size={13} /> New address</button></header>
        {shown.free.map((s) => <Thing key={s.host} id="free:" ways={waysIn(f, { sites: [s], forwards: [] })} loose={() => void openSite({ host: s.host })} />)}
      </section>
      <section className="fl-things">
        <header><h3>Websites</h3><small>Flue shows the files itself</small><button className="pill" onClick={put}><Icon name="plus" size={13} /> New website</button></header>
        {shown.websites.map((w) => <Website key={w.folder} f={f} {...w} />)}
        {shown.websites.length === 0 && <button className="fl-drop" onClick={put}><SiteTile size={34} /><span><b>New website</b><small>Drop a folder with an index.html here, or <u>choose it</u>. It needs no app.</small></span></button>}
      </section>
      <section className="fl-things">
        <header><h3>Apps</h3><small>Flue leads visitors to them</small><button className="pill" onClick={() => newApp()}><Icon name="plus" size={13} /> New app</button></header>
        {served.map(({ s, i }) => <AppCard key={s.name} f={f} app={s} {...shown.apps[i]!} />)}
        {served.length === 0 && <button className="fl-drop" onClick={() => newApp()}><Icon name="program" size={26} /><span><b>New app</b><small>A program or a Node app that Stoker keeps running.</small></span></button>}
      </section>
      {shown.others.sites.length + shown.others.forwards.length > 0 && (
        <section className="fl-things">
          <header><h3>Something else</h3><small>None of your apps</small></header>
          {[...shown.others.sites.map((x) => ({ sites: [x], forwards: [] })), ...shown.others.forwards.map((x) => ({ sites: [], forwards: [x] }))].map((by) => {
            const ways = waysIn(f, by)
            return <Thing key={ways[0]!.at} id="other:" ways={ways}><SiteTile size={42} /><div><b>{ways[0]!.to[0] ?? 'Nothing yet'}</b><p>Not one of your apps</p></div></Thing>
          })}
        </section>
      )}
      <Pulled />
      <Keys keys={keys} used={sites.some((s) => s.route?.some((r) => r.api_key))} />
    </div>
  )
}

/** What the firewall should do about Flue: let visitors in at the front, and nobody past it. With `only`, it looks just at those ports. */
export function WallHints({ f, apps, only }: { f: FlueSettings; apps: Service[]; only?: number[] }) {
  const wall = useWall(JSON.stringify([f.site, f.forward]))
  if (!wall?.on) return null
  const sites = f.site ?? []
  const front = [...(sites.length ? [f.http] : []), ...(sites.some((s) => s.certificate) ? [f.https] : []), ...(f.forward ?? []).map((x) => x.port)].filter((p) => p && (!only || only.includes(p)))
  const doors = doorsIn(wall)
  const shut = front.filter((p) => doors.some((d) => d.port === p && d.open.length === 0))
  const past = only ? [] : apps.flatMap(copyPorts).filter((p) => !front.includes(p) && waysTo(f, [p]).length > 0 && doors.some((d) => d.port === p && d.open.length > 0))
  const ports = (list: number[]) => `${list.length === 1 ? 'port' : 'ports'} ${listed(list.map(String))}`
  return (
    <>
      {shut.length > 0 && <p className="sm-strip bad"><Icon name="shield" size={16} /><span>The firewall keeps visitors away from {ports(shut)}.</span><button onClick={() => void setPorts(shut.map((port) => ({ port, open: placesOf(wall).filter((p) => p !== 'internet') })))}>Open for home</button></p>}
      {past.length > 0 && <p className="sm-strip"><Icon name="shield" size={16} /><span>Visitors can still get past Flue at {ports(past)}.</span><button onClick={() => void setPorts(past.map((port) => ({ port, open: [] })))}>{past.length === 1 ? 'Close it' : 'Close them'}</button></p>}
    </>
  )
}

/** A light for each copy: green if it answers. */
const Lights = ({ to, targets, apps }: { to: string[]; targets: FlueTarget[]; apps: Service[] }) => (
  <span className="fl-lights">
    {to.map((address) => {
      const t = targets.find((x) => x.address === address)
      const port = Number(address.slice(address.lastIndexOf(':') + 1))
      const who = apps.find((s) => copyPorts(s).includes(port))
      return <i key={address} className={!t ? '' : t.down ? 'down' : 'up'} title={`${who ? titleOf(who) : address}, port ${port}: ${!t ? 'not known yet' : t.down ? 'does not answer' : `answers, ${t.requests.toLocaleString()} requests`}`} />
    })}
  </span>
)


interface Way { at: string; url: string; icon: IconName; safe: boolean; rules: string[]; to: string[]; change?: () => void; more: MenuItem[] }

function waysIn(f: FlueSettings, { sites, forwards }: Shown): Way[] {
  return [
    ...sites.map((s): Way => {
      const root = s.route?.find((r) => r.path === '/')
      const safe = !!s.certificate && f.https > 0
      const url = urlOf(f, s, webHost())
      const change = () => void openSite({ host: s.host })
      // The sign in front tells already if it is encrypted, so that gives way to what is special.
      const special = [
        ...(s.host === '*' ? ['and all other names'] : []), ...(s.route?.some((r) => r.api_key) ? ['needs a key'] : []), ...(root?.requests_per_minute ? [`up to ${root.requests_per_minute} a minute`] : []),
        ...(s.route ?? []).filter((r) => r.path !== '/').map((r) => `${r.path} goes to ${r.to[0]}`),
      ]
      const rules = special.length ? special : [safe ? 'encrypted' : 'not encrypted']
      return { at: s.host, url, icon: safe ? 'lock' : 'network', safe, rules, to: root?.to ?? [], change, more: [{ label: 'Open in the browser', run: () => openUrl(url) }, { label: 'Change…', run: change }, null, ...(opensNothing(s) ? [] : [{ label: 'Disconnect…', run: () => askToDisconnect(s) }]), { label: 'Take it away…', run: () => askToDropSite(s) }] }
    }),
    ...forwards.map((x): Way => {
      const url = webAddress(x.port)
      const remove = () => ask({
        title: `Take port ${x.port} away?`, text: 'Nobody reaches the app there any more. The app itself keeps running.',
        answers: [{ label: 'Cancel' }, { label: 'Take it away', run: () => void changeFlue((o) => ({ ...o, forward: o.forward?.filter((y) => y.port !== x.port) })) }],
      })
      return { at: keyOfPort(x.port), url, icon: 'cable', safe: false, rules: ['the whole port'], to: x.to, more: [{ label: 'Open in the browser', run: () => openUrl(url) }, null, { label: 'Take it away…', run: remove }] }
    }),
  ]
}

/** The height of a plate with the gap below it, and how far apart the ends of the arrows are. */
const PLATE = 64
const PLATE_GAP = 8
const END_GAP = 25

/** One website or app on the right, and all names that lead there on the left. With `loose`, the names lead nowhere yet. Dots run along the arrows, faster the more goes on. */
function Thing({ id, ways, add, off = false, loose, name = '', children }: { loose?: () => void; name?: string; id: string; ways: Way[]; add?: { text: string; note: string; run: () => void }; off?: boolean; children?: ReactNode }) {
  const { status, paces } = useFlue()
  const [over, setOver] = useState<string | null>(null)
  const pull = usePull((s) => s.pull)
  const hand = pull && mayTake(pull, id) ? (pull.over === id ? ' may aim' : ' may') : ''
  const grab = (w: Way) => (e: PointerEvent<Element>) => startPull(e, w.at, w.url.replace(/^https?:\/\//, ''), id)
  const rows = Math.max(1, ways.length)
  const y = (i: number) => ((i + 0.5) / rows) * 100
  // Each arrow has its own end on the card, close to the others, so you can tell which one you take.
  const end = (i: number) => 50 + ((i - (rows - 1) / 2) * END_GAP * 100) / (rows * PLATE - PLATE_GAP)
  const look = ways.map((w) => {
    const pace = paces[w.at]?.at(-1)?.requests
    const dead = w.to.length > 0 && w.to.every((t) => status?.targets.find((x) => x.address === t)?.down)
    const count = (w.at.startsWith(':') ? status?.forwards.find((x) => keyOfPort(x.port) === w.at) : status?.sites.find((x) => x.host === w.at))?.count
    return { pace, dead, about: count && `${count.requests.toLocaleString()} requests, ${bytes(count.bytes)}, ${count.errors.toLocaleString()} errors` }
  })
  return (
    <article className={`fl-thing${off ? ' off' : ''}${loose ? ' loose' : ''}${hand}`} data-lead={id}>
      <ul>
        {ways.map((w) => {
          const name = w.url.replace(/^https?:\/\//, '')
          const inner = <><span className={w.safe ? 'fl-sign safe' : 'fl-sign'}><Icon name={w.icon} size={16} /></span><span><b>{name}</b><small>{w.rules.join(', ')}</small></span></>
          return (
            <li key={w.at} className={`fl-plate${pull && mayGive(pull, w.at) ? (pull.over === w.at ? ' take aim' : ' take') : ''}`} data-way={w.at} title={w.rules.join(', ')} onPointerEnter={() => setOver(w.at)} onPointerLeave={() => setOver(null)} onContextMenu={(e) => showMenu(e, w.more)}>
              {w.change ? <button title="Change this address" aria-label={`Change ${name}`} onClick={w.change}>{inner}</button> : <div>{inner}</div>}
              <span className="fl-tools"><button title="Open in the browser" aria-label={`Open ${w.url}`} onClick={() => openUrl(w.url)}><Icon name="open" size={15} /></button><Copy text={w.url} /></span>
              <button className="fl-more" title="More" aria-label={`More for ${name}`} onClick={(e) => showMenu(e, w.more)}><Icon name="dots" size={16} /></button>
            </li>
          )
        })}
        {ways.length === 0 && add && <li><button className="fl-plate blank" onClick={add.run}><span className="fl-sign"><Icon name="plus" size={16} /></span><span><b>{add.text}</b><small>{add.note}</small></span></button></li>}
      </ul>
      <div className="fl-arrows">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {ways.length === 0 && <path className="none" d="M0 50H100" />}
          {look.map(({ pace = 0, dead }, i) => {
            const d = `M0 ${y(i)} C62 ${y(i)} 48 ${end(i)} 100 ${end(i)}`
            return <g key={ways[i]!.at} className={`${dead ? 'dead' : ''}${over === ways[i]!.at ? ' lit' : ''}${pull?.at === ways[i]!.at ? ' gone' : ''}`}><path d={d} />{pace > 0 && !dead && <path className="run" d={d} pathLength={100} style={{ animationDuration: `${Math.max(0.9, 3.6 - Math.log2(1 + pace))}s`, animationDelay: `${i * -0.7}s` }} />}<path className="grab" d={d} onPointerDown={grab(ways[i]!)} onPointerEnter={() => setOver(ways[i]!.at)} onPointerLeave={() => setOver(null)} /></g>
          })}
        </svg>
        {ways.length === 0 && <i className={`fl-plug back${pull?.at === null && pull.home === id ? ' gone' : ''}`} style={{ top: '50%' }} title="Pull it to an address" onPointerDown={(e) => startPull(e, null, name, id)}><Icon name="chevron" size={12} /></i>}
        {ways.map((w, i) => <i key={w.at} className={`fl-plug${over === w.at ? ' lit' : ''}${pull?.at === w.at ? ' gone' : ''}${look[i]!.dead ? ' dead' : ''}`} style={{ top: `${end(i)}%` }} title="Pull it to another website or app" onPointerDown={grab(w)} onPointerEnter={() => setOver(w.at)} onPointerLeave={() => setOver(null)}><Icon name="chevron" size={12} /></i>)}
        {!loose && look.map(({ pace, dead, about }, i) => <b key={ways[i]!.at} className={`${dead ? 'dead' : ''}${y(i) > 50 ? ' under' : ''}`} style={{ top: `${y(i)}%` }} title={about}>{dead ? 'no answer' : pace === undefined ? '…' : pace ? paceText(pace) : 'quiet'}</b>)}
      </div>
      {loose ? <button className="fl-slot" onClick={loose}><b>Nothing yet</b><small>Pull the arrow, or <u>choose here</u></small></button> : <div className="fl-target">{ways.length > 0 && <Together ats={ways.map((w) => w.at)} />}{children}</div>}
    </article>
  )
}

const SEEN = 40
/** All visitors of one website or app over the last minute or so. */
function Together({ ats }: { ats: string[] }) {
  const paces = useFlue((s) => s.paces)
  const lists = ats.map((at) => (paces[at] ?? []).slice(-SEEN))
  const long = Math.max(0, ...lists.map((l) => l.length))
  // One that is new has fewer readings. The newest of all belong together.
  const values = Array.from({ length: long }, (_, i) => lists.reduce((n, l) => n + (l[i - long + l.length]?.requests ?? 0), 0))
  return <span className="fl-spark" aria-hidden="true">{long > 1 && <Spark values={values} max={Math.max(1, ...values) * 1.15} width={320} height={40} />}</span>
}

/** Without an address it stays here, so nobody loses it by moving one. */
function Website({ f, folder, ...by }: { f: FlueSettings; folder: string } & Shown) {
  const name = folder.slice(folder.lastIndexOf('/') + 1)
  const [first] = by.sites
  const from = useFlue((s) => s.links[folder])
  const give = () => void openSite({ host: null, website: true, folder })
  const newer = () => chooseWebsite((paths) => void openSite({ host: first!.host, website: true, paths }))
  const more: MenuItem[] = [
    ...(first && !from ? [{ label: 'Upload a new version…', run: newer }] : []), { label: first ? 'Add another address…' : 'Give it an address…', run: give }, { label: 'Show the files', run: () => openApp('files', true, from ?? folder) },
    ...(first ? [] : [null, { label: from ? 'Take it off this page…' : 'Move to Trash…', run: () => askToTrashWebsite(folder) }]),
  ]
  return (
    <Thing id={`web:${folder}`} name={name} ways={waysIn(f, by)} off={!first} add={{ text: 'Give it an address', note: 'so people can open it', run: give }}>
      <SiteTile size={42} />
      <div><b>{name}</b><p><i className={first ? 'up' : ''} /><span title={`The files are in ${from ?? folder}`}>{first ? '' : 'Offline, '}{from ?? folder}</span></p></div>
      {first && !from && <button className="fl-more" title="Upload a new version" aria-label={`Upload a new version of ${name}`} onClick={newer}><Icon name="upload" size={16} /></button>}
      <button className="fl-more" title="More" aria-label={`More for ${name}`} onClick={(e) => showMenu(e, more)}><Icon name="dots" size={16} /></button>
    </Thing>
  )
}

function AppCard({ f, app, ...by }: { f: FlueSettings; app: Service } & Shown) {
  const targets = useFlue((s) => s.status)?.targets ?? []
  const apps = useApps()
  const [way] = waysTo(f, copyPorts(app))
  const to = copyPorts(app).map(addressOf)
  const give = () => void openSite({ host: null, app: app.name })
  const show = () => { goToPage('apps'); goTo({ at: 'service', name: app.name }) }
  const balance = (way && (way.at === 'site' ? way.route : way.forward).balance) ?? 'turns'
  return (
    <Thing id={`app:${app.name}`} name={titleOf(app)} ways={waysIn(f, by)} add={{ text: 'Give it an address', note: `so far ${webAddress(app.ports[0]!).replace('http://', '')}`, run: give }}>
      <RunnerTile runner={app.runner} size={42} />
      <div><b>{titleOf(app)}</b><p>{way && <Lights to={to} targets={targets} apps={apps} />}<span>{to.length > 1 ? `${to.length} copies, ${BALANCES[balance].name.toLowerCase()}` : `App, port ${app.ports.join(' and ')}`}</span></p></div>
      <button className="fl-more" title="More" aria-label={`More for ${titleOf(app)}`} onClick={(e) => showMenu(e, [{ label: 'Show the app', run: show }, { label: 'Add another address…', run: give }])}><Icon name="dots" size={16} /></button>
    </Thing>
  )
}

/** Keys for programs that may use an app. Each one shows once. */
function Keys({ keys, used }: { keys: { name: string; created: number }[]; used: boolean }) {
  const [name, setName] = useState<string | null>(null)
  const [made, setMade] = useState<{ name: string; key: string } | null>(null)
  const [wrong, setWrong] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function add() {
    setBusy(true)
    const answer = await addKey(name!.trim())
    setBusy(false)
    if ('wrong' in answer) return setWrong(answer.wrong)
    setMade({ name: name!.trim(), key: answer.key })
    setName(null)
  }
  return (
    <>
      <div className="sm-bar"><h3>API keys</h3><small>{used ? 'For addresses that need one' : 'No address asks for one yet'}</small><button className="pill" onClick={() => { setName(''); setMade(null); setWrong(null) }}><Icon name="plus" size={13} /> New key</button></div>
      {made && (
        <div className="fl-made" role="status"><Icon name="key" size={20} /><div><b>The key of {made.name}</b><p className="ht-url"><code>{made.key}</code><Copy text={made.key} /></p><small>Copy it now. Nobody can show it a second time. Programs send it as the header X-API-Key.</small></div><button className="pill" onClick={() => setMade(null)}>I have it</button></div>
      )}
      {name !== null && (
        <form className="ht-app ht-new" onSubmit={(e) => { e.preventDefault(); void add() }}>
          <input className="sm-field fl-name" autoFocus aria-label="Who gets the key" placeholder="Kitchen tablet" maxLength={60} value={name} onChange={(e) => { setName(e.target.value); setWrong(null) }} onKeyDown={(e) => e.key === 'Escape' && setName(null)} />
          <p role="status" className={wrong ? 'bad' : ''}>{wrong ?? 'Who or what gets it, so you know which one to take away later'}</p>
          <button type="button" className="pill" onClick={() => setName(null)}>Cancel</button>
          <button className="sm-go" disabled={!name.trim() || busy}>{busy ? 'Making it…' : 'Make a key'}</button>
        </form>
      )}
      {keys.length > 0 && <ul className="fl-keys">{keys.map((k) => <li key={k.name}><Icon name="key" size={16} /><b>{k.name}</b><small>since {new Date(k.created * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</small><button className="fl-more" title="Take it away" aria-label={`Take the key of ${k.name} away`} onClick={() => askToRemoveKey(k.name)}><Icon name="trash" size={14} /></button></li>)}</ul>}
    </>
  )
}

