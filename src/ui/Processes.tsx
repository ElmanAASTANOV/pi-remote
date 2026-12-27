import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { bytes, percent, rate, span } from '../format'
import { askToEnd, cannotEnd, idOf, useMonitor } from '../monitor'
import type { Observed, Process } from '../probe/monitor'
import { arrange, branch, type Column, type Row } from '../probe/processes'
import { openApp, showMenu, useApp } from '../store'
import { Icon } from './icons'
import { Choice } from './Monitor'
import { ProcessPanel } from './ProcessPanel'
import { plainKey } from '../system'

const COLUMNS: { id: Column; name: string; title?: string; down: boolean }[] = [
  { id: 'name', name: 'Name', down: false },
  { id: 'cpu', name: 'CPU', title: '100% means one full core', down: true },
  { id: 'memory', name: 'Memory', down: true },
  { id: 'disk', name: 'Disk', title: 'Read and written per second', down: true },
  { id: 'network', name: 'Network', title: 'Sent and received per second, over TCP', down: true },
  { id: 'ports', name: 'Ports', title: 'Ports it listens on', down: false },
  { id: 'folder', name: 'Folder', title: 'The folder it runs in', down: false },
  { id: 'user', name: 'User', down: false },
  { id: 'pid', name: 'PID', down: false },
  { id: 'age', name: 'Runs for', down: true },
]
type Which = 'all' | 'mine' | 'ports'

export function Processes({ now, active }: { now: Observed; active: boolean }) {
  const user = useApp((s) => s.info!.user)
  const selected = useMonitor((s) => s.selected)
  const ending = useMonitor((s) => s.ending)
  const [sort, setSort] = useState<{ column: Column; down: boolean }>({ column: 'cpu', down: true })
  const [tree, setTree] = useState(true)
  const [which, setWhich] = useState<Which>('all')
  const [kernel, setKernel] = useState(false)
  const [words, setWords] = useState('')
  const [closed, setClosed] = useState<ReadonlySet<number>>(new Set())
  const [hold, setHold] = useState<ReadonlyMap<number, number> | undefined>()
  const list = useRef<HTMLDivElement>(null)
  /** The last we saw of the selected process, so its panel can say that it ended. */
  const seen = useRef<Process | null>(null)

  const processes = useMemo(
    () => now.processes.filter((p) => (kernel || p.kind !== 'kernel') && (which !== 'mine' || p.user === user) && (which !== 'ports' || p.ports.length > 0)),
    [now, kernel, which, user],
  )
  const rows = useMemo(() => arrange(processes, { ...sort, tree, words, closed, hold }), [processes, sort, tree, words, closed, hold])
  const current = now.processes.find((p) => p.pid === selected) ?? null
  if (current) seen.current = current
  const shown = current ?? (seen.current?.pid === selected ? seen.current : null)
  const select = (pid: number | null) => useMonitor.setState({ selected: pid })

  useEffect(() => {
    if (active) list.current?.focus({ preventScroll: true })
  }, [active])
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const toggle = (pid: number) => setClosed((old) => {
    const next = new Set(old)
    if (!next.delete(pid)) next.add(pid)
    return next
  })

  function onKey(e: KeyboardEvent) {
    const at = rows.findIndex((r) => r.process.pid === selected)
    const row = rows[at]
    const actions: Record<string, () => void> = {
      ArrowDown: () => select(rows[Math.min(at + 1, rows.length - 1)]?.process.pid ?? null),
      ArrowUp: () => select(rows[at < 0 ? rows.length - 1 : Math.max(at - 1, 0)]?.process.pid ?? null),
      ArrowRight: () => row && row.below > 0 && !row.open && toggle(row.process.pid),
      ArrowLeft: () => row && (row.open ? toggle(row.process.pid) : rows.some((r) => r.process.pid === row.process.parent) && select(row.process.parent)),
      Escape: () => select(null),
      'cmd+Backspace': () => row && askToEnd(row.process),
    }
    const key = plainKey(e)
    if (!actions[key]) return
    e.preventDefault()
    actions[key]()
  }

  function onMenu(e: MouseEvent, p: Process) {
    select(p.pid)
    const below = branch(now.processes, p.pid).length - 1
    showMenu(e, [
      { label: 'Show log', disabled: p.kind === 'kernel', run: () => useMonitor.setState({ log: p }) },
      { label: 'Open its folder', disabled: !p.folder, run: () => openApp('files', true, p.folder) },
      { label: 'Copy command', run: () => void navigator.clipboard.writeText(p.command) },
      null,
      { label: 'Quit…', disabled: !!cannotEnd(p), run: () => askToEnd(p) },
      ...(below > 0 ? [{ label: `Quit with ${below} ${below === 1 ? 'subprocess' : 'subprocesses'}…`, disabled: !!cannotEnd(p), run: () => askToEnd(p, true) }] : []),
    ])
  }

  const canClose = rows.filter((r) => r.below > 0 && r.process.pid !== 1)
  const allClosed = canClose.length > 0 && canClose.every((r) => !r.open)
  return (
    <div className="processes">
      <div className="process-bar">
        <label className="search"><Icon name="search" size={15} /><input type="search" placeholder="Name, port, folder…" title="Finds names, ports, folders, users and PIDs" value={words} onChange={(e) => setWords(e.target.value)} /></label>
        <Choice label="Show as" value={tree ? 'tree' : 'list'} options={[{ value: 'tree', name: 'Tree' }, { value: 'list', name: 'List' }]} onChange={(v) => setTree(v === 'tree')} />
        <Choice label="Which" value={which} options={[{ value: 'all', name: 'All' }, { value: 'mine', name: 'Mine' }, { value: 'ports', name: 'With ports' }]} onChange={setWhich} />
        {tree && canClose.length > 0 && <button className="round" title={allClosed ? 'Open all' : 'Close all'} aria-label={allClosed ? 'Open all' : 'Close all'} onClick={() => setClosed(allClosed ? new Set() : new Set(canClose.map((r) => r.process.pid)))}><Icon name={allClosed ? 'tree' : 'list'} size={15} /></button>}
      </div>
      <div className={shown ? 'process-body with-panel' : 'process-body'}>
        <div className="process-list">
          <div className="process-scroll">
            <div className="process-head">
              {COLUMNS.map((c) => (
                <button key={c.id} className={c.id} title={c.title} aria-label={`Sort by ${c.name}`} aria-pressed={sort.column === c.id}
                  onClick={() => { setHold(undefined); setSort((s) => ({ column: c.id, down: s.column === c.id ? !s.down : c.down })) }}>
                  {c.name}{sort.column === c.id && (sort.down ? ' ↓' : ' ↑')}
                </button>
              ))}
            </div>
            {/* Rows keep their place while the pointer is on them, so a click never hits another one. */}
            <div className="process-rows" role="tree" aria-label="Processes" tabIndex={0} ref={list} onKeyDown={onKey}
              onPointerEnter={() => setHold(new Map(rows.map((r, i) => [r.process.pid, i])))} onPointerLeave={() => setHold(undefined)}>
              {rows.map((r) => <ProcessRow key={`${r.process.pid}:${r.process.start}`} row={r} selected={r.process.pid === selected} select={select} toggle={toggle} onMenu={onMenu} total={now.memory.total} ending={ending.has(idOf(r.process))} />)}
              {rows.length === 0 && <p className="empty">No process matches.</p>}
            </div>
          </div>
          <footer className="status">
            <span>{rows.length} {rows.length === 1 ? 'process' : 'processes'}</span>
            <label><input type="checkbox" checked={kernel} onChange={(e) => setKernel(e.target.checked)} /> Kernel threads</label>
          </footer>
        </div>
        {shown && <ProcessPanel key={`${shown.pid}:${shown.start}`} process={shown} ended={!current || current.start !== shown.start} now={now} select={select} />}
      </div>
    </div>
  )
}

