/** What the device wrote down: the newest line on top, by day, and only what somebody wants to see. */
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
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
const LEAST: { value: Severity; name: string }[] = [{ value: 'debug', name: 'All' }, { value: 'info', name: 'No chatter' }, { value: 'warn', name: 'Warnings' }, { value: 'bad', name: 'Errors' }]
type Range = 'start' | 'hour' | 'today' | 'yesterday' | 'own' | 'boot'
const RANGES: { value: Range; name: string; part: Partial<LogFilter> }[] = [
  { value: 'start', name: 'Since the start', part: { since: '', until: '', boot: '0' } }, { value: 'hour', name: 'Last hour', part: { since: '-1h', until: '', boot: '' } },
  { value: 'today', name: 'Today', part: { since: 'today', until: '', boot: '' } }, { value: 'yesterday', name: 'Since yesterday', part: { since: 'yesterday', until: '', boot: '' } },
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
  const more = () => showActions({ title: 'Log', note: facts ? `${facts.bytes === null ? 'Logs' : `Logs take ${bytes(facts.bytes, 1024)}`}, ${facts.kept ? 'and outlast a restart' : 'and go with each restart'}` : undefined, items: [
    { label: live ? 'Pause' : 'Go on', icon: live ? 'pause' : 'play', disabled: past, run: () => setLive(!live) },
    { label: 'Save what you see', icon: 'download', note: 'To Downloads', disabled: !lines?.length, run: () => void exportLog(`${host} log${filter.unit ? ` ${short(filter.unit)}` : ''}.txt`, lines ?? []) },
    null,
    { label: facts?.kept ? 'Forget logs at each restart' : 'Keep logs after a restart', icon: 'refresh', run: () => void changeJournal(facts?.kept ? 'forget' : 'keep') },
    ...['100M', '50M', '10M'].map((s) => ({ label: `Keep only the newest ${s.replace('M', ' MB')}`, icon: 'trash' as const, bad: true, disabled: !facts?.bytes || facts.bytes <= parseInt(s) * 1024 ** 2, run: () => void changeJournal('shrink', s) })),
  ] })
  const boot = range === 'boot' && facts?.boots.find((b) => b.number === filter.boot)
  const count = lines ? `${lines.length.toLocaleString('en')}${lines.length >= MOST ? '+' : ''} ${lines.length === 1 ? 'line' : 'lines'}${errors ? `, ${errors} ${errors === 1 ? 'error' : 'errors'}` : ''}` : 'Reading…'
  return (
    <>
      {words === null ? (
        <Bar title={unit ? `Log of ${short(unit)}` : 'Logs'} note={<>{live && !past && <i className="dot is-running" />}{count}{!live && !past ? ', paused' : ''}</>}>
          <IconButton icon="search" label="Search" onClick={() => setWords('')} />
          <IconButton icon="dots" label="More" onClick={more} />
        </Bar>
      ) : (
        <header className="bar">
          <IconButton icon="back" label="Stop searching" onClick={() => setWords(null)} />
          <input className="bar-search" autoFocus type="search" enterKeyHint="search" placeholder="Search on the device" aria-label="Search on the device" value={words} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setWords(e.target.value)} />
        </header>
      )}
      <Chips label="Time" value={range} options={[...RANGES, { value: 'own' as const, name: 'From … to …' }, ...(boot ? [{ value: 'boot' as const, name: `Start of ${boot.from.slice(0, 16)}` }] : [])]} onChange={(to) => { buzz(6); if (to === 'own' || to === 'boot') return setSheet('which'); setRange(to); change(RANGES.find((r) => r.value === to)!.part) }} />
      <Scroll>
        <section className="card log-times" onClick={(e) => { const r = e.currentTarget.firstElementChild!.getBoundingClientRect(); jump(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))) }}>
          <div aria-hidden="true">{bars.map((b, i) => <i key={i}><u style={{ transform: `scaleY(${b.all ? Math.max(0.1, b.all / tallest) : 0.05})` }} /><s style={{ transform: `scaleY(${b.bad ? Math.max(0.1, b.bad / tallest) : 0})` }} /></i>)}</div>
          <p>{lines?.length ? <><span>{hour(lines[0]!.at)}</span><span>Tap to go there</span><span>{past ? hour(lines.at(-1)!.at) : 'now'}</span></> : <span>&nbsp;</span>}</p>
        </section>
        <div className="log-only">
          <button type="button" aria-pressed={!!(filter.unit || filter.kernel)} onClick={() => setSheet('who')}><Icon name="gear" size={17} />{filter.kernel ? 'Kernel' : filter.unit ? short(filter.unit) : 'Every service'}</button>
          {!unit && (filter.unit || filter.kernel) && <IconButton icon="close" label="Show every service" onClick={() => change({ unit: '', kernel: false })} />}
          <button type="button" aria-pressed={filter.least !== 'debug'} onClick={() => setSheet('which')}><Icon name="warning" size={17} />{filter.least === 'debug' ? 'All lines' : LEAST.find((l) => l.value === filter.least)!.name}</button>
        </div>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {lines === null ? <Spinner text="Reading the log…" /> : !lines.length && !problem && <Empty icon="log" title="Nothing matches" text={past ? 'Try another time.' : 'New lines show up here.'} />}
        <div ref={list} role="log" aria-live="off">
          {days.map((d) => (
            <section key={d.day} className="log-day">
              <h2 className="head">{d.day === today ? `Today, ${d.day}` : d.day === before ? 'Yesterday' : d.day}</h2>
              <div className="card">{d.lines.map((l) => <Line key={l.id} line={l} hour={hour(l.at)} only={latest} />)}</div>
            </section>
          ))}
        </div>
        {lines && lines.length > drawn && <button type="button" className="soft log-more" onClick={() => setDrawn(drawn + STEP * 2)}>Show older lines</button>}
      </Scroll>
      {sheet === 'which' && <Which filter={filter} range={range} onClose={() => setSheet(null)} onDone={(part, to) => { change(part); setRange(to) }} />}
      {sheet === 'who' && <Who units={facts?.units ?? []} filter={filter} onClose={() => setSheet(null)} onPick={(part) => { change(part); setSheet(null) }} />}
    </>
  )
}

