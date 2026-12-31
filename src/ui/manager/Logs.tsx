import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { say } from '../../language'
import { bytes, deviceTime } from '../../format'
import { changeJournal, exportLog, followJournal, readFacts, useManager } from '../../manager'
import { ALL_LOGS, heights, type LogFilter, type LogLine, type Severity } from '../../probe/journal'
import { showMenu, useApp } from '../../store'
import { Icon } from '../icons'
import { Choice, useSeen } from '../Monitor'

const MOST = 4000
const LEAST: { value: Severity; name: string }[] = [{ value: 'debug', name: say('logs.all') }, { value: 'info', name: say('logs.noChatter') }, { value: 'warn', name: say('logs.warnings') }, { value: 'bad', name: say('logs.errors') }]
const TIMES = [['', say('logs.anyTime')], ['-1h', say('logs.lastHour')], ['-6h', say('logs.last6Hours')], ['-24h', say('logs.last24Hours')], ['today', say('logs.today')], ['yesterday', say('logs.sinceYesterday')], ['own', say('logs.fromTo')]] as const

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
  const save = () => void exportLog(filter.unit ? say('logs.fileNameOf', { host, unit: filter.unit.replace('.service', '') }) : say('logs.fileName', { host }), lines ?? [])
  const more = (e: MouseEvent) => showMenu(e, [
    { label: facts?.kept ? say('logs.forgetLogsEachRestart') : say('logs.keepLogsAfterRestart'), run: () => void changeJournal(facts?.kept ? 'forget' : 'keep') },
    null,
    ...['100M', '50M', '10M'].map((s) => ({ label: say('logs.keepOnlyNewest', { value: s.replace('M', ' MB') }), disabled: !facts?.bytes || facts.bytes <= parseInt(s) * 1024 ** 2, run: () => void changeJournal('shrink', s) })),
  ])

  return (
    <div className="mg-logs">
      <div className="mg-tools">
        <Choice label={say('logs.howBad')} value={filter.least} options={LEAST} onChange={(least) => change({ least })} />
        <select className="sm-field" aria-label={say('logs.whichService')} value={filter.unit} onChange={(e) => change({ unit: e.target.value, kernel: false })}>
          <option value="">{say('logs.everyService')}</option>
          {[...new Set([...(filter.unit ? [filter.unit] : []), ...(facts?.units ?? [])])].map((u) => <option key={u} value={u}>{u.replace(/\.service$/, '')}</option>)}
        </select>
        <select className="sm-field" aria-label={say('logs.time')} value={own ? 'own' : filter.since} onChange={(e) => { const v = e.target.value; setOwn(v === 'own'); change({ since: v === 'own' ? '' : v, until: '' }) }}>
          {TIMES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
        <select className="sm-field" aria-label={say('logs.whichStartDevice')} value={filter.boot} onChange={(e) => change({ boot: e.target.value })}>
          <option value="0">{say('logs.sinceLastStart')}</option>
          {facts?.boots.filter((b) => b.number !== '0').map((b) => <option key={b.number} value={b.number}>{say('logs.startOf', { value: b.from.slice(0, 16) })}</option>)}
          <option value="">{say('logs.everyStart')}</option>
        </select>
        <button className="mg-toggle" aria-pressed={filter.kernel} title={say('logs.onlyMessagesLinuxItself')} onClick={() => change({ kernel: !filter.kernel, unit: '' })}><Icon name="cpu" size={14} /> {say('logs.kernel')}</button>
        {own && <span className="mg-span">
          <input className="sm-field" type="datetime-local" aria-label={say('logs.from')} onChange={(e) => change({ since: e.target.value.replace('T', ' ') })} /> {say('logs.to')}
          <input className="sm-field" type="datetime-local" aria-label={say('logs.to2')} onChange={(e) => change({ until: e.target.value.replace('T', ' ') })} />
        </span>}
      </div>
      <section className="sm-log mg-journal" aria-label={say('logs.logSystem')}>
        <header>
          <button className={`mg-live${live && !past ? '' : ' off'}`} disabled={past} aria-pressed={live && !past} title={past ? say('logs.nothingNewComesTime') : live ? say('logs.pause') : say('logs.goOn')} onClick={() => setLive(!live)}><i />{past ? say('logs.past') : live ? say('logs.live') : say('logs.paused')}</button>
          {!following && <button onClick={() => setFollowing(true)}>{say('logs.jumpNewest')}</button>}
          <label><Icon name="search" size={14} /><input type="search" placeholder={say('logs.searchDevice')} value={words} onChange={(e) => setWords(e.target.value)} /></label>
          <button title={say('logs.saveWhatSeeDownloads')} aria-label={say('logs.saveDownloads')} disabled={!lines?.length} onClick={save}><Icon name="upload" size={15} /></button>
        </header>
        <div className="mg-bars" onClick={jump} title={say('logs.clickGoTime')} aria-hidden="true">
          {bars.map((b, i) => <i key={i}><u style={{ transform: `scaleY(${b.all ? Math.max(0.08, b.all / tallest) : 0.03})` }} /><s style={{ transform: `scaleY(${b.bad ? Math.max(0.08, b.bad / tallest) : 0})` }} /></i>)}
        </div>
        <div className="sm-lines" ref={box} tabIndex={0} role="log" aria-live="off" onScroll={(e) => { const b = e.currentTarget; setFollowing(b.scrollHeight - b.scrollTop - b.clientHeight < 30) }}>
          {lines?.map((l, i) => (
            <p key={l.id} className={l.severity === 'info' ? undefined : l.severity}>
              <time title={deviceTime(l.at, clock, { dateStyle: 'full', timeStyle: 'medium' })}>{(i === 0 || day(lines[i - 1]!.at) !== day(l.at)) && <b>{day(l.at)}</b>}{deviceTime(l.at, clock, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
              <button title={l.unit ? say('logs.showOnly', { from: l.from }) : l.from} onClick={() => (l.from === 'kernel' ? change({ kernel: true, unit: '' }) : l.unit?.endsWith('.service') && change({ unit: l.unit, kernel: false }))}>{l.from}</button>
              <span>{l.text}</span>
            </p>
          ))}
          {problem ? <p className="bad"><time /><span>{problem}</span></p> : lines === null ? <p className="own"><time /><span>{say('logs.readingLog')}</span></p> : lines.length === 0 && <p className="own"><time /><span>{say('logs.nothingMatchesNewLines')}</span></p>}
        </div>
      </section>
      <footer className="mg-logfoot">
        <span>{lines ? say('logs.lineCount', { n: lines.length }) : ''}{errors > 0 && <b className="mg-tag bad">{say('logs.errorCount', { n: errors })}</b>}</span>
        {facts && <span title={facts.kept ? say('logs.theyAreDiskOutlast') : say('logs.theyAreMemoryGo')}><Icon name="storage" size={14} /> {facts.bytes === null ? say('logs.logs') : say('logs.logsTake', { bytes: bytes(facts.bytes, 1024) })}, {facts.kept ? say('logs.keptAfterRestart') : say('logs.goneAfterRestart')}</span>}
        <button className="link" onClick={more}>{say('logs.change')}</button>
      </footer>
    </div>
  )
}
