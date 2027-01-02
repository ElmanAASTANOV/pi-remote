import { useEffect, useState, type ReactNode } from 'react'
import { say } from '../language'
import { bytes, percent, rate } from '../format'
import { addressesOf, knowsFlue, loadFlue, openSite, useFlue, useKnown } from '../flue'
import { FLUE, waysTo } from '../probe/flue'
import { configOf, copyKey, copyPorts, draftOf, sameRun, shortSpan, titleOf, type Draft, type Sample, type Service } from '../probe/services'
import { change, chooseFiles, goTo, openUrl, portTrouble, replaceFiles, saveChanges, setupOf, sizeOf, stopSending, useServices, webAddress } from '../services'
import { loadHttps, openPage, setHttps, useHttps } from '../https'
import { goToPage } from '../manager'
import { FlueSign, FlueUpdate } from './FlueSign'
import { showInStore } from '../shop'
import { showMenu, useApp } from '../store'
import { Chart, type Series, type Tone } from './Chart'
import { Icon } from './icons'
import { Choice } from './Monitor'
import { CopiesNow, toneOf } from './ServiceCopies'
import { Cards, ParcelView, Sending } from './ServiceForm'
import { OtherWays, Reach } from './ServiceReach'
import { Controls, LiveLog, menuFor, openFolder, Phase, RUNNERS, RunnerTile } from './ServiceParts'
import { Copy } from './settings/parts'

const NONE: Sample[] = []

/** One service: how it does, what it uses, its log as it is written, and its settings. */
export function ServicePage({ service: s }: { service: Service }) {
  const [tab, setTab] = useState<'now' | 'settings'>('now')
  const show = useServices((x) => x.place.at === 'service' && x.place.show)
  useEffect(() => { if (show) setTab('settings') }, [show])
  const { parcel, looking } = useServices()
  const history = useServices((x) => x.history)
  const copies = (s.copies?.length ?? 0) > 1 ? s.copies! : []
  // The app looks after Flue itself: its files, its updates, and its settings on the page Web.
  const own = s.name === FLUE
  // A copy may go while it is chosen.
  const [picked, setPicked] = useState<number[]>([])
  const chosen = copies.filter((c) => picked.includes(c.port)).map((c) => c.port)
  const [logged, setLogged] = useState(0)
  const at = Math.max(0, copies.findIndex((c) => c.port === logged))
  // Stoker calls the first copy by the name of the service alone.
  const log = at === 0 ? s.name : copyKey(s.name, copies[at]!.port)
  function choose(ports: number[]) {
    const added = ports.find((p) => !chosen.includes(p))
    if (added) setLogged(added)
    setPicked(ports)
  }
  const lines = copies.flatMap((c, i) => (chosen.includes(c.port) ? [{ name: say('service.port', { port: c.port }), tone: toneOf(i), samples: history[copyKey(s.name, c.port)] ?? NONE, on: c.pid !== null }] : []))
  return (
    <div className="sm-page one">
      <header className={`sm-hero is-${s.phase}`}>
        <div className="sm-hero-top">
          <button className="sm-dots" title={say('service.allServices')} aria-label={say('service.allServices')} onClick={() => goTo({ at: 'list' })}><Icon name="back" size={17} /></button>
          {own ? <span className="fl-tile"><FlueSign size={28} /></span> : <RunnerTile runner={s.runner} size={50} />}
          <div>
            <h2>{titleOf(s)}</h2>
            <p><Phase service={s} />{s.uptime_s !== null && <> {say('service.for', { uptime_s: shortSpan(s.uptime_s) })}</>} · {say('service.as', { name: RUNNERS[s.runner].name, user: s.user })}{(s.copies?.length ?? 0) > 1 && ` · ${say('service.copies', { n: s.copies!.length })}`}{s.restarts > 0 && ` · ${say('services.restarts', { n: s.restarts })}`}</p>
          </div>
          <Controls service={s} words />
          <button className="sm-dots" title={say('service.more')} aria-label={say('service.more')} onClick={(e) => showMenu(e, own ? [{ label: say('service.showFlueStore'), run: () => showInStore('flue') }] : menuFor(s).slice(-1))}><Icon name="dots" size={17} /></button>
        </div>
        <Addresses service={s} />
      </header>
      {s.message && s.phase !== 'running' && <p className="sm-strip bad"><Icon name="warning" size={16} /><span>{s.message}</span></p>}
      {s.changed && <p className="sm-strip"><Icon name="gear" size={16} /><span>{say('service.stillRunsWithOld')}</span><button onClick={() => void change(s, 'restart')}>{say('service.restartNow')}</button></p>}
      {own && <FlueUpdate />}
      {parcel ? <NewFiles service={s} /> : (
        <>
          <div className="sm-bar">
            {own ? <button className="pill" onClick={() => goToPage('web')}><Icon name="network" size={15} /> {say('service.showAddresses')}</button> : <Choice label={say('service.show')} value={tab} options={[{ value: 'now', name: say('service.overview') }, { value: 'settings', name: say('service.settings') }]} onChange={setTab} />}
            <i />
            <Size service={s} />
            <button className="pill" onClick={() => openFolder(s)}><Icon name="folder" size={15} /> {say('service.openFolder')}</button>
            {!own && <button className="pill" disabled={looking} onClick={chooseFiles}><Icon name="upload" size={15} /> {looking ? say('service.looking') : say('service.uploadNewVersion')}</button>}
          </div>
          {tab === 'now' ? <><CopiesNow service={s} chosen={chosen} choose={choose} />
            {lines.length ? <CopyCharts lines={lines} /> : <Charts samples={history[s.name] ?? NONE} on={s.pid !== null || copies.some((c) => c.pid !== null)} />}
            <LiveLog key={log} service={{ name: log, mine: s.mine }} tools={copies.length > 0 && <select aria-label={say('service.whoseLog')} value={copies[at]!.port} onChange={(e) => setLogged(Number(e.target.value))}>{copies.map((c) => <option key={c.port} value={c.port}>{say('service.port', { port: c.port })}</option>)}</select>} /></> : <Settings service={s} />}
        </>
      )}
    </div>
  )
}

