/** What the device wrote down: the newest line on top, by day, and only what somebody wants to see. */
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { count, say } from '../../src/language'
import { bytes, deviceTime } from '../../src/format'
import { changeJournal, deviceNow, exportLog, followJournal, readFacts, useManager } from '../../src/manager'
import { ALL_LOGS, heights, type LogFilter, type LogLine, type Severity } from '../../src/probe/journal'
import { useApp } from '../../src/store'
import { Icon } from '../../src/ui/icons'
import { whileMoving } from './move'
import { usePageVisible } from '../../src/pace'
import { Bar, buzz, Chips, Empty, FormSheet, IconButton, Row, Scroll, Sheet, showActions, Spinner } from './parts'

/** So many lines are kept, and so many of them are drawn at first. */
const MOST = 2000
const STEP = 150
/** Lines that come one after the other are drawn together. */
const PAUSE = 600
const LEAST: { value: Severity; name: string }[] = [{ value: 'debug', name: say('logs.all') }, { value: 'info', name: say('logs.noChatter') }, { value: 'warn', name: say('logs.warnings') }, { value: 'bad', name: say('logs.errors') }]
type Range = 'start' | 'hour' | 'today' | 'yesterday' | 'own' | 'boot'
const RANGES: { value: Range; name: string; part: Partial<LogFilter> }[] = [
  { value: 'start', name: say('logs.sinceStart'), part: { since: '', until: '', boot: '0' } }, { value: 'hour', name: say('logs.lastHour'), part: { since: '-1h', until: '', boot: '' } },
  { value: 'today', name: say('logs.today'), part: { since: 'today', until: '', boot: '' } }, { value: 'yesterday', name: say('logs.sinceYesterday'), part: { since: 'yesterday', until: '', boot: '' } },
]
const short = (unit: string) => unit.replace(/\.service$/, '')
const DAY: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }

export const LogsHome = () => <LogsPage unit="" />

