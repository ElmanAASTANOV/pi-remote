import { useEffect, useState, type PointerEvent, type ReactNode } from 'react'
import { count as asNumber, list, LOCALE, rich, say, sentences } from '../../language'
import { bytes, percent } from '../../format'
import { setPorts } from '../../firewall'
import { newApp, addKey, askToDisconnect, askToDropPort, askToDropSite, askToRemoveKey, askToTrashWebsite, chooseWebsite, gapsIn, leaveFlue, openFlue, openSite, unlock, useFlue } from '../../flue'
import { showInStore } from '../../shop'
import { takers } from '../../drag'
import { placesOf } from '../../probe/firewall'
import { opensNothing, addressOf, keyOfPort, type Balance, paceText, shownBy, urlOf, waysTo, type FlueSettings, type FlueTarget, type Shown } from '../../probe/flue'
import { copyPorts, shortSpan, titleOf, type Service } from '../../probe/services'
import { goTo, leaveServices, openServices, openUrl, useServices, webAddress, webHost } from '../../services'
import { goToPage } from '../../manager'
import { useMonitor } from '../../monitor'
import { openApp, showMenu, useApp, type MenuItem } from '../../store'
import { Past, Spark } from '../Chart'
import { Icon, type IconName } from '../icons'
import { GOOD_FOR, Scene } from '../FlueScene'
import { FlueSign, FlueUpdate } from '../FlueSign'
import { PaceBar, useSeen } from '../Monitor'
import { RunnerTile } from '../ServiceParts'
import { useWall } from '../ServiceReach'
import { Copy } from '../settings/parts'
import { CopiesLive } from './CopiesLive'
import { Loading } from './shared'
import { mayGive, mayTake, Pulled, startPull, usePull } from './Pull'
import { SiteTile } from './WebParts'

takers.set('web', (paths) => void openSite({ host: null, website: true, paths }))

/** The apps that run on the device, without Flue itself. */
const useApps = () => (useServices((s) => s.list)?.services ?? []).filter((s) => s.name !== 'flue')

export function Web() {
  const { flue, settings, locked, doing, problem, status, readAt } = useFlue()
  const every = useMonitor((s) => s.every)
  const device = useApp((s) => s.device!.id)
  const seen = useSeen('services')
  useEffect(() => {
    if (!seen) return
    void openFlue()
    void openServices()
    return () => {
      leaveFlue()
      leaveServices()
    }
  }, [seen, device, every])
  if (doing?.what === 'remove') return <div className="sm-page"><Loading text={say('web.removingFlue')} /></div>
  if (!flue) return <div className="sm-page">{problem ? <p className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>{problem}</span></p> : <Loading text={say('web.lookingFlueDevice')} />}</div>
  if (!flue.version) return <Setup kept={flue.kept} busy={doing?.step ?? null} problem={problem} />
  if (!settings) {
    return (
      <div className="fl-stage">
        <Scene lanes={3} busy={!locked && !problem} />
        <h2>{say('web.flueDevice')}</h2>
        <p role="status">{locked ? say('web.addressesKeysAreAdministrators') : problem ?? <><span className="spinner" /> {say('web.readingAddressesSmallDevice')}</>}</p>
        {locked && <button className="sm-go fl-go" onClick={unlock}><Icon name="key" size={15} /> {say('web.showThem')}</button>}
      </div>
    )
  }
  return <><PaceBar readAt={readAt} live={!!status} /><Open settings={settings} /></>
}

// ---- before it is there ----

function Setup({ kept, busy, problem }: { kept: boolean; busy: string | null; problem: string | null }) {
  const host = useApp((s) => s.info!.host)
  const stoker = useServices((s) => s.stoker)
  return (
    <div className="fl-stage">
      <Scene lanes={3} busy={!!busy} />
      <h2>{say('web.giveAppsWebAddress')}</h2>
      <p>{say('web.flueSmallWebServer', { host })}</p>
      <ul>{GOOD_FOR.map(([icon, title, text]) => <li key={title}><Icon name={icon} size={20} /><b>{title}</b><small>{text}</small></li>)}</ul>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button className="sm-go fl-go" autoFocus disabled={!!busy} onClick={() => showInStore('flue')}>{busy ? <><span className="spinner" /> {busy}…</> : say('web.getFlueFromStore')}</button>
      <small>{sentences(kept && say('web.keptSettings'), say('web.aboutSize'), stoker && !stoker.version && say('web.comesWithStoker'), say('web.canRemove'))}</small>
    </div>
  )
}

