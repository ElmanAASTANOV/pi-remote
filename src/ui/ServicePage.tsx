import { useEffect, useState, type ReactNode } from 'react'
import { bytes, percent, rate } from '../format'
import { configOf, doorsOf, draftOf, shortSpan, titleOf, type Draft, type Sample, type Service } from '../probe/services'
import { change, chooseFiles, configFor, goTo, openWeb, portTrouble, replaceFiles, saveChanges, sizeOf, stopSending, useServices, webAddress } from '../services'
import { loadHttps, openPage, setHttps, useHttps } from '../https'
import { showMenu, useApp } from '../store'
import { Chart, type Series } from './Chart'
import { Icon } from './icons'
import { Choice } from './Monitor'
import { Cards, ParcelView, Sending } from './ServiceForm'
import { OtherWays, Reach } from './ServiceReach'
import { Controls, LiveLog, menuFor, openFolder, Phase, RUNNERS, RunnerTile } from './ServiceParts'
import { Copy } from './settings/parts'

const NONE: Sample[] = []

/** One service: how it does, what it uses, its log as it is written, and its settings. */
export function ServicePage({ service: s }: { service: Service }) {
  const [tab, setTab] = useState<'now' | 'settings'>('now')
  const { parcel, looking } = useServices()
  const samples = useServices((x) => x.history[s.name]) ?? NONE
  return (
    <div className="sm-page one">
      <header className={`sm-hero is-${s.phase}`}>
        <div className="sm-hero-top">
          <button className="sm-dots" title="All services" aria-label="All services" onClick={() => goTo({ at: 'list' })}><Icon name="back" size={17} /></button>
          <RunnerTile runner={s.runner} size={50} />
          <div>
            <h2>{titleOf(s)}</h2>
            <p><Phase service={s} />{s.uptime_s !== null && <> for {shortSpan(s.uptime_s)}</>} · {RUNNERS[s.runner].name} as {s.user}{s.restarts > 0 && ` · ${s.restarts} ${s.restarts === 1 ? 'restart' : 'restarts'}`}</p>
          </div>
          <Controls service={s} words />
          <button className="sm-dots" title="More" aria-label="More" onClick={(e) => showMenu(e, menuFor(s).slice(-1))}><Icon name="dots" size={17} /></button>
        </div>
        <Addresses service={s} />
      </header>
      {s.message && s.phase !== 'running' && <p className="sm-strip bad"><Icon name="warning" size={16} /><span>{s.message}</span></p>}
      {s.changed && <p className="sm-strip"><Icon name="gear" size={16} /><span>It still runs with the old settings.</span><button onClick={() => void change(s, 'restart')}>Restart now</button></p>}
      {parcel ? <NewFiles service={s} /> : (
        <>
          <div className="sm-bar">
            <Choice label="Show" value={tab} options={[{ value: 'now', name: 'Overview' }, { value: 'settings', name: 'Settings' }]} onChange={setTab} />
            <i />
            <Size service={s} />
            <button className="pill" onClick={() => openFolder(s)}><Icon name="folder" size={15} /> Open folder</button>
            <button className="pill" disabled={looking} onClick={() => void chooseFiles()}><Icon name="upload" size={15} /> {looking ? 'Looking…' : 'Upload new version'}</button>
          </div>
          {tab === 'now' ? <><Charts samples={samples} on={s.pid !== null} /><LiveLog service={s} /></> : <Settings service={s} />}
        </>
      )}
    </div>
  )
}

