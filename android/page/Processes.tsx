/** All that runs on the device, as a tree or a list, and a page for each process with its log and its files. */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { create } from 'zustand'
import { toSshError } from '../../src/backend'
import { parentOf } from '../../src/files'
import { bytes, percent, rate, span } from '../../src/format'
import { cannotEnd, detailsOf, idOf, logOf, useMonitor } from '../../src/monitor'
import { usePageVisible } from '../../src/pace'
import { logSources, readDetails, type Details, type Observed, type Process } from '../../src/probe/monitor'
import { arrange, branch, type Column, type Row as Line } from '../../src/probe/processes'
import { useApp } from '../../src/store'
import { Spark } from '../../src/ui/Chart'
import { Icon, type IconName } from '../../src/ui/icons'
import { askToEndProcess } from './careful'
import { Limited, traffic, useWatching } from './Monitor'
import { open } from './nav'
import { Badge, Bar, buzz, Chips, copy, Empty, Facts, FormSheet, Group, IconButton, Next, Row, Scroll, showActions, Spinner, SwitchRow } from './parts'

type Which = 'all' | 'mine' | 'ports'
interface View { column: Column; down: boolean; tree: boolean; kernel: boolean; which: Which }
const KEY = 'phone-processes'
const useView = create<View>(() => ({ column: 'cpu', down: true, tree: true, kernel: false, which: 'all', ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }))
useView.subscribe((s) => localStorage.setItem(KEY, JSON.stringify(s)))
const SORTS: { value: Column; name: string; icon: IconName; down: boolean }[] = [{ value: 'cpu', name: 'CPU', icon: 'cpu', down: true }, { value: 'memory', name: 'Memory', icon: 'memory', down: true }, { value: 'disk', name: 'Disk', icon: 'storage', down: true }, { value: 'network', name: 'Network', icon: 'network', down: true }, { value: 'name', name: 'Name', icon: 'list', down: false }, { value: 'age', name: 'Runs for', icon: 'clock', down: true }]

/** The button in the bar, with the sheet it opens. */
export function ProcessSearch() {
  const [on, setOn] = useState(false)
  const view = useView()
  return (
    <>
      <IconButton icon="list" label="Sort and show" onClick={() => setOn(true)} />
      {on && (
        <FormSheet title="Sort by" button="Done" onClose={() => setOn(false)} run={() => null}>
          <div className="card list" role="radiogroup" aria-label="Sort by">{SORTS.map((s) => <button key={s.value} type="button" className="row" role="radio" aria-checked={view.column === s.value} onClick={() => { buzz(6); useView.setState({ column: s.value, down: s.down }) }}><Icon name={s.icon} size={21} /><span className="row-text"><b>{s.name}</b></span><i className="radio" /></button>)}</div>
          <div className="card list"><SwitchRow title="Show as a tree" note="What a process started lies below it" on={view.tree} onChange={(tree) => useView.setState({ tree })} /><SwitchRow title="Show parts of the kernel" on={view.kernel} onChange={(kernel) => useView.setState({ kernel })} /></div>
        </FormSheet>
      )}
    </>
  )
}

const amountOf = (r: Line, column: Column) => (column === 'memory' ? bytes(r.use.memory, 1024) : column === 'disk' ? rate(r.use.disk) : column === 'network' ? rate(r.use.network) : column === 'age' ? span(r.process.age * 1000) : percent(r.use.cpu))
const STEP = 60