/** Where to reach it from any computer in the network. */
function Addresses({ service: s }: { service: Service }) {
  const flue = useFlue((x) => x.flue)
  const settings = useKnown()
  const { facts, busy } = useHttps()
  // Asked for once per visit to a device.
  useEffect(() => { if (!useHttps.getState().facts) void loadHttps() }, [])
  useEffect(() => { if (knowsFlue()) void loadFlue() }, [s.name])
  const named = settings ? waysTo(settings, copyPorts(s)).some((w) => w.at === 'site' && w.site.host !== '*') : false
  return (
    <ul className="sm-links">
      {addressesOf(s, settings, webAddress).map(({ key, url, port, inside, way }) => (
        <li key={key} className={url.startsWith('https') ? 'ht-link' : ''}>
          <Icon name={url.startsWith('https') ? 'lock' : 'network'} size={15} />
          <button className="url" title={s.pid === null ? say('service.startServiceOpen') : say('service.openBrowser')} disabled={s.pid === null} onClick={() => openUrl(url)}>{url}</button>
          <Copy text={url} />
          {way?.at === 'site' && <button className="copy" title={say('service.changeAddress')} aria-label={say('service.change', { url })} onClick={() => void openSite({ host: way.site.host })}><Icon name="edit" size={14} /></button>}
          {inside !== null && <small>{(s.copies?.length ?? 0) > 1 && way ? say('service.goesCopies', { n: s.copies!.length }) : say('service.goesPort', { inside })}</small>}
          {(!way || way.at === 'port') && <Reach port={port} />}
        </li>
      ))}
      {knowsFlue() && flue && s.ports.length > 0 && !named && (
        <li className="ht-add"><button title={say('service.nameSuchAsWeather')} onClick={() => void openSite({ host: null, app: s.name })}><Icon name="network" size={14} /> {say('service.giveWebAddress')}</button></li>
      )}
      {facts?.name && s.ports.map((port) => {
        const safe = facts.addresses.find((a) => a.to === port)
        return safe ? (
          <li key={`safe-${port}`} className="ht-link"><Icon name="lock" size={15} /><button className="url" title={say('service.openBrowser')} disabled={s.pid === null} onClick={() => openPage(safe.url)}>{safe.url}</button><Copy text={safe.url} /></li>
        ) : (
          <li key={`safe-${port}`} className="ht-add"><button disabled={busy.has(port)} title={say('service.secondAddress')} onClick={() => void setHttps(titleOf(s), port, true)}>{busy.has(port) ? <span className="spinner" /> : <Icon name="lock" size={14} />} {s.ports.length > 1 ? say('service.addHttpsFor', { port }) : say('service.addHttps')}</button></li>
        )
      })}
      <OtherWays service={s} />
    </ul>
  )
}

