/** Your apps on the device, kept running by Stoker. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { bytes, percent, rate } from '../../src/format'
import { useMonitor } from '../../src/monitor'
import { doorsOf, phaseText, shortSpan, titleOf, type Sample, type Service } from '../../src/probe/services'
import { askToRemoveStoker, change, followLog, installStoker, leaveServices, openServices, openWeb, useServices, webAddress } from '../../src/services'
import { useApp } from '../../src/store'
import { Chart, Legend, Spark, type Series } from '../../src/ui/Chart'
import { Icon, type IconName } from '../../src/ui/icons'
import { CODES, kindOf } from '../../src/ui/LogView'
import { askToDeleteService } from './careful'
import { back, open } from './nav'
import { Badge, Bar, buzz, Chips, copy, Empty, IconButton, Restarting, Scroll, showActions, Spinner } from './parts'
import { RefreshBar } from './Refresh'

const isOn = (s: Service) => s.pid !== null || s.phase === 'waiting'
const NONE: Sample[] = []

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

export function ServicesHome() {
  useList()
  const { stoker, list, problem, doing } = useServices()
  const away = useApp((s) => !!s.away)
  const more = () => showActions({ title: 'Service Manager', note: stoker?.version ? `Stoker ${stoker.version}` : undefined, items: [
    ...(stoker?.old ? [{ label: `Update Stoker to ${stoker.newest}`, icon: 'upload' as const, run: () => void installStoker() }] : []),
    { label: 'Remove Stoker', icon: 'trash', bad: true, run: askToRemoveStoker },
  ] })
  const ready = stoker?.version && stoker.running && !stoker.problem
  return (
    <>
      <Bar root title="Services">{ready && <IconButton icon="dots" label="More" onClick={more} />}</Bar>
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
const openServicesOnce = () => Promise.race([openServices(), new Promise((done) => setTimeout(done, 900))])

function Setup({ stopped, busy, problem }: { stopped: boolean; busy: boolean; problem: string | null }) {
  const host = useApp((s) => s.info!.host)
  return (
    <Empty icon="heart" title={stopped ? 'Stoker is not running' : `Keep your apps running on ${host}`} text={stopped ? 'It is on the device, but somebody stopped it. None of its services run.' : 'This needs Stoker, a small program on your device. It takes about 1 MB of disk and 1 MB of memory. You can remove it here at any time.'}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button className="strong wide" disabled={busy} onClick={() => void installStoker()}>{busy ? <Spinner text="One moment…" /> : stopped ? 'Start Stoker' : 'Install Stoker'}</button>
    </Empty>
  )
}

function List() {
  const { list, history } = useServices()
  const { services, broken } = list!
  const bad = services.filter((s) => s.phase === 'failed' || (s.phase === 'waiting' && s.retry_in_s !== null))
  const on = services.filter((s) => s.phase === 'running')
  const last = (s: Service) => history[s.name]?.at(-1)
  const sum = (of: (s: Sample) => number) => services.reduce((all, s) => all + (last(s) ? of(last(s)!) : 0), 0)
  if (!services.length) return <Empty icon="program" title="Ready for your first app" text="Tap New to send an app from your phone. A larger one is easier to send from the desktop app." />
  return (
    <>
      <p className={bad.length ? 'verdict bad' : 'verdict'}>
        <b>{bad.length ? `${bad.length} ${bad.length === 1 ? 'needs' : 'need'} a look` : on.length === services.length ? 'All run' : `${on.length} of ${services.length} run`}</b>
        <span>{percent(sum((s) => s.cpu))} CPU, {bytes(sum((s) => s.memory), 1024)} memory</span>
      </p>
      <RefreshBar />
      <ul className="services">
        {services.toSorted((a, b) => Number(bad.includes(b)) - Number(bad.includes(a)) || titleOf(a).localeCompare(titleOf(b))).map((s) => <Card key={s.name} service={s} samples={history[s.name] ?? NONE} />)}
      </ul>
      {broken.map(([file, why]) => <p key={file} className="problem">{file} can't be used: {why}</p>)}
    </>
  )
}

function Card({ service: s, samples }: { service: Service; samples: Sample[] }) {
  const last = samples.at(-1)
  const busy = useServices((x) => x.busy.has(s.name))
  const doors = doorsOf(s)
  return (
    <li className={`service is-${s.phase}`}>
      <button className="service-open" onClick={() => open({ is: 'service', name: s.name })}>
        <Badge icon={s.runner === 'node' ? 'node' : 'program'} tint={s.runner === 'node' ? 'green' : 'amber'} />
        <span className="row-text"><b>{titleOf(s)}</b><small><i className={`dot is-${s.phase}`} />{phaseText(s)}{s.uptime_s !== null && ` for ${shortSpan(s.uptime_s)}`}</small></span>
      </button>
      <button className="service-power" disabled={busy} aria-label={`${isOn(s) ? 'Stop' : 'Start'} ${titleOf(s)}`} onClick={() => { buzz(); void change(s, isOn(s) ? 'stop' : 'start') }}>{busy ? <i className="spinner" /> : <Icon name={isOn(s) ? 'stop' : 'play'} size={28} />}</button>
      {isOn(s) && s.pid !== null ? (
        <div className="service-use">
          <span><small>CPU</small><b>{last ? percent(last.cpu) : '…'}</b><Spark values={samples.slice(-40).map((x) => x.cpu)} max={Math.max(5, ...samples.slice(-40).map((x) => x.cpu)) * 1.15} width={64} height={22} /></span>
          <span><small>Memory</small><b>{last ? bytes(last.memory, 1024) : '…'}</b></span>
          {doors[0] && <span><small>Port</small><b>{doors.map((d) => d.port).join(', ')}</b></span>}
        </div>
      ) : s.message && <p className="service-why">{s.message}</p>}
    </li>
  )
}

type Look = 'log' | 'use' | 'facts'
export function ServicePage({ name }: { name: string }) {
  const [look, setLook] = useState<Look>('log')
  useList(look === 'use')
  const { list, history, busy, problem } = useServices()
  const s = list?.services.find((x) => x.name === name)
  // Deleted, here or elsewhere: there is nothing to show any more.
  useEffect(() => { if (list && !s) back() }, [list, s])
  if (!s) return <><Bar title={name} />{problem ? <p className="problem">{problem}</p> : <Spinner text="Reading the service…" />}</>
  const waits = busy.has(s.name)
  const on = isOn(s)
  const act = (what: 'start' | 'stop' | 'restart', icon: IconName, word: string, strong = false) => (
    <button className={strong ? 'strong' : 'soft'} disabled={waits} onClick={() => { buzz(); void change(s, what) }}>{waits && strong ? <i className="spinner" /> : <Icon name={icon} size={22} />}{word}</button>
  )
  return (
    <>
      <Bar title={titleOf(s)} note={<><i className={`dot is-${s.phase}`} />{phaseText(s)}{s.uptime_s !== null && ` for ${shortSpan(s.uptime_s)}`}</>}>
        <IconButton icon="dots" label="More" onClick={() => showActions({ title: titleOf(s), note: s.dir, items: [
          { label: 'Settings', icon: 'gear', note: 'Name, ports, variables', run: () => open({ is: 'service-settings', name: s.name }) },
          { label: 'New version', icon: 'upload', note: 'Send new files from this phone', run: () => open({ is: 'new-version', name: s.name }) },
          { label: 'Open its folder', icon: 'folder', run: () => open({ is: 'folder', path: s.dir, as: s.user === useApp.getState().info!.user ? null : s.user }, 'files') },
          null,
          { label: 'Delete the service', icon: 'trash', bad: true, run: () => askToDeleteService(s) },
        ] })} />
      </Bar>
      <div className="service-head">
        {s.message && s.phase !== 'running' && <p className="problem">{s.message}</p>}
        {doorsOf(s).map(({ port, inside }) => {
          const url = webAddress(port)
          return (
            <div key={port} className="address">
              <button disabled={s.pid === null} onClick={() => openWeb(port)}><Icon name="network" size={20} /><span className="row-text"><b>{url.replace('http://', '')}</b>{inside !== null && <small>goes to port {inside}</small>}</span></button>
              <IconButton icon="copy" label={`Copy ${url}`} onClick={() => copy(url, 'Address copied')} />
            </div>
          )
        })}
        <Chips label="Show" value={look} onChange={setLook} options={[{ value: 'log', name: 'Log', icon: 'log' }, { value: 'use', name: 'Usage', icon: 'gauge' }, { value: 'facts', name: 'Details', icon: 'list' }]} />
      </div>
      {look === 'log' ? <Log service={s} /> : <Scroll>{look === 'use' ? <><RefreshBar /><Usage samples={history[s.name] ?? NONE} on={s.pid !== null} /></> : <Facts service={s} />}</Scroll>}
      <footer className="thumb two">{on ? <>{act('stop', 'stop', 'Stop')}{act('restart', 'refresh', 'Restart', true)}</> : act('start', 'play', 'Start', true)}</footer>
    </>
  )
}

function Facts({ service: s }: { service: Service }) {
  const facts: [string, string][] = [
    ['Runs as', s.user], ['Kind', s.runner === 'node' ? 'Node app' : 'Program'], ['Starts with the device', s.autostart ? 'Yes' : 'No'], ['Restarts since', String(s.restarts)],
    ['Folder', s.dir], ...(s.pid ? [['Process', String(s.pid)] as [string, string]] : []),
  ]
  return <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
}

function Usage({ samples, on }: { samples: Sample[]; on: boolean }) {
  const last = samples.at(-1)
  const times = samples.map((x) => x.at)
  const known = (times.at(-1) ?? 0) - (times[0] ?? 0)
  const range = known <= 30 ? 30 : known <= 60 ? 60 : 120
  if (!on) return <Empty icon="gauge" title="It does not run" text="Start it to see what it uses." />
  const card = (title: string, value: string, series: Series[], format: (n: number) => string, atLeast: number) => (
    <section className="card chart-card"><div className="card-head"><h2>{title}</h2><b>{value}</b></div>
      {series.length > 1 && <Legend items={series.map((x) => ({ name: x.name, tone: x.tone, value: format(x.values.at(-1) ?? 0) }))} />}
      <Chart label={title} series={series} times={times} range={range} height={120} format={format} atLeast={atLeast} />
    </section>
  )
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