export function ProcessList({ now }: { now: Observed }) {
  const user = useApp((s) => s.info!.user)
  const ending = useMonitor((s) => s.ending)
  const { column, down, tree, kernel, which } = useView()
  const [words, setWords] = useState('')
  const [closed, setClosed] = useState<ReadonlySet<number>>(new Set())
  const [drawn, setDrawn] = useState(STEP)
  /** While a finger is on the list, and a moment after, rows keep their places, so that a tap never hits another one. */
  const [hold, setHold] = useState<ReadonlyMap<number, number> | undefined>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const some = useMemo(() => now.processes.filter((p) => (kernel || p.kind !== 'kernel') && (which !== 'mine' || p.user === user) && (which !== 'ports' || p.ports.length > 0)), [now, kernel, which, user])
  const rows = useMemo(() => arrange(some, { column, down, tree, words, closed, hold }), [some, column, down, tree, words, closed, hold])
  const top = useMemo(() => Math.max(1, ...rows.map((r) => (column === 'memory' ? r.use.memory : column === 'disk' ? r.use.disk : column === 'network' ? r.use.network : r.use.cpu))), [rows, column])
  const touch = () => { clearTimeout(timer.current); setHold((h) => h ?? new Map(rows.map((r, i) => [r.process.pid, i]))) }
  const leave = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setHold(undefined), 2500) }
  const toggle = useRef((pid: number) => { buzz(6); setClosed((old) => { const next = new Set(old); if (!next.delete(pid)) next.add(pid); return next }) }).current
  return (
    <>
      <label className="search-box"><input type="search" enterKeyHint="search" placeholder="Name, port, folder, user or number" aria-label="Search the processes" value={words} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setWords(e.target.value)} /></label>
      <Chips label="Which" value={which} options={[{ value: 'all', name: 'All' }, { value: 'mine', name: 'Mine' }, { value: 'ports', name: 'With ports' }]} onChange={(w) => { buzz(6); useView.setState({ which: w }) }} />
      <Limited />
      <section className="card processes" onTouchStart={touch} onTouchEnd={leave} onTouchCancel={leave}>
        {rows.slice(0, drawn).map((r) => {
          const p = r.process
          const use = column === 'memory' ? r.use.memory : column === 'disk' ? r.use.disk : column === 'network' ? r.use.network : r.use.cpu
          const about = [ending.has(idOf(p)) ? 'ending…' : null, p.user ?? 'unknown', p.ports.length ? `port ${p.ports.slice(0, 2).map((x) => x.number).join(', ')}` : null, r.below ? `${r.below} below it` : null].filter(Boolean).join(', ')
          return <ProcessRow key={`${p.pid}:${p.start}`} pid={p.pid} start={p.start} name={p.name} note={about} amount={amountOf(r, column)} part={Math.round((use / top) * 50) / 50} depth={Math.min(r.depth, 5)} open={r.below ? r.open : null} faint={r.faint} toggle={toggle} />
        })}
        {!rows.length && <Empty icon="search" title="Nothing matches" />}
      </section>
      {rows.length > drawn && <button type="button" className="soft" onClick={() => setDrawn(drawn + STEP * 2)}>Show {rows.length - drawn} more</button>}
    </>
  )
}

/** Only a row whose words or numbers change is drawn anew. */
const ProcessRow = memo(function ProcessRow({ pid, start, name, note, amount, part, depth, open: is, faint, toggle }: { pid: number; start: number; name: string; note: string; amount: string; part: number; depth: number; open: boolean | null; faint: boolean; toggle: (pid: number) => void }) {
  return (
    <div className={faint ? 'process faint' : 'process'} style={{ '--deep': depth } as CSSProperties}>
      {is === null ? <i className="twig" /> : <button type="button" className={is ? 'twist open' : 'twist'} aria-expanded={is} aria-label={is ? `Close ${name}` : `Open ${name}`} onClick={() => toggle(pid)}><span><Icon name="chevron" size={15} /></span></button>}
      <button type="button" className="process-body" onClick={() => open({ is: 'process', pid, start })}><span className="row-text"><b>{name}</b><small>{note}</small></span><span className="process-use"><b>{amount}</b><i><u style={{ transform: `scaleX(${part})` }} /></i></span></button>
    </div>
  )
})

// ---- one process

const STATES: Record<string, string> = { R: 'Working', S: 'Waiting for something to do', D: 'Waiting for a disk', T: 'Stopped', t: 'Held by a debugger', Z: 'Ended, not cleared away', I: 'Idle' }
type Side = 'about' | 'log' | 'files'

export function ProcessPage({ pid, start }: { pid: number; start: number }) {
  useWatching('processes')
  const now = useMonitor((s) => s.now)
  const found = now?.processes.find((p) => p.pid === pid && p.start === start)
  const last = useRef<Process | undefined>(found)
  if (found) last.current = found
  const p = last.current
  if (!now || !p) return <><Bar title={`Process ${pid}`} />{now ? <Empty icon="stop" title="It has ended" text="This process does not run any more." /> : <Spinner text="Reading…" />}</>
  return <One p={p} now={now} ended={!found} />
}