// ---- the page itself ----

function Open({ settings: f }: { settings: FlueSettings }) {
  const { flue, status, paces, problem, keys, websites } = useFlue()
  const apps = useApps()
  const past = (paces[''] ?? []).slice(-SEEN)
  const all = past.at(-1)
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
    { label: say('web.showWhatUsesLog'), run: () => { goToPage('apps'); goTo({ at: 'service', name: 'flue' }) } },
    { label: say('web.showSettingsFile'), run: () => openApp('files', true, '/etc/flue', 'root') },
    null,
    { label: say('web.showFlueStore'), run: () => showInStore('flue') },
  ]
  const count = sites.length - shown.free.length + forwards.length
  return (
    <div className="sm-page">
      <header className="mg-hero fl-hero">
        <span className="mg-glow" aria-hidden="true" />
        <div className="mg-hero-top">
          <span className="mg-sign"><FlueSign size={26} /></span>
          <div>
            <h2>{count === 0 ? say('web.readyFirstAddress') : rich('web.online', { n: count, big: (words) => <b className="mg-count">{words}</b> })}</h2>
            <p>{!status ? say('web.flue', { version: flue?.version }) : cpu === undefined ? say('web.flueUp', { version: status.version, time: shortSpan(status.uptime_s), memory: bytes(status.memory, 1024) }) : say('web.flueUpCpu', { version: status.version, time: shortSpan(status.uptime_s), cpu: percent(cpu), memory: bytes(status.memory, 1024) })}</p>
          </div>
          <button className="sm-dots" title={say('web.more')} aria-label={say('web.more')} onClick={(e) => showMenu(e, more)}><Icon name="dots" size={17} /></button>
        </div>
        <dl className="fl-totals">
          <div><Past values={past.map((p) => p.requests)} /><dt>{say('web.requests')}</dt><dd>{all ? paceText(all.requests) : '…'}</dd><small>{say('web.sinceStarted', { number: asNumber(requests) })}</small></div>
          <div><Past values={past.map((p) => p.open ?? 0)} atLeast={4} /><dt>{say('web.openConnections')}</dt><dd>{status?.connections ?? '…'}</dd><small>{status?.turned_away ? say('web.turnedAway', { turned_away: status.turned_away }) : say('web.roomFor', { max_connections: f.max_connections })}</small></div>
          <div><Past values={past.map((p) => (p.requests ? p.cached / p.requests : 0))} atLeast={0.5} /><dt>{say('web.fromMemory')}</dt><dd>{requests ? percent((cached / requests) * 100) : '–'}</dd><small>{say('web.answersAppDidNot')}</small></div>
          <div className={errors ? 'bad' : ''}><Past values={past.map((p) => p.errors)} atLeast={0.5} /><dt>{say('web.errors')}</dt><dd>{status ? asNumber(errors) : '…'}</dd><small>{down.length ? say('web.copiesSilent', { n: down.length }) : say('web.allAppsAnswer')}</small></div>
        </dl>
      </header>
      <FlueUpdate />
      {[...(problem ? [problem] : []), ...(status?.problems ?? [])].map((p) => <p key={p} className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>{p}</span></p>)}

      <WallHints f={f} apps={apps} />

      <section className="fl-things">
        <header><h3>{say('web.addresses')}</h3><small>{shown.free.length ? say('web.pullArrowWebsiteOr') : say('web.pullArrowChangeWhat')}</small><button className="pill" onClick={() => void openSite({ host: null })}><Icon name="plus" size={13} /> {say('web.newAddress')}</button></header>
        {shown.free.map((s) => <Thing key={s.host} id="free:" ways={waysIn(f, { sites: [s], forwards: [] })} loose={() => void openSite({ host: s.host })} />)}
        {shown.free.length === 0 && count > 0 && <p className="fl-below"><Icon name="check" size={14} />{count === 1 ? say('web.addressBelowNextWhat') : say('web.allAddressesAreBelow', { n: count })}</p>}
      </section>
      <section className="fl-things">
        <header><h3>{say('web.websites')}</h3><small>{say('web.flueShowsFilesItself')}</small><button className="pill" onClick={put}><Icon name="plus" size={13} /> {say('web.newWebsite')}</button></header>
        {shown.websites.map((w) => <Website key={w.folder} f={f} {...w} />)}
        {shown.websites.length === 0 && <button className="fl-drop" onClick={put}><SiteTile size={34} /><span><b>{say('web.newWebsite')}</b><small>{rich('web.dropFolderWithIndex')}</small></span></button>}
      </section>
      <section className="fl-things">
        <header><h3>{say('web.apps')}</h3><small>{say('web.flueLeadsVisitorsThem')}</small><button className="pill" onClick={() => newApp()}><Icon name="plus" size={13} /> {say('web.newApp')}</button></header>
        {served.map(({ s, i }) => <AppCard key={s.name} f={f} app={s} {...shown.apps[i]!} />)}
        {served.length === 0 && <button className="fl-drop" onClick={() => newApp()}><Icon name="program" size={26} /><span><b>{say('web.newApp')}</b><small>{say('web.programOrNodeApp')}</small></span></button>}
      </section>
      {shown.others.sites.length + shown.others.forwards.length > 0 && (
        <section className="fl-things">
          <header><h3>{say('web.somethingElse')}</h3><small>{say('web.noneApps')}</small></header>
          {[...shown.others.sites.map((x) => ({ sites: [x], forwards: [] })), ...shown.others.forwards.map((x) => ({ sites: [], forwards: [x] }))].map((by) => {
            const ways = waysIn(f, by)
            return <Thing key={ways[0]!.at} id="other:" ways={ways}><SiteTile size={42} /><div><b>{ways[0]!.to[0] ?? say('web.nothingYet')}</b><p>{say('web.notOneApps')}</p></div></Thing>
          })}
        </section>
      )}
      <Pulled />
      <Keys keys={keys} used={sites.some((s) => s.route?.some((r) => r.api_key))} />
    </div>
  )
}

