/** What Linux runs by itself, and the log of the whole system. */
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { backend, toSshError } from '../../src/backend'
import { bytes, deviceTime, span } from '../../src/format'
import { changeJournal, changeUnit, deviceNow, exportLog, followJournal, readAllUnits, readFacts, useManager } from '../../src/manager'
import { ALL_LOGS, heights, type LogFilter, type LogLine, type Severity } from '../../src/probe/journal'
import { knownFor, type Unit } from '../../src/probe/units'
import { usePageVisible, useSeldom } from '../../src/pace'
import { useApp } from '../../src/store'
import { Icon } from '../../src/ui/icons'
import { open } from './nav'
import { Badge, Bar, Chips, Empty, Facts, FormSheet, Group, IconButton, Next, Row, Scroll, Sheet, showActions, Spinner, SwitchRow } from './parts'
import { useReading } from './Refresh'

type View = 'running' | 'failed' | 'added' | 'off' | 'all'
const VIEWS: { value: View; name: string; of: (u: Unit) => boolean }[] = [
  { value: 'running', name: 'Running', of: (u) => u.state === 'running' || u.state === 'starting' }, { value: 'failed', name: 'Failed', of: (u) => u.state === 'failed' },
  { value: 'added', name: 'Added by you', of: (u) => u.added }, { value: 'off', name: 'Not running', of: (u) => u.state === 'stopped' || u.state === 'done' }, { value: 'all', name: 'All', of: () => true },
]
const WORD: Record<Unit['state'], string> = { running: 'Runs', done: 'Did its work', starting: 'Changing…', failed: 'Failed', stopped: 'Stopped' }
const DOT: Record<Unit['state'], string> = { running: 'is-running', done: 'is-stopped', starting: 'is-waiting', failed: 'is-failed', stopped: 'is-stopped' }

export function UnitsPage() {
  const { units, problem } = useManager()
  const [view, setView] = useState<View>('running')
  const [words, setWords] = useState('')
  const pace = useReading('units', readAllUnits)
  const find = words.trim().toLowerCase()
  const shown = useMemo(() => (units ?? []).filter((u) => (find ? `${u.name} ${u.title} ${knownFor(u.name)?.is ?? ''}`.toLowerCase().includes(find) : VIEWS.find((v) => v.value === view)!.of(u))), [units, view, find])
  const count = (v: (typeof VIEWS)[number]) => units?.filter(v.of).length ?? 0
  const failed = count(VIEWS[1]!)
  return (
    <>
      <Bar title="System services"><IconButton icon="log" label="Log of the system" onClick={() => open({ is: 'logs', unit: '' })} /></Bar>
      <Scroll onRefresh={readAllUnits}>
        {pace}
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!units ? !problem && <Spinner text="Reading what runs in the background…" /> : (
          <>
            <p className={failed ? 'verdict bad' : 'verdict'}><b>{failed ? `${failed} failed` : 'The system is healthy'}</b><span>{count(VIEWS[0]!)} services run in the background</span></p>
            <label className="search-box"><input type="search" placeholder="Search services" value={words} autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" onChange={(e) => setWords(e.target.value)} /></label>
            {!find && <div className="after-search"><Chips turns label="Which services" value={view} onChange={setView} options={VIEWS.map((v) => ({ value: v.value, name: `${v.name} ${count(v)}` }))} /></div>}
            {shown.length > 0 ? (
              <div className={find ? 'card list after-search' : 'card list'}>{shown.map((u) => (
                <Row key={u.id} lead={<i className={`dot ${DOT[u.state]}`} />} title={u.name} note={knownFor(u.name)?.is ?? u.title} end={<small>{u.memory ? bytes(u.memory, 1024) : u.state === 'running' ? '' : WORD[u.state]}</small>} onClick={() => open({ is: 'unit', name: u.id })} />
              ))}</div>
            ) : <Empty icon={view === 'failed' && !find ? 'check' : 'search'} title={find ? 'No service matches' : view === 'failed' ? 'Nothing failed' : 'Nothing here'} />}
          </>
        )}
      </Scroll>
    </>
  )
}