/** Asked for once, since the device has to look at every file for it. */
function Size({ service: s }: { service: Service }) {
  const [size, setSize] = useState<number | null>(null)
  useEffect(() => {
    let current = true
    // Never worth a password. It is only a hint.
    if (s.mine) sizeOf(s).then((n) => current && setSize(n), () => {})
    return () => void (current = false)
  }, [s.name, s.mine])
  return size === null ? null : <small>{say('service.ofFiles', { size: bytes(size) })}</small>
}

/** A short history fills the chart too. It grows to two minutes. */
function rangeOf(times: number[]) {
  const known = (times.at(-1) ?? 0) - (times[0] ?? 0)
  return known <= 30 ? 30 : known <= 60 ? 60 : 120
}

const Use = ({ title, about, value, note, series, times, format, atLeast }: { title: string; about?: string; value: string; note: ReactNode; series: Series[]; times: number[]; format: (n: number) => string; atLeast: number }) => (
  <section className="sm-chart" title={about}>
    <header><h3>{title}</h3><b>{value}</b></header>
    <p>{note}</p>
    <Chart label={title} series={series} times={times} range={rangeOf(times)} height={62} format={format} atLeast={atLeast} />
  </section>
)
const NoNetwork = () => <section className="sm-chart"><header><h3>{say('service.network')}</h3><b>–</b></header><p>{say('service.deviceCantCountOne')}</p></section>
const Key = ({ tone, dash = false, children }: { tone: Tone; dash?: boolean; children: ReactNode }) => <span><i className={`tone${tone}${dash ? ' dash' : ''}`} />{children}</span>
const memoryText = (n: number) => bytes(n, 1024)