const quiet = (n: number, text: string) => (n > 0 ? text : <span className="zero">–</span>)

function ProcessRow({ row, selected, select, toggle, onMenu, total, ending }: { row: Row; selected: boolean; ending: boolean; select: (pid: number) => void; toggle: (pid: number) => void; onMenu: (e: MouseEvent, p: Process) => void; total: number }) {
  const { process: p, depth, below, open, faint, use } = row
  return (
    <div role="treeitem" aria-selected={selected} aria-level={depth + 1} aria-expanded={below > 0 ? open : undefined} className={ending ? 'process sent' : faint ? 'process faint' : 'process'}
      onClick={() => select(p.pid)} onDoubleClick={() => below > 0 && toggle(p.pid)} onContextMenu={(e) => onMenu(e, p)}>
      <span className="name" title={p.command}>
        <i className="guides" style={{ width: depth * 15 }} />
        {below > 0 ? (
          <button className={open ? 'twist open' : 'twist'} tabIndex={-1} aria-label={open ? 'Close' : 'Open'} onClick={(e) => { e.stopPropagation(); toggle(p.pid) }}><Icon name="chevron" size={11} /></button>
        ) : <i className="twist" />}
        {/* The service name wraps out of sight when it does not fit. */}
        <span className="called"><b>{p.name}</b>{p.service && !p.name.startsWith(p.service.name.replace('.service', '')) && <small>{p.service.name.replace('.service', '')}</small>}</span>
        {below > 0 && !open && <small className="count">+{below}</small>}
        {ending && <small className="tag"><span className="spinner" /> ending</small>}
        {p.kind === 'link' && <small className="tag" title="The app reaches the device through this">SSH</small>}
      </span>
      <span className="cpu"><i style={{ width: `${Math.min(100, use.cpu)}%` }} />{quiet(use.cpu >= 0.05 ? 1 : 0, percent(use.cpu))}</span>
      <span className="memory"><i style={{ width: `${Math.min(100, (use.memory / total) * 100)}%` }} />{quiet(use.memory, bytes(use.memory, 1024))}</span>
      <span className="disk">{quiet(Math.round(use.disk), rate(use.disk))}</span>
      <span className="network">{quiet(Math.round(use.network), rate(use.network))}</span>
      <span className="ports">{p.ports.slice(0, 3).map((x) => <em key={`${x.protocol}${x.number}`} className={x.open ? '' : 'local'} title={`${x.protocol} ${x.number}, ${x.open ? 'open to the network' : 'this device only'}`}>{x.number}</em>)}{p.ports.length > 3 && <small>+{p.ports.length - 3}</small>}</span>
      <span className="folder" title={p.folder ?? undefined}>{p.folder}</span>
      <span className="user">{p.user}</span>
      <span className="pid">{p.pid}</span>
      <span className="age">{span(p.age * 1000)}</span>
    </div>
  )
}