export function UnitPage({ id }: { id: string }) {
  const u = useManager((s) => s.units?.find((x) => x.id === id))
  const busy = useManager((s) => s.busy.has(id))
  const [file, setFile] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useSeldom('units', readAllUnits, usePageVisible())
  useEffect(() => {
    let mine = true
    backend.tool({ id: useApp.getState().device!.id, as: null }, 'unit-file', [id]).then((t) => mine && setFile(t), (e) => mine && setProblem(toSshError(e).message))
    return () => void (mine = false)
  }, [id])
  const title = id.replace(/\.service$/, '')
  if (!u) return <><Bar title={title} /><Spinner text="Reading the service…" /></>
  const known = knownFor(u.name)
  const on = u.state === 'running' || u.state === 'starting'
  return (
    <>
      <Bar title={title} note={<><i className={`dot ${DOT[u.state]}`} />{WORD[u.state]}{u.since !== null && ` ${u.state === 'running' ? 'for' : 'since'} ${span(deviceNow() - u.since)}`}</>} />
      <Scroll onRefresh={readAllUnits}>
        {u.why && <p className="problem">{u.why}.</p>}
        <p className="lead">{known?.is ?? u.title}.{known?.loss && <small>Without it: {known.loss}</small>}</p>
        <div className="card list">
          <SwitchRow lead={<Badge icon="power" tint="green" />} title="Starts with the Pi" note={u.boot === 'fixed' ? 'The system decides when it starts' : u.boot === 'blocked' ? "Somebody blocked it, so it can't start" : undefined} on={u.boot === 'on'} disabled={busy || u.boot === 'fixed' || u.boot === 'blocked'} onChange={(to) => void changeUnit(u, to ? 'on' : 'off')} />
          <Row lead={<Badge icon="log" tint="slate" />} title="Its log" end={<Next />} onClick={() => open({ is: 'logs', unit: u.id })} />
          {u.added && u.file && <Row lead={<Badge icon="edit" tint="amber" />} title="Edit its file" note={u.file} end={<Next />} onClick={() => open({ is: 'editor', path: u.file!, as: 'root' })} />}
          {on && u.pid && <Row lead={<Badge icon="close" tint="brick" />} title="Force it to quit" bad onClick={busy ? undefined : () => void changeUnit(u, 'kill')} />}
        </div>
        <Group title="Details"><Facts facts={[['Name', u.title], ['Runs as', u.user], ['Memory', u.memory !== null && bytes(u.memory, 1024)], ['Process', u.pid && String(u.pid)], ['Restarts', u.restarts > 0 && String(u.restarts)], ['Started by', u.startedBy], ['File', u.file, true]]} /></Group>
        <Group title="Its file">{file !== null ? <pre className="shown-text">{file}</pre> : problem ? <p className="problem">{problem}</p> : <Spinner />}</Group>
      </Scroll>
      <footer className="thumb two">
        {on ? <><button className="soft" disabled={busy} onClick={() => void changeUnit(u, 'stop')}><Icon name="stop" size={22} />Stop</button><button className="strong" disabled={busy} onClick={() => void changeUnit(u, 'restart')}>{busy ? <i className="spinner" /> : <Icon name="refresh" size={22} />}Restart</button></>
          : <button className="strong" disabled={busy || u.boot === 'blocked'} onClick={() => void changeUnit(u, 'start')}>{busy ? <i className="spinner" /> : <Icon name="play" size={22} />}Start</button>}
      </footer>
    </>
  )
}

// ---- the log of the system

const MOST = 2000
const LEAST: { value: Severity; name: string }[] = [{ value: 'debug', name: 'All' }, { value: 'info', name: 'No chatter' }, { value: 'warn', name: 'Warnings' }, { value: 'bad', name: 'Errors' }]
const TIMES = [['', 'Any time'], ['-1h', 'Last hour'], ['-6h', 'Last 6 hours'], ['-24h', 'Last 24 hours'], ['today', 'Today'], ['yesterday', 'Since yesterday']] as const
const short = (unit: string) => unit.replace(/\.service$/, '')

