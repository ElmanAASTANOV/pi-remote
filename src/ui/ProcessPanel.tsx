import { useEffect, useState, type ReactNode } from 'react'
import { toSshError } from '../backend'
import { parentOf } from '../files'
import { bytes, percent, rate, span } from '../format'
import { askToEnd, cannotEnd, detailsOf, useMonitor } from '../monitor'
import { readDetails, type Details, type Observed, type Process } from '../probe/monitor'
import { branch } from '../probe/processes'
import { openApp } from '../store'
import { Spark } from './Chart'
import { Icon } from './icons'
import { keysHere } from '../system'

const STATES: Record<string, string> = { R: 'Working', S: 'Waiting for something to do', D: 'Waiting for a disk', T: 'Stopped', t: 'Held by a debugger', Z: 'Ended, not cleared away', I: 'Idle' }

const Line = ({ name, children }: { name: string; children: ReactNode }) =>
  children === null || children === undefined || children === '' || children === false ? null : <div><dt>{name}</dt><dd>{children}</dd></div>

export function ProcessPanel({ process: p, ended, now, select }: { process: Process; ended: boolean; now: Observed; select: (pid: number | null) => void }) {
  const [details, setDetails] = useState<Details | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (p.kind === 'kernel') return
    let current = true
    detailsOf(p).then((text) => current && setDetails(readDetails(text)), (e) => current && setProblem(toSshError(e).message))
    return () => void (current = false)
  }, []) // the panel is made anew for each process

  const parent = now.processes.find((x) => x.pid === p.parent)
  const children = now.processes.filter((x) => x.parent === p.pid)
  const below = branch(now.processes, p.pid).length - 1
  const locked = cannotEnd(p)
  const folder = p.folder ?? details?.folder ?? null
  const link = (x: Process) => <button className="link" onClick={() => select(x.pid)}>{x.name} <small>{x.pid}</small></button>
  return (
    <aside className="info process-panel" aria-label="Details">
      <header><h3>{p.name}</h3><button className="x" aria-label="Close details" onClick={() => select(null)}><Icon name="close" size={12} /></button></header>
      <p>{ended ? <b className="gone">This process has ended.</b> : (STATES[p.state] ?? p.state)}</p>
      {!ended && (
        <div className="buttons left">
          <button className="danger" disabled={!!locked} title={locked ?? `Quit or force quit (${keysHere('⌘⌫')})`} onClick={() => askToEnd(p)}>Quit…</button>
          <button disabled={p.kind === 'kernel'} onClick={() => useMonitor.setState({ log: p })}>Show log</button>
        </div>
      )}
      {!ended && below > 0 && !locked && <button className="link" onClick={() => askToEnd(p, true)}>Quit with {below} {below === 1 ? 'subprocess' : 'subprocesses'}…</button>}
      <div className="minis">
        <div><small>CPU</small><b>{percent(p.cpu)}</b><Spark values={p.past.cpu} max={Math.max(10, ...p.past.cpu)} width={96} height={30} /></div>
        <div><small>Memory</small><b>{bytes(p.memory, 1024)}</b><Spark values={p.past.memory} max={Math.max(1, ...p.past.memory) * 1.25} width={96} height={30} /></div>
      </div>
      <dl>
        <Line name="Network">{p.down + p.up > 0 && `↓ ${rate(p.down)}  ↑ ${rate(p.up)}`}</Line>
        <Line name="Disk now">{(p.read ?? 0) + (p.write ?? 0) > 0 && `${rate(p.read ?? 0)} read, ${rate(p.write ?? 0)} written`}</Line>
        <Line name="Ports">{p.ports.length > 0 && p.ports.map((x) => <div key={`${x.protocol}${x.number}`}><b>{x.number}</b> {x.protocol}, {x.open ? 'open to the network' : 'this device only'}</div>)}</Line>
        <Line name="Folder">{folder && <button className="link" title="Open in Files" onClick={() => openApp('files', true, folder)}>{folder}</button>}</Line>
        <Line name="Program">{details?.program && <button className="link" title="Show in Files" onClick={() => openApp('files', true, parentOf(details.program!))}>{details.program}</button>}</Line>
        <Line name="Command"><code>{details?.args.length ? details.args.join(' ') : p.command}</code></Line>
        <Line name="Service">{p.service?.name}</Line>
        <Line name="Container">{p.container?.slice(0, 12)}</Line>
        <Line name="User">{p.user}</Line>
        <Line name="PID">{p.pid}</Line>
        <Line name="Started by">{parent && link(parent)}</Line>
        <Line name="Subprocesses">{children.length > 0 && <>{children.slice(0, 8).map((c) => <div key={c.pid}>{link(c)}</div>)}{children.length > 8 && `and ${children.length - 8} more`}</>}</Line>
        <Line name="Threads">{p.threads}</Line>
        <Line name="Runs for">{span(p.age * 1000)}</Line>
        <Line name="Most memory">{details?.memoryPeak && bytes(details.memoryPeak, 1024)}</Line>
        <Line name="In swap">{details?.swap ? bytes(details.swap, 1024) : null}</Line>
        <Line name="Read in all">{details?.read ? bytes(details.read) : null}</Line>
        <Line name="Written in all">{details?.written ? bytes(details.written) : null}</Line>
        <Line name="Connections">{details && details.connections.length > 0 && details.connections.slice(0, 8).map((c) => <div key={c}>{c}</div>)}</Line>
        <Line name="Open files">{details && details.files.length > 0 && <>{details.files.slice(0, 12).map((f) => <div key={f}><button className="link" title="Show its folder in Files" onClick={() => openApp('files', true, parentOf(f))}>{f}</button></div>)}{details.files.length > 12 && `and ${details.files.length - 12} more`}</>}</Line>
      </dl>
      {problem && !ended && <p className="problem">{problem}</p>}
    </aside>
  )
}