/** What the firewall should do about Flue. With `only`, it looks just at those ports. */
export function WallHints({ f, apps, only }: { f: FlueSettings; apps: Service[]; only?: number[] }) {
  const wall = useWall(JSON.stringify([f.site, f.forward]))
  if (!wall?.on) return null
  const { shut, past } = gapsIn(wall, f, apps, only)
  return (
    <>
      {shut.length > 0 && <p className="sm-strip bad"><Icon name="shield" size={16} /><span>{say('web.firewallKeepsVisitorsAway', { n: shut.length, ports: list(shut) })}</span><button onClick={() => void setPorts(shut.map((port) => ({ port, open: placesOf(wall).filter((p) => p !== 'internet') })))}>{say('web.openHome')}</button></p>}
      {past.length > 0 && <p className="sm-strip"><Icon name="shield" size={16} /><span>{say('web.visitorsCanStillGet', { n: past.length, ports: list(past) })}</span><button onClick={() => void setPorts(past.map((port) => ({ port, open: [] })))}>{past.length === 1 ? say('web.closeIt') : say('web.closeThem')}</button></p>}
    </>
  )
}

/** A light for each copy: green if it answers. */
const Lights = ({ to, targets, apps }: { to: string[]; targets: FlueTarget[]; apps: Service[] }) => to.length > 4 ? <i className={targets.some((t) => t.down && to.includes(t.address)) ? 'bad' : 'up'} /> : (
  <span className="fl-lights">
    {to.map((address) => {
      const t = targets.find((x) => x.address === address)
      const port = Number(address.slice(address.lastIndexOf(':') + 1))
      const app = apps.find((s) => copyPorts(s).includes(port))
      const name = app ? titleOf(app) : address
      return <i key={address} className={!t ? '' : t.down ? 'down' : 'up'} title={!t ? say('web.lightUnknown', { who: name, port }) : t.down ? say('web.lightSilent', { who: name, port }) : say('web.lightAnswers', { who: name, port, n: t.requests })} />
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
        ...(s.host === '*' ? [say('web.allOtherNames')] : []), ...(s.route?.some((r) => r.api_key) ? [say('web.needsKey')] : []), ...(root?.requests_per_minute ? [say('web.upMinute', { requests_per_minute: root.requests_per_minute })] : []),
        ...(s.route ?? []).filter((r) => r.path !== '/').map((r) => say('web.goesTo', { path: r.path, to: r.to[0] })),
      ]
      const rules = special.length ? special : [safe ? say('site.encrypted') : say('site.notEncrypted')]
      return { at: s.host, url, icon: safe ? 'lock' : 'network', safe, rules, to: root?.to ?? [], change, more: [{ label: say('web.openBrowser'), run: () => openUrl(url) }, { label: say('web.change'), run: change }, null, ...(opensNothing(s) ? [] : [{ label: say('web.disconnect'), run: () => askToDisconnect(s) }]), { label: say('web.takeAway'), run: () => askToDropSite(s) }] }
    }),
    ...forwards.map((x): Way => {
      const url = webAddress(x.port)
      return { at: keyOfPort(x.port), url, icon: 'cable', safe: false, rules: [say('web.wholePort')], to: x.to, more: [{ label: say('web.openBrowser'), run: () => openUrl(url) }, null, { label: say('web.takeAway'), run: () => askToDropPort(x.port) }] }
    }),
  ]
}