export function LogsPage({ unit }: { unit: string }) {
  const { facts, problem: noFacts } = useManager()
  const { clock, host } = useApp((s) => s.info!)
  const [filter, setFilter] = useState<LogFilter>({ ...ALL_LOGS, unit })
  const [words, setWords] = useState('')
  const [live, setLive] = useState(true)
  const [lines, setLines] = useState<LogLine[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [following, setFollowing] = useState(true)
  const [sheet, setSheet] = useState<'filter' | 'who' | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const change = (part: Partial<LogFilter>) => setFilter((f) => ({ ...f, ...part }))

  useEffect(() => void readFacts(), [])
  // The device does the search, so it waits until you stop typing.
  useEffect(() => {
    const timer = setTimeout(() => setFilter((f) => (f.words === words ? f : { ...f, words })), 400)
    return () => clearTimeout(timer)
  }, [words])
  // An older start gets no new lines.
  const past = filter.boot !== '0' && filter.boot !== ''
  const ready = facts !== null || noFacts !== null
  useEffect(() => {
    if (!ready) return
    setLines(null)
    setProblem(null)
    setFollowing(true)
    const quiet = setTimeout(() => setLines((old) => old ?? []), 3000)
    const stop = followJournal(filter, live && !past, (more, fresh) => setLines((old) => [...(fresh ? [] : (old ?? [])), ...more].slice(-MOST)), (text) => { setProblem(text); setLines((old) => old ?? []) })
    return () => { clearTimeout(quiet); stop() }
  }, [filter, live, past, ready])
  useLayoutEffect(() => { if (following && box.current) box.current.scrollTop = box.current.scrollHeight }, [lines, following])

  const slow = useDeferredValue(lines)
  const bars = useMemo(() => heights(slow ?? [], 48), [slow])
  const tallest = Math.max(1, ...bars.map((b) => b.all))
  const jump = (part: number) => {
    if (!lines?.length || !box.current) return
    const at = lines[0]!.at + part * (lines.at(-1)!.at - lines[0]!.at)
    setFollowing(false)
    box.current.children[Math.max(0, lines.findIndex((l) => l.at >= at))]?.scrollIntoView({ block: 'center' })
  }
  const more = () => showActions({ title: 'Log', note: facts ? `${facts.bytes === null ? 'Logs' : `Logs take ${bytes(facts.bytes, 1024)}`}, ${facts.kept ? 'and outlast a restart' : 'and go with each restart'}` : undefined, items: [
    { label: 'Save what you see', icon: 'download', note: 'To Downloads', disabled: !lines?.length, run: () => void exportLog(`${host} log${filter.unit ? ` ${short(filter.unit)}` : ''}.txt`, lines ?? []) },
    { label: live ? 'Pause' : 'Go on', icon: live ? 'pause' : 'play', disabled: past, run: () => setLive(!live) },
    null,
    { label: facts?.kept ? 'Forget logs at each restart' : 'Keep logs after a restart', icon: 'refresh', run: () => void changeJournal(facts?.kept ? 'forget' : 'keep') },
    ...['100M', '10M'].map((s) => ({ label: `Keep only the newest ${s.replace('M', ' MB')}`, icon: 'trash' as const, bad: true, disabled: !facts?.bytes || facts.bytes <= parseInt(s) * 1024 ** 2, run: () => void changeJournal('shrink', s) })),
  ] })
  const set = [filter.least !== 'debug' && LEAST.find((l) => l.value === filter.least)!.name, filter.since && TIMES.find(([v]) => v === filter.since)![1], filter.boot === '' ? 'Every start' : past && 'Older start'].filter(Boolean)
  return (
    <>
      <Bar title={filter.kernel ? 'Log of the kernel' : filter.unit ? `Log of ${short(filter.unit)}` : 'Log of the system'} note={past ? 'Past' : live ? <><i className="dot is-running" />Live</> : 'Paused'}><IconButton icon="dots" label="More" onClick={more} /></Bar>
      <div className="chips">
        <button aria-pressed={!!(filter.unit || filter.kernel)} onClick={() => setSheet('who')}><Icon name="gear" size={18} />{filter.kernel ? 'Kernel' : filter.unit ? short(filter.unit) : 'Every service'}</button>
        <button aria-pressed={set.length > 0} onClick={() => setSheet('filter')}><Icon name="search" size={18} />{set.length ? set.join(', ') : 'All lines, any time'}</button>
      </div>
      <section className="log" aria-label="Log of the system">
        <label className="log-search"><Icon name="search" size={18} /><input type="search" enterKeyHint="search" placeholder="Search on the device" value={words} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setWords(e.target.value)} /></label>
        <div className="log-bars" aria-hidden="true" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); jump((e.clientX - r.left) / r.width) }}>{bars.map((b, i) => <i key={i}><u style={{ height: `${b.all ? Math.max(8, (b.all / tallest) * 100) : 3}%` }} /><s style={{ height: `${b.bad ? Math.max(8, (b.bad / tallest) * 100) : 0}%` }} /></i>)}</div>
        <div className="log-lines" ref={box} role="log" aria-live="off" onScroll={(e) => { const b = e.currentTarget; setFollowing(b.scrollHeight - b.scrollTop - b.clientHeight < 30) }}>
          {lines?.map((l) => <p key={l.id} className={l.severity === 'info' ? undefined : l.severity}><time>{deviceTime(l.at, clock, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time><b>{l.from}</b> {l.text}</p>)}
          {problem ? <p className="bad">{problem}</p> : lines === null ? <p className="own">Reading the log…</p> : !lines.length && <p className="own">Nothing matches. New lines show up here.</p>}
        </div>
        {!following && <button className="newest" onClick={() => setFollowing(true)}><span><Icon name="up" size={18} /></span>Newest</button>}
      </section>
      {sheet === 'filter' && (
        <FormSheet title="Which lines" button="Done" onClose={() => setSheet(null)} run={() => null}>
          <div><p className="label">How bad</p><Chips label="How bad" value={filter.least} options={LEAST} onChange={(least) => change({ least })} /></div>
          <div><p className="label">Time</p><Chips label="Time" value={filter.since} options={TIMES.map(([value, name]) => ({ value: value as string, name }))} onChange={(since) => change({ since })} /></div>
          <div><p className="label">Which start of the Pi</p><Chips label="Start" value={filter.boot} options={[{ value: '0', name: 'The last one' }, ...(facts?.boots.filter((b) => b.number !== '0').slice(-6).reverse().map((b) => ({ value: b.number, name: b.from.slice(0, 16) })) ?? []), { value: '', name: 'All' }]} onChange={(boot) => change({ boot })} /></div>
        </FormSheet>
      )}
      {sheet === 'who' && <Who units={facts?.units ?? []} filter={filter} onClose={() => setSheet(null)} onPick={(part) => { change(part); setSheet(null) }} />}
    </>
  )
}

function Who({ units, filter, onClose, onPick }: { units: string[]; filter: LogFilter; onClose: () => void; onPick: (part: Partial<LogFilter>) => void }) {
  const [words, setWords] = useState('')
  const line = (title: string, on: boolean, part: Partial<LogFilter>, note?: string) => <Row key={title} title={title} note={note} end={on && <Icon name="check" size={22} />} onClick={() => onPick(part)} />
  return (
    <Sheet label="Whose log" onClose={onClose}>
      <div className="sheet-form">
        <h2>Whose log</h2>
        <label className="search-box"><input type="search" placeholder="Search" value={words} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setWords(e.target.value)} /></label>
        <div className="card list">
          {!words && line('Every service', !filter.unit && !filter.kernel, { unit: '', kernel: false })}
          {!words && line('Kernel', filter.kernel, { unit: '', kernel: true }, 'Linux itself: USB, disks, power')}
          {units.filter((u) => u.toLowerCase().includes(words.trim().toLowerCase())).slice(0, 80).map((u) => line(short(u), filter.unit === u, { unit: u, kernel: false }))}
        </div>
      </div>
    </Sheet>
  )
}