export function LogsPage({ unit }: { unit: string }) {
  const { facts, problem: noFacts } = useManager()
  const { clock, host } = useApp((s) => s.info!)
  const [filter, setFilter] = useState<LogFilter>({ ...ALL_LOGS, unit })
  const [range, setRange] = useState<Range>('start')
  const [words, setWords] = useState<string | null>(null)
  const [live, setLive] = useState(true)
  const [lines, setLines] = useState<LogLine[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [drawn, setDrawn] = useState(STEP)
  const [sheet, setSheet] = useState<'which' | 'who' | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const seen = usePageVisible()
  const change = (part: Partial<LogFilter>) => setFilter((f) => ({ ...f, ...part }))

  useEffect(() => void readFacts(), [])
  // The device does the search, so it waits until you stop typing.
  useEffect(() => {
    const timer = setTimeout(() => setFilter((f) => (f.words === (words ?? '') ? f : { ...f, words: words ?? '' })), 400)
    return () => clearTimeout(timer)
  }, [words])
  // An older start, or a time that has ended, gets no new lines.
  const past = (filter.boot !== '0' && filter.boot !== '') || filter.until !== ''
  const ready = facts !== null || noFacts !== null
  useEffect(() => {
    if (!ready || !seen) return
    setProblem(null)
    let news: LogLine[] = []
    let anew = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const draw = () => {
      timer = undefined
      const [more, fresh] = [news, anew]
      news = []
      anew = false
      setLines((old) => [...(fresh ? [] : (old ?? [])), ...more].slice(-MOST))
    }
    const quiet = setTimeout(() => setLines((old) => old ?? []), 3000)
    const stop = followJournal(filter, live && !past, (more, fresh) => {
      if (fresh) { news = []; anew = true }
      news.push(...more)
      timer ??= setTimeout(draw, fresh ? 0 : PAUSE)
    }, (text) => { setProblem(text); setLines((old) => old ?? []) })
    return () => { clearTimeout(quiet); clearTimeout(timer); stop() }
  }, [filter, live, past, ready, seen])
  useEffect(() => { setLines(null); setDrawn(STEP) }, [filter])

  const slow = useDeferredValue(lines)
  const errors = useMemo(() => slow?.filter((l) => l.severity === 'bad').length ?? 0, [slow])
  const bars = useMemo(() => heights(slow ?? [], 32), [slow])
  const tallest = Math.max(1, ...bars.map((b) => b.all))
  const days = useMemo(() => {
    const all: { day: string; at: number; lines: LogLine[] }[] = []
    for (const l of (slow ?? []).slice(-drawn).reverse()) {
      const day = deviceTime(l.at, clock, DAY)
      if (all.at(-1)?.day === day) all.at(-1)!.lines.push(l)
      else all.push({ day, at: l.at, lines: [l] })
    }
    return all
  }, [slow, drawn, clock])
  const now = deviceNow()
  const [today, before] = [deviceTime(now, clock, DAY), deviceTime(now - 86_400_000, clock, DAY)]
  const hour = (at: number) => deviceTime(at, clock, { hour: '2-digit', minute: '2-digit' })
  const only = (l: LogLine) => { buzz(6); if (l.from === 'kernel') change({ kernel: true, unit: '' }); else if (l.unit?.endsWith('.service')) change({ unit: l.unit, kernel: false }) }
  const latest = useRef(only)
  latest.current = only

  /** Goes to the lines of the time somebody tapped at. */
  const jump = (part: number) => {
    if (!lines?.length) return
    const at = lines[0]!.at + part * (lines.at(-1)!.at - lines[0]!.at)
    const n = Math.max(0, lines.findIndex((l) => l.at >= at))
    const need = lines.length - n + 20
    if (need > drawn) setDrawn(need)
    buzz(6)
    setTimeout(() => {
      const line = list.current?.querySelector(`[data-line="${CSS.escape(lines[n]!.id)}"]`)
      line?.scrollIntoView({ block: 'center' })
      const run = line?.animate([{ background: 'var(--tint)' }, { background: 'transparent' }], { duration: 1400 })
      if (run) void whileMoving([run.finished.then(() => {}, () => {})])
    }, 60)
  }
  const more = () => showActions({ title: say('logView.log'), note: facts ? (facts.bytes === null ? say(facts.kept ? 'logs.keptAfter2' : 'logs.goneAfter2') : say(facts.kept ? 'logs.keptAfter' : 'logs.goneAfter', { size: bytes(facts.bytes, 1024) })) : undefined, items: [
    { label: live ? say('logs.pause') : say('logs.goOn'), icon: live ? 'pause' : 'play', disabled: past, run: () => setLive(!live) },
    { label: say('logs.saveWhatSee'), icon: 'download', note: say('backup.toDownloads'), disabled: !lines?.length, run: () => void exportLog(filter.unit ? say('logs.fileNameOf', { host, unit: short(filter.unit) }) : say('logs.fileName', { host }), lines ?? []) },
    null,
    { label: facts?.kept ? say('logs.forgetLogsEachRestart2') : say('logs.keepLogsAfterRestart'), icon: 'refresh', run: () => void changeJournal(facts?.kept ? 'forget' : 'keep') },
    ...['100M', '50M', '10M'].map((s) => ({ label: say('logs.keepOnlyNewest2', { value: s.replace('M', ' MB') }), icon: 'trash' as const, bad: true, disabled: !facts?.bytes || facts.bytes <= parseInt(s) * 1024 ** 2, run: () => void changeJournal('shrink', s) })),
  ] })
  const boot = range === 'boot' && facts?.boots.find((b) => b.number === filter.boot)
  const counted = lines ? [lines.length >= MOST ? say('logs.linesMore', { count: count(lines.length) }) : say('logs.lineCount', { n: lines.length }), errors && say('logs.errorCount', { n: errors })].filter(Boolean).join(', ') : say('desktop.reading')
  return (
    <>
      {words === null ? (
        <Bar title={unit ? say('logs.logOf', { unit: short(unit) }) : say('logs.logs')} note={<>{live && !past && <i className="dot is-running" />}{!live && !past ? say('logs.linesPaused', { lines: counted }) : counted}</>}>
          <IconButton icon="search" label={say('bar.search')} onClick={() => setWords('')} />
          <IconButton icon="dots" label={say('files.more')} onClick={more} />
        </Bar>
      ) : (
        <header className="bar">
          <IconButton icon="back" label={say('files.stopSearching')} onClick={() => setWords(null)} />
          <input className="bar-search" autoFocus type="search" enterKeyHint="search" placeholder={say('logs.searchDevice')} aria-label={say('logs.searchDevice')} value={words} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setWords(e.target.value)} />
        </header>
      )}
      <Chips label={say('logs.time')} value={range} options={[...RANGES, { value: 'own' as const, name: say('logs.fromTo') }, ...(boot ? [{ value: 'boot' as const, name: say('logs.startOf', { value: boot.from.slice(0, 16) }) }] : [])]} onChange={(to) => { buzz(6); if (to === 'own' || to === 'boot') return setSheet('which'); setRange(to); change(RANGES.find((r) => r.value === to)!.part) }} />
      <Scroll>
        <section className="card log-times" onClick={(e) => { const r = e.currentTarget.firstElementChild!.getBoundingClientRect(); jump(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))) }}>
          <div aria-hidden="true">{bars.map((b, i) => <i key={i}><u style={{ transform: `scaleY(${b.all ? Math.max(0.1, b.all / tallest) : 0.05})` }} /><s style={{ transform: `scaleY(${b.bad ? Math.max(0.1, b.bad / tallest) : 0})` }} /></i>)}</div>
          <p>{lines?.length ? <><span>{hour(lines[0]!.at)}</span><span>{say('logs.tapGoThere')}</span><span>{past ? hour(lines.at(-1)!.at) : 'now'}</span></> : <span>&nbsp;</span>}</p>
        </section>
        <div className="log-only">
          <button type="button" aria-pressed={!!(filter.unit || filter.kernel)} onClick={() => setSheet('who')}><Icon name="gear" size={17} />{filter.kernel ? say('logs.kernel') : filter.unit ? short(filter.unit) : say('logs.everyService')}</button>
          {!unit && (filter.unit || filter.kernel) && <IconButton icon="close" label={say('logs.showEveryService')} onClick={() => change({ unit: '', kernel: false })} />}
          <button type="button" aria-pressed={filter.least !== 'debug'} onClick={() => setSheet('which')}><Icon name="warning" size={17} />{filter.least === 'debug' ? say('logs.allLines') : LEAST.find((l) => l.value === filter.least)!.name}</button>
        </div>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {lines === null ? <Spinner text={say('logs.readingLog')} /> : !lines.length && !problem && <Empty icon="log" title={say('files.nothingMatches')} text={past ? say('logs.tryAnotherTime') : say('logs.newLinesShowUp')} />}
        <div ref={list} role="log" aria-live="off">
          {days.map((d) => (
            <section key={d.day} className="log-day">
              <h2 className="head">{d.day === today ? say('logs.today2', { day: d.day }) : d.day === before ? say('arrange.yesterday') : d.day}</h2>
              <div className="card">{d.lines.map((l) => <Line key={l.id} line={l} hour={hour(l.at)} only={latest} />)}</div>
            </section>
          ))}
        </div>
        {lines && lines.length > drawn && <button type="button" className="soft log-more" onClick={() => setDrawn(drawn + STEP * 2)}>{say('logs.showOlderLines')}</button>}
      </Scroll>
      {sheet === 'which' && <Which filter={filter} range={range} onClose={() => setSheet(null)} onDone={(part, to) => { change(part); setRange(to) }} />}
      {sheet === 'who' && <Who units={facts?.units ?? []} filter={filter} onClose={() => setSheet(null)} onPick={(part) => { change(part); setSheet(null) }} />}
    </>
  )
}