function Charts({ samples, on }: { samples: Sample[]; on: boolean }) {
  const total = useApp((s) => s.info!.memory?.total)
  const last = samples.at(-1)
  const times = samples.map((s) => s.at)
  const one = (name: string, of: (s: Sample) => number): Series[] => [{ name, tone: 1, values: samples.map(of) }]
  const two = (a: string, ofA: (s: Sample) => number, b: string, ofB: (s: Sample) => number): Series[] => [{ name: a, tone: 1, values: samples.map(ofA) }, { name: b, tone: 2, values: samples.map(ofB) }]
  const card = (title: string, value: string | null, note: ReactNode, series: Series[], format: (n: number) => string, atLeast: number) =>
    <Use title={title} value={on ? (value ?? '…') : '–'} note={on && last ? note : on ? say('service.collecting') : say('service.doesNotRun')} series={series} times={times} format={format} atLeast={atLeast} />
  return (
    <div className="sm-charts">
      {card('CPU', last ? percent(last.cpu) : null, say('service.oneCore'), one('CPU', (s) => s.cpu), percent, 5)}
      {card(say('service.memory'), last ? memoryText(last.memory) : null, total && last ? say('service.ofTheDevice', { percent: percent((last.memory / total) * 100) }) : '', one(say('service.memory'), (s) => s.memory), memoryText, 1024 ** 2)}
      {!last || last.down !== null ? card(say('service.network'), last ? rate(last.down! + last.up!) : null, last && <><Key tone={1}>{say('service.in', { down: rate(last.down!) })}</Key><Key tone={2}>{say('service.out', { up: rate(last.up!) })}</Key></>, two(say('service.lineIn'), (s) => s.down ?? 0, say('service.lineOut'), (s) => s.up ?? 0), rate, 1000) : <NoNetwork />}
      {card(say('service.disk'), last ? rate(last.read + last.write) : null, last && <><Key tone={1}>{say('service.read', { read: rate(last.read) })}</Key><Key tone={2}>{say('service.write', { write: rate(last.write) })}</Key></>, two(say('service.lineRead'), (s) => s.read, say('service.lineWrite'), (s) => s.write), rate, 1000)}
    </div>
  )
}

interface Line { name: string; tone: Tone; samples: Sample[]; on: boolean }

/** The same for the copies that are chosen, each in its colour. One alone still shows both ways of the network and the disk. */
function CopyCharts({ lines }: { lines: Line[] }) {
  // All were read at the same moments, but one that started again misses some of them.
  const times = [...new Set(lines.flatMap((l) => l.samples.map((s) => s.at)))].sort((a, b) => a - b)
  const byTime = lines.map((l) => new Map(l.samples.map((s) => [s.at, s])))
  const newest = byTime.map((m, i) => (lines[i]!.on ? m.get(times.at(-1)!) : undefined))
  const some = newest.some(Boolean)
  const alone = lines.length === 1
  const wait = lines.some((l) => l.on) ? say('service.collecting') : alone ? say('service.doesNotRun') : say('service.theyDoNotRun')
  const series = (of: (s: Sample) => number, name?: string, dash = false): Series[] =>
    lines.map((l, i) => ({ name: name ?? l.name, tone: l.tone, dash, values: times.map((t) => { const s = byTime[i]!.get(t); return s ? of(s) : null }) }))
  const card = (title: string, of: (s: Sample) => number, format: (n: number) => string, atLeast: number, ways?: [string, (s: Sample) => number][]) => {
    const both = alone && ways
    const mine = newest[0]
    return (
      <Use title={title} about={ways && !alone ? say('service.andTogether', { ways: ways[0]![0], ways2: ways[1]![0] }) : undefined} value={some ? format(newest.reduce((n, s) => n + (s ? of(s) : 0), 0)) : '–'} times={times} format={format} atLeast={atLeast}
        series={both ? ways.flatMap(([name, way], i) => series(way, name, i === 1)) : series(of)}
        note={!some ? wait : both ? ways.map(([name, way], i) => <Key key={name} tone={lines[0]!.tone} dash={i === 1}>{format(way(mine!))} {name}</Key>)
          : alone ? lines[0]!.name : newest.map((s, i) => <Key key={lines[i]!.name} tone={lines[i]!.tone}>{s ? format(of(s)) : '–'}</Key>)} />
    )
  }
  const counted = lines.every((l) => l.samples.every((s) => s.down !== null))
  return (
    <div className="sm-charts">
      {card('CPU', (s) => s.cpu, percent, 5)}
      {card(say('service.memory'), (s) => s.memory, memoryText, 1024 ** 2)}
      {counted ? card(say('service.network'), (s) => s.down! + s.up!, rate, 1000, [[say('service.lineIn'), (s) => s.down!], [say('service.lineOut'), (s) => s.up!]]) : <NoNetwork />}
      {card(say('service.disk'), (s) => s.read + s.write, rate, 1000, [[say('service.lineRead'), (s) => s.read], [say('service.lineWrite'), (s) => s.write]])}
    </div>
  )
}