/** Where to reach it from any computer in the network. */
function Addresses({ service: s }: { service: Service }) {
  const doors = doorsOf(s)
  const { facts, busy } = useHttps()
  // Asked for once per visit to a device.
  useEffect(() => { if (!useHttps.getState().facts) void loadHttps() }, [])
  return (
    <ul className="sm-links">
      {doors.map(({ port, inside }) => {
        const url = webAddress(port)
        return (
          <li key={port}>
            <Icon name="network" size={15} />
            <button className="url" title={s.pid === null ? 'Start the service to open it' : 'Open in the browser'} disabled={s.pid === null} onClick={() => openWeb(port)}>{url}</button>
            <Copy text={url} />
            {inside !== null && <small>goes to port {inside}</small>}
            <Reach port={port} />
          </li>
        )
      })}
      {facts?.name && s.ports.map((port) => {
        const safe = facts.addresses.find((a) => a.to === port)
        return safe ? (
          <li key={`safe-${port}`} className="ht-link"><Icon name="lock" size={15} /><button className="url" title="Open in the browser" disabled={s.pid === null} onClick={() => openPage(safe.url)}>{safe.url}</button><Copy text={safe.url} /></li>
        ) : (
          <li key={`safe-${port}`} className="ht-add"><button disabled={busy.has(port)} title="A second address with https, for your devices in Tailscale" onClick={() => void setHttps(titleOf(s), port, true)}>{busy.has(port) ? <span className="spinner" /> : <Icon name="lock" size={14} />} Add https{s.ports.length > 1 && ` for port ${port}`}</button></li>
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
  return size === null ? null : <small>{bytes(size)} of files</small>
}

function Charts({ samples, on }: { samples: Sample[]; on: boolean }) {
  const total = useApp((s) => s.info!.memory?.total)
  const last = samples.at(-1)
  const times = samples.map((s) => s.at)
  // A short history fills the chart too. It grows to two minutes.
  const known = (times.at(-1) ?? 0) - (times[0] ?? 0)
  const range = known <= 30 ? 30 : known <= 60 ? 60 : 120
  const one = (name: string, of: (s: Sample) => number): Series[] => [{ name, tone: 1, values: samples.map(of) }]
  const two = (a: string, ofA: (s: Sample) => number, b: string, ofB: (s: Sample) => number): Series[] => [{ name: a, tone: 1, values: samples.map(ofA) }, { name: b, tone: 2, values: samples.map(ofB) }]
  const card = (title: string, value: string | null, note: ReactNode, series: Series[], format: (n: number) => string, atLeast: number) => (
    <section className="sm-chart">
      <header><h3>{title}</h3><b>{on ? (value ?? '…') : '–'}</b></header>
      <p>{on && last ? note : on ? 'Collecting…' : 'It does not run'}</p>
      <Chart label={title} series={series} times={times} range={range} height={62} format={format} atLeast={atLeast} />
    </section>
  )
  const key = (tone: 1 | 2, text: string) => <span><i className={`tone${tone}`} />{text}</span>
  const counted = !last || last.down !== null
  return (
    <div className="sm-charts">
      {card('CPU', last ? percent(last.cpu) : null, 'of one core', one('CPU', (s) => s.cpu), percent, 5)}
      {card('Memory', last ? bytes(last.memory, 1024) : null, total && last ? `${percent((last.memory / total) * 100)} of the Pi` : '', one('Memory', (s) => s.memory), (n) => bytes(n, 1024), 1024 ** 2)}
      {counted ? card('Network', last ? rate(last.down! + last.up!) : null, last && <>{key(1, `${rate(last.down!)} in`)}{key(2, `${rate(last.up!)} out`)}</>, two('in', (s) => s.down ?? 0, 'out', (s) => s.up ?? 0), rate, 1000)
        : <section className="sm-chart"><header><h3>Network</h3><b>–</b></header><p>This device can't count it for one service.</p></section>}
      {card('Disk', last ? rate(last.read + last.write) : null, last && <>{key(1, `${rate(last.read)} read`)}{key(2, `${rate(last.write)} written`)}</>, two('read', (s) => s.read, 'written', (s) => s.write), rate, 1000)}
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
    configFor(s).then((c) => { if (current) { setDraft(draftOf(c)); setBefore(JSON.stringify(draftOf(c))) } }, (e: unknown) => current && setProblem(String((e as { message?: string }).message ?? e)))
    return () => void (current = false)
    // Read once. A new list every two seconds must not undo what you type.
  }, [s.name, s.mine])
  if (!draft) return problem ? <p className="sm-strip bad"><Icon name="warning" size={16} /><span>{problem}</span></p> : <div className="reading"><span className="spinner" /> Reading the settings…</div>
  async function save(restart: boolean) {
    const config = configOf(draft!)
    if (typeof config === 'string') return setProblem(config)
    setBusy(true)
    // Saved for later, a port may still be in use now.
    const refused = (restart && (await portTrouble(config))) || (await saveChanges(s, config, restart))
    setProblem(refused)
    if (!refused) setBefore(JSON.stringify(draft))
    setBusy(false)
  }
  const same = JSON.stringify(draft) === before
  const onlyName = !same && JSON.stringify({ ...draft, name: JSON.parse(before).name }) === before
  return (
    <form className="sm-form" onSubmit={(e) => { e.preventDefault(); void save(!onlyName) }}>
      <Cards draft={draft} set={(part) => { setProblem(null); setDraft({ ...draft, ...part }) }} fixed entries={[]} />
      {(!same || problem) && (
        <footer className="sm-end">
          <p role="alert" className={problem ? 'bad' : ''}>{problem ?? 'You changed the settings.'}</p>
          <button type="button" className="pill" disabled={busy} onClick={() => setDraft(JSON.parse(before))}>Undo</button>
          {!onlyName && <button type="button" className="pill" disabled={busy} onClick={() => void save(false)}>Save for later</button>}
          <button className="sm-go" disabled={busy}>{busy ? 'Saving…' : onlyName ? 'Save' : s.pid === null ? 'Save and start' : 'Save and restart'}</button>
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
        <h3>New version of {titleOf(s)}</h3>
        <ParcelView parcel={parcel} runner={s.runner} />
        <p className="hint">Old files with the same name go to the Trash of {s.user}, so you can go back. All others stay. Then the service {s.pid === null ? 'starts' : 'starts again'}.</p>
        {step && <Sending {...step} />}
      </section>
      <footer className="sm-end">
        <p role="alert" className="bad">{problem}</p>
        {step ? <button className="pill" disabled={step.text !== 'Uploading'} onClick={stopSending}>Stop</button> : (
          <>
            <button className="pill" onClick={() => useServices.setState({ parcel: null })}>Cancel</button>
            <button className="sm-go" autoFocus onClick={() => void go()}>Upload and {s.pid === null ? 'start' : 'restart'}</button>
          </>
        )}
      </footer>
    </div>
  )
}