const Line = memo(function Line({ line: l, hour, only }: { line: LogLine; hour: string; only: { current: (line: LogLine) => void } }) {
  return <div data-line={l.id} className={`log-line ${l.severity}`}><time>{hour}</time><div><button type="button" aria-label={say('logs.onlyShow', { from: l.from })} onClick={() => only.current(l)}>{l.from}</button><p>{l.text}</p></div></div>
}, (a, b) => a.line.id === b.line.id && a.hour === b.hour)

const plain = (at: string) => at.replace('T', ' ')
/** How bad, from when to when, or an older start of the device. */
function Which({ filter, range, onClose, onDone }: { filter: LogFilter; range: Range; onClose: () => void; onDone: (part: Partial<LogFilter>, range: Range) => void }) {
  const boots = useManager((s) => s.facts?.boots) ?? []
  const [least, setLeast] = useState(filter.least)
  const [from, setFrom] = useState(range === 'own' ? filter.since.replace(' ', 'T') : '')
  const [to, setTo] = useState(filter.until.replace(' ', 'T'))
  const [boot, setBoot] = useState(range === 'boot' ? filter.boot : null)
  const [all, setAll] = useState(false)
  const older = boots.filter((b) => b.number !== '0').toReversed()
  return (
    <FormSheet title={say('logs.whichLines')} button={say('logs.showThese')} onClose={onClose} run={() => {
      if (from && to && from > to) return say('logs.endBeforeBeginning')
      if (from || to) onDone({ least, since: plain(from), until: plain(to), boot: '' }, 'own')
      else if (boot !== null) onDone({ least, since: '', until: '', boot }, 'boot')
      else onDone(range === 'own' || range === 'boot' ? { least, ...RANGES[0]!.part } : { least }, range === 'own' || range === 'boot' ? 'start' : range)
    }}>
      <div><p className="label">{say('logs.howBad')}</p><Chips label={say('logs.howBad')} value={least} options={LEAST} onChange={(l) => { buzz(6); setLeast(l) }} /></div>
      <div className="log-span">
        <label className="field"><span>{say('logs.from')}</span><input type="datetime-local" value={from} onChange={(e) => { setFrom(e.target.value); setBoot(null) }} /></label>
        <label className="field"><span>{say('logs.to2')}</span><input type="datetime-local" value={to} onChange={(e) => { setTo(e.target.value); setBoot(null) }} /></label>
      </div>
      {(from || to) && <button type="button" className="text-button" onClick={() => { setFrom(''); setTo('') }}>{say('logs.anyTime')}</button>}
      {older.length > 0 && <div><p className="label">{say('logs.olderStartsDevice')}</p><div className="card list" role="radiogroup" aria-label={say('logs.olderStartsDevice')}>
        {older.slice(0, all ? undefined : 3).map((b) => <button key={b.number} type="button" className="row" role="radio" aria-checked={boot === b.number} onClick={() => { buzz(6); setBoot(boot === b.number ? null : b.number); setFrom(''); setTo('') }}><i className="radio" /><span className="row-text"><b>{b.from.slice(0, 16)}</b><small>{say('logs.bootTo', { time: b.to.slice(0, 16) })}</small></span></button>)}
      </div>{older.length > 3 && !all && <button type="button" className="text-button" onClick={() => setAll(true)}>{say('backup.showAll', { n: older.length })}</button>}</div>}
    </FormSheet>
  )
}

function Who({ units, filter, onClose, onPick }: { units: string[]; filter: LogFilter; onClose: () => void; onPick: (part: Partial<LogFilter>) => void }) {
  const [words, setWords] = useState('')
  const line = (title: string, on: boolean, part: Partial<LogFilter>, note?: string) => <Row key={title} title={title} note={note} end={on && <Icon name="check" size={22} />} onClick={() => onPick(part)} />
  return (
    <Sheet label={say('service.whoseLog')} onClose={onClose}>
      <div className="sheet-form">
        <h2>{say('service.whoseLog')}</h2>
        <label className="search-box"><input type="search" placeholder={say('bar.search')} value={words} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setWords(e.target.value)} /></label>
        <div className="card list">
          {!words && line(say('logs.everyService'), !filter.unit && !filter.kernel, { unit: '', kernel: false })}
          {!words && line(say('logs.kernel'), filter.kernel, { unit: '', kernel: true }, say('logs.linuxItselfUsbDisks'))}
          {units.filter((u) => u.toLowerCase().includes(words.trim().toLowerCase())).slice(0, 80).map((u) => line(short(u), filter.unit === u, { unit: u, kernel: false }))}
        </div>
      </div>
    </Sheet>
  )
}