function Settings({ service: s }: { service: Service }) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [before, setBefore] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let current = true
    setupOf(s).then(({ config, balance }) => { if (current) { const d = draftOf(config, balance); setDraft(d); setBefore(JSON.stringify(d)) } }, (e: unknown) => current && setProblem(String((e as { message?: string }).message ?? e)))
    return () => void (current = false)
    // Read once. A new list every two seconds must not undo what you type.
  }, [s.name, s.mine])
  if (!draft) return problem ? <p className="sm-strip bad"><Icon name="warning" size={16} /><span>{problem}</span></p> : <div className="reading"><span className="spinner" /> {say('service.readingSettings')}</div>
  async function save(restart: boolean) {
    const config = configOf(draft!)
    if (typeof config === 'string') return setProblem(config)
    setBusy(true)
    // Saved for later, a port may still be in use now.
    const refused = (restart && (await portTrouble(config))) || (await saveChanges(s, config, restart, { times: draft!.times, balance: draft!.balance }))
    setProblem(refused)
    if (!refused) {
      // New copies have their ports now.
      const { config: now, balance } = await setupOf(s)
      const d = draftOf(now, balance)
      setDraft(d)
      setBefore(JSON.stringify(d))
    }
    setBusy(false)
  }
  const same = JSON.stringify(draft) === before
  // A new name, more copies or another way in need no new start.
  const [old, now] = [configOf(JSON.parse(before) as Draft), configOf(draft)]
  const live = !same && typeof old !== 'string' && typeof now !== 'string' && sameRun(old, now)
  return (
    <form className="sm-form" onSubmit={(e) => { e.preventDefault(); void save(!live) }}>
      <Cards draft={draft} set={(part) => { setProblem(null); setDraft({ ...draft, ...part }) }} fixed entries={[]} />
      {(!same || problem) && (
        <footer className="sm-end">
          <p role="alert" className={problem ? 'bad' : ''}>{problem ?? say('service.changedSettings')}</p>
          <button type="button" className="pill" disabled={busy} onClick={() => setDraft(JSON.parse(before))}>{say('service.undo')}</button>
          {!live && <button type="button" className="pill" disabled={busy} onClick={() => void save(false)}>{say('service.saveLater')}</button>}
          <button className="sm-go" disabled={busy}>{busy ? say('service.saving') : live ? say('service.save') : s.pid === null ? say('service.saveStart') : say('service.saveRestart')}</button>
        </footer>
      )}
    </form>
  )
}

/** Files that were chosen for a service that is there already. */
function NewFiles({ service: s }: { service: Service }) {
  const parcel = useServices((x) => x.parcel)!
  const [step, setStep] = useState<{ text: string; part: number | null } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  async function go() {
    setProblem(null)
    setProblem(await replaceFiles(s, parcel, (text, part) => setStep({ text, part })))
    setStep(null)
  }
  return (
    <div className="sm-form">
      <section className="sm-card">
        <h3>{say('service.newVersion', { titleOf: titleOf(s) })}</h3>
        <ParcelView parcel={parcel} runner={s.runner} />
        <p className="hint">{say(s.pid === null ? 'service.oldFilesStart' : 'service.oldFilesStartAgain', { user: s.user })}</p>
        {step && <Sending {...step} />}
      </section>
      <footer className="sm-end">
        <p role="alert" className="bad">{problem}</p>
        {step ? <button className="pill" disabled={step.text !== say('services.uploading')} onClick={stopSending}>{say('service.stop')}</button> : (
          <>
            <button className="pill" onClick={() => useServices.setState({ parcel: null })}>{say('service.cancel')}</button>
            <button className="sm-go" autoFocus onClick={() => void go()}>{say(s.pid === null ? 'service.uploadStart' : 'service.uploadRestart')}</button>
          </>
        )}
      </footer>
    </div>
  )
}