function One({ p, now, ended }: { p: Process; now: Observed; ended: boolean }) {
  const [side, setSide] = useState<Side>('about')
  const [details, setDetails] = useState<Details | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const id = idOf(p)
  const mine = useRef(p)
  useEffect(() => {
    if (mine.current.kind === 'kernel') return
    let current = true
    detailsOf(mine.current).then((text) => current && setDetails(readDetails(text)), (e) => current && setProblem(toSshError(e).message))
    return () => void (current = false)
  }, [id])
  const parent = now.processes.find((x) => x.pid === p.parent)
  const children = now.processes.filter((x) => x.parent === p.pid)
  const below = branch(now.processes, p.pid).length - 1
  const locked = cannotEnd(p)
  const go = (x: Process) => () => open({ is: 'process', pid: x.pid, start: x.start })
  const folder = p.folder ?? details?.folder ?? null
  const files = details?.files ?? []
  return (
    <>
      <Bar title={p.name} note={ended ? <b className="bad">It has ended</b> : `Number ${p.pid}, runs for ${span(p.age * 1000)}`}><IconButton icon="copy" label="Copy its command" onClick={() => copy(details?.args.length ? details.args.join(' ') : p.command, 'Command copied')} /></Bar>
      <Scroll>
        <div className="stack">
          <div className="minis">
            <Mini name="CPU" value={percent(p.cpu)} tone={1} values={p.past.cpu} max={Math.max(10, ...p.past.cpu)} /><Mini name="Memory" value={bytes(p.memory, 1024)} tone={4} values={p.past.memory} max={Math.max(1, ...p.past.memory) * 1.25} />
            <Mini name="Network" value={rate(traffic(p))} tone={2} values={[]} max={1} />
          </div>
          <Chips label="Show" turns value={side} options={[{ value: 'about', name: 'About' }, ...(p.kind === 'kernel' ? [] : [{ value: 'log' as const, name: 'Log' }]), ...(files.length ? [{ value: 'files' as const, name: `Files  ${files.length}` }] : [])]} onChange={(s) => { buzz(6); setSide(s) }} />
          {side === 'about' && <>
            {problem && !ended && <p className="problem">{problem}</p>}
            {(p.ports.length > 0 || folder || !!details?.connections.length) && <div className="card list">
              {p.ports.map((x) => <Row key={`${x.protocol}${x.number}`} lead={<Badge icon="cable" tint="green" />} title={`Port ${x.number}`} note={`${x.protocol}, ${x.open ? 'open to the network' : 'only on the device'}`} />)}
              {folder && <Row lead={<Badge icon="folder" tint="amber" />} title={folder} note="Its folder" end={<Next />} onClick={() => open({ is: 'folder', path: folder, as: null }, 'files')} />}
              {!!details?.connections.length && <Row lead={<Badge icon="network" tint="teal" />} title={`${details.connections.length} ${details.connections.length === 1 ? 'connection' : 'connections'}`} note={details.connections.slice(0, 3).join(', ')} end={<Next />} onClick={() => showActions({ title: 'Connections', items: details.connections.slice(0, 30).map((c) => ({ label: c, icon: 'network' as const, run: () => copy(c) })) })} />}
            </div>}
            {(parent || children.length > 0) && <Group title="Family"><div className="card list">
              {parent && <Row lead={<Icon name="up" size={20} />} title={parent.name} note="Started it" end={<Next />} onClick={go(parent)} />}
              {children.slice(0, 8).map((c) => <Row key={c.pid} lead={<Icon name="tree" size={20} />} title={c.name} note={`Started by it, number ${c.pid}`} end={<Next />} onClick={go(c)} />)}
              {children.length > 8 && <p className="footnote">and {children.length - 8} more</p>}
            </div></Group>}
            <Facts facts={[
              ['State', ended ? 'Ended' : (STATES[p.state] ?? p.state)], ['Program', details?.program ? <button type="button" className="link" onClick={() => open({ is: 'folder', path: parentOf(details.program!), as: null }, 'files')}>{details.program}</button> : null], ['Command', details?.args.length ? details.args.join(' ') : p.command],
              ['User', p.user], ['Service', p.service && <button type="button" className="link" onClick={() => open({ is: 'unit', name: p.service!.name })}>{p.service.name}</button>], ['Container', p.container?.slice(0, 12)], ['Threads', String(p.threads)],
              ['Disk now', (p.read ?? 0) + (p.write ?? 0) > 0 && `${rate(p.read ?? 0)} read, ${rate(p.write ?? 0)} written`], ['Read in all', details?.read ? bytes(details.read) : null], ['Written in all', details?.written ? bytes(details.written) : null],
              ['Most memory', details?.memoryPeak ? bytes(details.memoryPeak, 1024) : null], ['In swap', details?.swap ? bytes(details.swap, 1024) : null],
            ]} />
            {!ended && (locked ? <p className="hint">{locked}</p> : <div className="two end-process"><button type="button" className="soft" onClick={() => askToEndProcess(p)}><Icon name="stop" size={19} />End it</button>{below > 0 && <button type="button" className="harm" onClick={() => askToEndProcess(p, true)}><Icon name="tree" size={19} />End all {below + 1}</button>}</div>)}
          </>}
          {side === 'log' && <ProcessLog p={mine.current} details={details} failed={!!problem} />}
          {side === 'files' && <div className="card list">{files.slice(0, 80).map((f) => <Row key={f} lead={<Icon name="file" size={20} />} title={f.slice(f.lastIndexOf('/') + 1)} note={parentOf(f)} end={<Next />} onClick={() => open({ is: 'folder', path: parentOf(f), as: null }, 'files')} />)}{files.length > 80 && <p className="footnote">and {files.length - 80} more</p>}</div>}
        </div>
      </Scroll>
    </>
  )
}