const Line = memo(function Line({ line: l, hour, only }: { line: LogLine; hour: string; only: { current: (line: LogLine) => void } }) {
  return <div data-line={l.id} className={`log-line ${l.severity}`}><time>{hour}</time><div><button type="button" aria-label={`Only show ${l.from}`} onClick={() => only.current(l)}>{l.from}</button><p>{l.text}</p></div></div>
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
    <FormSheet title="Which lines" button="Show these" onClose={onClose} run={() => {
      if (from && to && from > to) return 'The end is before the beginning.'
      if (from || to) onDone({ least, since: plain(from), until: plain(to), boot: '' }, 'own')
      else if (boot !== null) onDone({ least, since: '', until: '', boot }, 'boot')
      else onDone(range === 'own' || range === 'boot' ? { least, ...RANGES[0]!.part } : { least }, range === 'own' || range === 'boot' ? 'start' : range)
    }}>
      <div><p className="label">How bad</p><Chips label="How bad" value={least} options={LEAST} onChange={(l) => { buzz(6); setLeast(l) }} /></div>
      <div className="log-span">
        <label className="field"><span>From</span><input type="datetime-local" value={from} onChange={(e) => { setFrom(e.target.value); setBoot(null) }} /></label>
        <label className="field"><span>To</span><input type="datetime-local" value={to} onChange={(e) => { setTo(e.target.value); setBoot(null) }} /></label>
      </div>
      {(from || to) && <button type="button" className="text-button" onClick={() => { setFrom(''); setTo('') }}>Any time</button>}
      {older.length > 0 && <div><p className="label">Older starts of the device</p><div className="card list" role="radiogroup" aria-label="Older starts of the device">
        {older.slice(0, all ? undefined : 3).map((b) => <button key={b.number} type="button" className="row" role="radio" aria-checked={boot === b.number} onClick={() => { buzz(6); setBoot(boot === b.number ? null : b.number); setFrom(''); setTo('') }}><i className="radio" /><span className="row-text"><b>{b.from.slice(0, 16)}</b><small>to {b.to.slice(0, 16)}</small></span></button>)}
      </div>{older.length > 3 && !all && <button type="button" className="text-button" onClick={() => setAll(true)}>Show all {older.length}</button>}</div>}
    </FormSheet>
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