/** The height of a plate with the gap below it, and how far apart the ends of the arrows are. */
const PLATE = 64
const PLATE_GAP = 8
const END_GAP = 25

interface Live { open: boolean; toggle: () => void }
/** An address with what you can do with it. */
function Plate({ way: w, live, aim = '', over }: { way: Way; live?: Live; aim?: string; over?: (on: boolean) => void }) {
  const name = w.url.replace(/^https?:\/\//, '')
  const inner = <><span className={w.safe ? 'fl-sign safe' : 'fl-sign'}><Icon name={w.icon} size={16} /></span><span><b>{name}</b><small>{w.rules.join(', ')}</small></span></>
  return (
    <li className={`fl-plate${aim}`} data-way={w.at} title={w.rules.join(', ')} onPointerEnter={() => over?.(true)} onPointerLeave={() => over?.(false)} onContextMenu={(e) => showMenu(e, w.more)}>
      {live ? <button title={live.open ? say('web.close') : say('web.showRequests')} aria-label={say('web.requestsTo', { name })} aria-expanded={live.open} onClick={live.toggle}>{inner}</button> : w.change ? <button title={say('web.changeAddress')} aria-label={say('web.change2', { name })} onClick={w.change}>{inner}</button> : <div>{inner}</div>}
      <span className="fl-tools"><button title={say('web.openBrowser')} aria-label={say('web.open', { url: w.url })} onClick={() => openUrl(w.url)}><Icon name="open" size={15} /></button><Copy text={w.url} /></span>
      <button className="fl-more" title={say('web.more')} aria-label={say('web.moreFor', { name })} onClick={(e) => showMenu(e, w.more)}><Icon name="dots" size={16} /></button>
    </li>
  )
}

/** One website or app on the right, and all names that lead there on the left. With `loose`, the names lead nowhere yet. Dots run along the arrows, faster the more goes on. */
function Thing({ id, ways, add, off = false, loose, name = '', live, children }: { /** Opens and closes what goes on in its copies. */ live?: Live;  loose?: () => void; name?: string; id: string; ways: Way[]; add?: { text: string; note: string; run: () => void }; off?: boolean; children?: ReactNode }) {
  const { status, paces } = useFlue()
  const [over, setOver] = useState<string | null>(null)
  const pull = usePull((s) => s.pull)
  const hand = pull && mayTake(pull, id) ? (pull.over === id ? ' may aim' : ' may') : ''
  const grab = (w: Way) => (e: PointerEvent<Element>) => startPull(e, w.at, w.url.replace(/^https?:\/\//, ''), id, live?.toggle)
  const rows = Math.max(1, ways.length)
  const y = (i: number) => ((i + 0.5) / rows) * 100
  // Each arrow has its own end on the card, close to the others, so you can tell which one you take.
  const end = (i: number) => 50 + ((i - (rows - 1) / 2) * END_GAP * 100) / (rows * PLATE - PLATE_GAP)
  const look = ways.map((w) => {
    const pace = paces[w.at]?.at(-1)?.requests
    const dead = w.to.length > 0 && w.to.every((t) => status?.targets.find((x) => x.address === t)?.down)
    const count = (w.at.startsWith(':') ? status?.forwards.find((x) => keyOfPort(x.port) === w.at) : status?.sites.find((x) => x.host === w.at))?.count
    return { pace, dead, about: count && say('web.requestsErrors', { requests: asNumber(count.requests), bytes: bytes(count.bytes), errors: asNumber(count.errors) }) }
  })
  return (
    <article className={`fl-thing${live ? ' many' : ''}${live?.open ? ' open' : ''}${off ? ' off' : ''}${loose ? ' loose' : ''}${hand}`} data-lead={id}>
      <ul>
        {ways.map((w) => <Plate key={w.at} way={w} live={live} aim={pull && mayGive(pull, w.at) ? (pull.over === w.at ? ' take aim' : ' take') : ''} over={(on) => setOver(on ? w.at : null)} />)}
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
        {ways.length === 0 && <i className={`fl-plug back${pull?.at === null && pull.home === id ? ' gone' : ''}`} style={{ top: '50%' }} title={say('web.pullAddress')} onPointerDown={(e) => startPull(e, null, name, id)}><Icon name="chevron" size={12} /></i>}
        {ways.map((w, i) => <i key={w.at} className={`fl-plug${over === w.at ? ' lit' : ''}${pull?.at === w.at ? ' gone' : ''}${look[i]!.dead ? ' dead' : ''}`} style={{ top: `${end(i)}%` }} title={say('web.pullAnotherWebsiteOr')} onPointerDown={grab(w)} onPointerEnter={() => setOver(w.at)} onPointerLeave={() => setOver(null)}><Icon name="chevron" size={12} /></i>)}
        {!loose && look.map(({ pace, dead, about }, i) => <b key={ways[i]!.at} className={`${dead ? 'dead' : ''}${y(i) > 50 ? ' under' : ''}`} style={{ top: `${y(i)}%` }} title={about}>{dead ? say('copiesLive.noAnswer') : pace === undefined ? '…' : pace ? paceText(pace) : say('copiesLive.quiet')}</b>)}
      </div>
      {loose ? <button className="fl-slot" onClick={loose}><b>{say('web.nothingYet')}</b><small>{rich('web.pullArrowOrChoose')}</small></button> : <div className="fl-target" onClick={live && ((e) => (e.target as Element).closest('button') || live.toggle())}>{ways.length > 0 && <Together ats={ways.map((w) => w.at)} />}{children}</div>}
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
    ...(first && !from ? [{ label: say('web.uploadNewVersion'), run: newer }] : []), { label: first ? say('web.addAnotherAddress') : say('web.giveAddress'), run: give }, { label: say('web.showFiles'), run: () => openApp('files', true, from ?? folder) },
    ...(first ? [] : [null, { label: from ? say('web.takeOffPage') : say('web.moveTrash'), run: () => askToTrashWebsite(folder) }]),
  ]
  return (
    <Thing id={`web:${folder}`} name={name} ways={waysIn(f, by)} off={!first} add={{ text: say('web.giveAddress2'), note: say('web.soPeopleCanOpen'), run: give }}>
      <SiteTile size={42} />
      <div><b>{name}</b><p><i className={first ? 'up' : ''} /><span title={say('web.filesAre', { from: from ?? folder })}>{first ? (from ?? folder) : say('web.offline', { folder: from ?? folder })}</span></p></div>
      {first && !from && <button className="fl-more" title={say('web.uploadNewVersion2')} aria-label={say('web.uploadNewVersion3', { name })} onClick={newer}><Icon name="upload" size={16} /></button>}
      <button className="fl-more" title={say('web.more')} aria-label={say('web.moreFor', { name })} onClick={(e) => showMenu(e, more)}><Icon name="dots" size={16} /></button>
    </Thing>
  )
}

const ALL = { turns: 'web.copiesTurns', fewest: 'web.copiesFewest', visitor: 'web.copiesVisitor' } as const satisfies Record<Balance, string>
const SOME = { turns: 'web.someTurns', fewest: 'web.someFewest', visitor: 'web.someVisitor' } as const satisfies Record<Balance, string>

function AppCard({ f, app, ...by }: { f: FlueSettings; app: Service } & Shown) {
  const targets = useFlue((s) => s.status)?.targets ?? []
  const apps = useApps()
  const [way] = waysTo(f, copyPorts(app))
  const to = copyPorts(app).map(addressOf)
  const give = () => void openSite({ host: null, app: app.name })
  const show = () => { goToPage('apps'); goTo({ at: 'service', name: app.name }) }
  const balance = (way && (way.at === 'site' ? way.route : way.forward).balance) ?? 'turns'
  const [open, setOpen] = useState(false)
  const ways = waysIn(f, by)
  const live = ways.length > 0 ? { open, toggle: () => setOpen(!open) } : undefined
  const dead = targets.filter((t) => t.down && to.includes(t.address)).length
  const face = <>
    <RunnerTile runner={app.runner} size={open ? 30 : 42} />
    <div><b>{titleOf(app)}</b><p>{way && !open && <Lights to={to} targets={targets} apps={apps} />}<span>{to.length > 1 ? dead ? say(SOME[balance], { works: to.length - dead, n: to.length }) : say(ALL[balance], { n: to.length }) : say('web.appPort', { ports: list(app.ports) })}</span></p></div>
    <button className="fl-more" title={say('web.more')} aria-label={say('web.moreFor2', { app: titleOf(app) })} onClick={(e) => showMenu(e, [{ label: say('web.showApp'), run: show }, { label: say('web.addAnotherAddress'), run: give }])}><Icon name="dots" size={16} /></button>
    {live && !open && <button className="fl-more fl-fold" title={say('web.showRequests')} aria-label={say('web.requestsOf', { app: titleOf(app) })} onClick={live.toggle}><Icon name="chevron" size={14} /></button>}
  </>
  if (live?.open) return <CopiesLive close={live.toggle} to={to} ats={ways.map((w) => w.at)} names={ways.map((w) => w.url.replace(/^https?:\/\//, ''))} plates={ways.map((w) => <Plate key={w.at} way={w} live={live} />)}>{face}</CopiesLive>
  return <Thing live={live} id={`app:${app.name}`} name={titleOf(app)} ways={ways} add={{ text: say('web.giveAddress2'), note: say('web.soFar', { value: webAddress(app.ports[0]!).replace('http://', '') }), run: give }}>{face}</Thing>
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
      <div className="sm-bar"><h3>{say('web.apiKeys')}</h3><small>{used ? say('web.addressesNeedOne') : say('web.noAddressAsksOne')}</small><button className="pill" onClick={() => { setName(''); setMade(null); setWrong(null) }}><Icon name="plus" size={13} /> {say('web.newKey')}</button></div>
      {made && (
        <div className="fl-made" role="status"><Icon name="key" size={20} /><div><b>{say('web.theKeyOf', { name: made.name })}</b><p className="ht-url"><code>{made.key}</code><Copy text={made.key} /></p><small>{say('web.copyNowNobodyCan')}</small></div><button className="pill" onClick={() => setMade(null)}>{say('web.iHave')}</button></div>
      )}
      {name !== null && (
        <form className="ht-app ht-new" onSubmit={(e) => { e.preventDefault(); void add() }}>
          <input className="sm-field fl-name" autoFocus aria-label={say('web.whoGetsKey')} placeholder={say('web.kitchenTablet')} maxLength={60} value={name} onChange={(e) => { setName(e.target.value); setWrong(null) }} onKeyDown={(e) => e.key === 'Escape' && setName(null)} />
          <p role="status" className={wrong ? 'bad' : ''}>{wrong ?? say('web.whoOrWhatGets')}</p>
          <button type="button" className="pill" onClick={() => setName(null)}>{say('web.cancel')}</button>
          <button className="sm-go" disabled={!name.trim() || busy}>{busy ? say('web.makingIt') : say('web.makeKey')}</button>
        </form>
      )}
      {keys.length > 0 && <ul className="fl-keys">{keys.map((k) => <li key={k.name}><Icon name="key" size={16} /><b>{k.name}</b><small>{say('web.since', { day: new Date(k.created * 1000).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' }) })}</small><button className="fl-more" title={say('web.takeAway2')} aria-label={say('web.takeKeyAway', { name: k.name })} onClick={() => askToRemoveKey(k.name)}><Icon name="trash" size={14} /></button></li>)}</ul>}
    </>
  )
}

