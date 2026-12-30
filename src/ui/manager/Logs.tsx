import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { bytes, deviceTime } from '../../format'
import { changeJournal, exportLog, followJournal, readFacts, useManager } from '../../manager'
import { ALL_LOGS, heights, type LogFilter, type LogLine, type Severity } from '../../probe/journal'
import { showMenu, useApp } from '../../store'
import { Icon } from '../icons'
import { Choice, useSeen } from '../Monitor'

const MOST = 4000
const LEAST: { value: Severity; name: string }[] = [{ value: 'debug', name: 'All' }, { value: 'info', name: 'No chatter' }, { value: 'warn', name: 'Warnings' }, { value: 'bad', name: 'Errors' }]
const TIMES = [['', 'Any time'], ['-1h', 'Last hour'], ['-6h', 'Last 6 hours'], ['-24h', 'Last 24 hours'], ['today', 'Today'], ['yesterday', 'Since yesterday'], ['own', 'From … to …']] as const

export function Logs() {
  const { facts, logOf, problem: noFacts } = useManager()
  const clock = useApp((s) => s.info!.clock)
  const host = useApp((s) => s.info!.host)
  const [filter, setFilter] = useState<LogFilter>({ ...ALL_LOGS, unit: logOf })
  const [words, setWords] = useState('')
  const [own, setOwn] = useState(false)
  const [live, setLive] = useState(true)
  const [lines, setLines] = useState<LogLine[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [following, setFollowing] = useState(true)
  const box = useRef<HTMLDivElement>(null)
  const seen = useSeen('services')
  const change = (part: Partial<LogFilter>) => setFilter((f) => ({ ...f, ...part }))

  useEffect(() => void readFacts(), [])
  // The device does the search, so it waits until you stop typing.
  useEffect(() => {
    const timer = setTimeout(() => setFilter((f) => (f.words === words ? f : { ...f, words })), 350)
    return () => clearTimeout(timer)
  }, [words])
  // An older start, or a time that has ended, gets no new lines.
  const past = (filter.boot !== '0' && filter.boot !== '') || filter.until !== ''
  const ready = facts !== null || noFacts !== null
  useEffect(() => {
    if (!seen || !ready) return
    setLines(null)
    setProblem(null)
    setFollowing(true)
    const quiet = setTimeout(() => setLines((old) => old ?? []), 3000)
    const stop = followJournal(filter, live && !past, (more, fresh) => setLines((old) => [...(fresh ? [] : (old ?? [])), ...more].slice(-MOST)), (text) => { setProblem(text); setLines((old) => old ?? []) })
    return () => {
      clearTimeout(quiet)
      stop()
    }
  }, [filter, live, past, seen, ready])
  useLayoutEffect(() => {
    if (following && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [lines, following])

  const slow = useDeferredValue(lines)
  const bars = useMemo(() => heights(slow ?? [], 72), [slow])
  const tallest = Math.max(1, ...bars.map((b) => b.all))
  const errors = lines?.filter((l) => l.severity === 'bad').length ?? 0
  const day = (at: number) => deviceTime(at, clock, { day: 'numeric', month: 'short' })
  const jump = (e: MouseEvent<HTMLDivElement>) => {
    if (!lines?.length || !box.current) return
    const r = e.currentTarget.getBoundingClientRect()
    const at = lines[0]!.at + ((e.clientX - r.left) / r.width) * (lines.at(-1)!.at - lines[0]!.at)
    const i = lines.findIndex((l) => l.at >= at)
    setFollowing(false)
    box.current.children[Math.max(0, i)]?.scrollIntoView({ block: 'center' })
  }
  const save = () => void exportLog(`${host} log${filter.unit ? ` ${filter.unit.replace('.service', '')}` : ''}.txt`, lines ?? [])
  const more = (e: MouseEvent) => showMenu(e, [
    { label: facts?.kept ? 'Forget logs at each restart…' : 'Keep logs after a restart', run: () => void changeJournal(facts?.kept ? 'forget' : 'keep') },
    null,
    ...['100M', '50M', '10M'].map((s) => ({ label: `Keep only the newest ${s.replace('M', ' MB')}…`, disabled: !facts?.bytes || facts.bytes <= parseInt(s) * 1024 ** 2, run: () => void changeJournal('shrink', s) })),
  ])

  return (
    <div className="mg-logs">
      <div className="mg-tools">
        <Choice label="How bad" value={filter.least} options={LEAST} onChange={(least) => change({ least })} />
        <select className="sm-field" aria-label="Which service" value={filter.unit} onChange={(e) => change({ unit: e.target.value, kernel: false })}>
          <option value="">Every service</option>
          {[...new Set([...(filter.unit ? [filter.unit] : []), ...(facts?.units ?? [])])].map((u) => <option key={u} value={u}>{u.replace(/\.service$/, '')}</option>)}
        </select>
        <select className="sm-field" aria-label="Time" value={own ? 'own' : filter.since} onChange={(e) => { const v = e.target.value; setOwn(v === 'own'); change({ since: v === 'own' ? '' : v, until: '' }) }}>
          {TIMES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
        <select className="sm-field" aria-label="Which start of the device" value={filter.boot} onChange={(e) => change({ boot: e.target.value })}>
          <option value="0">Since the last start</option>
          {facts?.boots.filter((b) => b.number !== '0').map((b) => <option key={b.number} value={b.number}>Start of {b.from.slice(0, 16)}</option>)}
          <option value="">Every start</option>
        </select>
        <button className="mg-toggle" aria-pressed={filter.kernel} title="Only messages of Linux itself, such as USB, disks and power" onClick={() => change({ kernel: !filter.kernel, unit: '' })}><Icon name="cpu" size={14} /> Kernel</button>
        {own && <span className="mg-span">
          <input className="sm-field" type="datetime-local" aria-label="From" onChange={(e) => change({ since: e.target.value.replace('T', ' ') })} /> to
          <input className="sm-field" type="datetime-local" aria-label="To" onChange={(e) => change({ until: e.target.value.replace('T', ' ') })} />
        </span>}
      </div>
      <section className="sm-log mg-journal" aria-label="Log of the system">
        <header>
          <button className={`mg-live${live && !past ? '' : ' off'}`} disabled={past} aria-pressed={live && !past} title={past ? 'Nothing new comes for this time' : live ? 'Pause' : 'Go on'} onClick={() => setLive(!live)}><i />{past ? 'Past' : live ? 'Live' : 'Paused'}</button>
          {!following && <button onClick={() => setFollowing(true)}>Jump to the newest</button>}
          <label><Icon name="search" size={14} /><input type="search" placeholder="Search on the device" value={words} onChange={(e) => setWords(e.target.value)} /></label>
          <button title="Save what you see to Downloads" aria-label="Save to Downloads" disabled={!lines?.length} onClick={save}><Icon name="upload" size={15} /></button>
        </header>
        <div className="mg-bars" onClick={jump} title="Click to go to this time" aria-hidden="true">
          {bars.map((b, i) => <i key={i}><u style={{ transform: `scaleY(${b.all ? Math.max(0.08, b.all / tallest) : 0.03})` }} /><s style={{ transform: `scaleY(${b.bad ? Math.max(0.08, b.bad / tallest) : 0})` }} /></i>)}
        </div>
        <div className="sm-lines" ref={box} tabIndex={0} role="log" aria-live="off" onScroll={(e) => { const b = e.currentTarget; setFollowing(b.scrollHeight - b.scrollTop - b.clientHeight < 30) }}>
          {lines?.map((l, i) => (
            <p key={l.id} className={l.severity === 'info' ? undefined : l.severity}>
              <time title={deviceTime(l.at, clock, { dateStyle: 'full', timeStyle: 'medium' })}>{(i === 0 || day(lines[i - 1]!.at) !== day(l.at)) && <b>{day(l.at)}</b>}{deviceTime(l.at, clock, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
              <button title={l.unit ? `Show only ${l.from}` : l.from} onClick={() => (l.from === 'kernel' ? change({ kernel: true, unit: '' }) : l.unit?.endsWith('.service') && change({ unit: l.unit, kernel: false }))}>{l.from}</button>
              <span>{l.text}</span>
            </p>
          ))}
          {problem ? <p className="bad"><time /><span>{problem}</span></p> : lines === null ? <p className="own"><time /><span>Reading the log…</span></p> : lines.length === 0 && <p className="own"><time /><span>Nothing matches. New lines show up here.</span></p>}
        </div>
      </section>
      <footer className="mg-logfoot">
        <span>{lines ? `${lines.length} ${lines.length === 1 ? 'line' : 'lines'}` : ''}{errors > 0 && <b className="mg-tag bad">{errors} {errors === 1 ? 'error' : 'errors'}</b>}</span>
        {facts && <span title={facts.kept ? 'They are on the disk and outlast a restart.' : 'They are in memory and go with each restart.'}><Icon name="storage" size={14} /> {facts.bytes === null ? 'Logs' : `Logs take ${bytes(facts.bytes, 1024)}`}, {facts.kept ? 'kept after a restart' : 'gone after a restart'}</span>}
        <button className="link" onClick={more}>Change…</button>
      </footer>
    </div>
  )
}