const Mini = ({ name, value, tone, values, max }: { name: string; value: string; tone: number; values: number[]; max: number }) => <div className="card part-card" style={{ '--t': `var(--chart${tone})` } as CSSProperties}><span>{name}</span><b>{value}</b><Spark values={values} max={max} width={108} height={34} /></div>

const CODES = /\u001b\[[0-9;?]*[A-Za-z]/g // colours meant for a terminal
const toneOf = (line: string) => (/\b(error|fatal|fail(ed|ure)?|panic|critical|exception)\b/i.test(line) ? 'bad' : /\bwarn(ing)?\b/i.test(line) ? 'warn' : undefined)

/** The latest lines a process wrote, read again every few seconds. */
function ProcessLog({ p, details, failed }: { p: Process; details: Details | null; failed: boolean }) {
  const every = useMonitor((s) => s.every)
  const seen = usePageVisible()
  const [chosen, setChosen] = useState<string | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [words, setWords] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)
  // Its open files tell where it writes to. If it just ended, the journal may still know it.
  const sources = useMemo(() => (details || failed ? logSources(p, details) : []), [p, details, failed])
  const source = sources.find((s) => s.name === chosen) ?? sources[0]
  const [name, kind] = [source?.name, source?.kind]
  useEffect(() => {
    if (!kind || !name || !seen) return
    let current = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = () => logOf(kind, name)
      .then((t) => { if (current) { setText(t.replace(CODES, '').trimEnd()); setProblem(null) } }, (e) => { if (current) { setProblem(toSshError(e).message); setText((old) => old ?? '') } })
      .finally(() => { if (current) timer = setTimeout(read, Math.max(2, every) * 1000) })
    void read()
    return () => { current = false; clearTimeout(timer) }
  }, [kind, name, every, seen])
  useEffect(() => { setText(null); atEnd.current = true }, [kind, name])
  const lines = useMemo(() => { const all = text ? text.split('\n') : []; const find = words.trim().toLowerCase(); return (find ? all.filter((l) => l.toLowerCase().includes(find)) : all).slice(-400) }, [text, words])
  useLayoutEffect(() => { if (atEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight }, [lines])
  return (
    <section className="log process-log" aria-label={`Log of ${p.name}`}>
      <label className="log-search"><Icon name="search" size={18} /><input type="search" enterKeyHint="search" placeholder="Search the log" value={words} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setWords(e.target.value)} />{sources.length > 1 && <button type="button" onClick={() => showActions({ title: 'Where the log comes from', items: sources.map((s) => ({ label: s.label, icon: s === source ? 'check' as const : 'log' as const, run: () => setChosen(s.name) })) })}>{source?.label}</button>}</label>
      <div className="log-lines" ref={box} onScroll={(e) => { const b = e.currentTarget; atEnd.current = b.scrollHeight - b.scrollTop - b.clientHeight < 24 }}>
        {lines.map((l, i) => <p key={i} className={toneOf(l)}>{l}</p>)}
        {problem ? <p className="bad">{problem}</p> : text === null ? <p className="own">Reading the log…</p> : !lines.length && <p className="own">{words ? 'No line matches.' : 'Nothing here. This program may not write a log.'}</p>}
      </div>
    </section>
  )
}
