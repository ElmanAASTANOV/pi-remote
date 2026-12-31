import { useEffect, useState, type ReactNode } from 'react'
import { say } from '../language'
import { toSshError } from '../backend'
import { parentOf } from '../files'
import { bytes, percent, rate, since } from '../format'
import { askToEnd, cannotEnd, detailsOf, useMonitor } from '../monitor'
import { readDetails, type Details, type Observed, type Process } from '../probe/monitor'
import { branch } from '../probe/processes'
import { openApp } from '../store'
import { Spark } from './Chart'
import { Icon } from './icons'
import { keysHere } from '../system'

const STATES: Record<string, string> = { R: say('processPanel.working'), S: say('processPanel.waitingSomethingDo'), D: say('processPanel.waitingDisk'), T: say('processPanel.stopped'), t: say('processPanel.heldByDebugger'), Z: say('processPanel.endedNotClearedAway'), I: say('processPanel.idle') }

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
    <aside className="info process-panel" aria-label={say('processPanel.details')}>
      <header><h3>{p.name}</h3><button className="x" aria-label={say('processPanel.closeDetails')} onClick={() => select(null)}><Icon name="close" size={12} /></button></header>
      <p>{ended ? <b className="gone">{say('processPanel.processHasEnded')}</b> : (STATES[p.state] ?? p.state)}</p>
      {!ended && (
        <div className="buttons left">
          <button className="danger" disabled={!!locked} title={locked ?? say('processPanel.quitOrForceQuit', { keysHere: keysHere('⌘⌫') })} onClick={() => askToEnd(p)}>{say('processPanel.quit')}</button>
          <button disabled={p.kind === 'kernel'} onClick={() => useMonitor.setState({ log: p })}>{say('processPanel.showLog')}</button>
        </div>
      )}
      {!ended && below > 0 && !locked && <button className="link" onClick={() => askToEnd(p, true)}>{say('processes.quitWith', { n: below })}</button>}
      <div className="minis">
        <div><small>{say('processPanel.cpu')}</small><b>{percent(p.cpu)}</b><Spark values={p.past.cpu} max={Math.max(10, ...p.past.cpu)} width={96} height={30} /></div>
        <div><small>{say('processPanel.memory')}</small><b>{bytes(p.memory, 1024)}</b><Spark values={p.past.memory} max={Math.max(1, ...p.past.memory) * 1.25} width={96} height={30} /></div>
      </div>
      <dl>
        <Line name={say('processPanel.network')}>{p.down + p.up > 0 && `↓ ${rate(p.down)}  ↑ ${rate(p.up)}`}</Line>
        <Line name={say('processPanel.diskNow')}>{(p.read ?? 0) + (p.write ?? 0) > 0 && say('processPanel.readWritten', { read: rate(p.read ?? 0), write: rate(p.write ?? 0) })}</Line>
        <Line name={say('processPanel.ports')}>{p.ports.length > 0 && p.ports.map((x) => <div key={`${x.protocol}${x.number}`}><b>{x.number}</b> {x.protocol}, {x.open ? say('processPanel.openNetwork') : say('processPanel.deviceOnly')}</div>)}</Line>
        <Line name={say('processPanel.folder')}>{folder && <button className="link" title={say('processPanel.openFiles')} onClick={() => openApp('files', true, folder)}>{folder}</button>}</Line>
        <Line name={say('processPanel.program')}>{details?.program && <button className="link" title={say('processPanel.showFiles')} onClick={() => openApp('files', true, parentOf(details.program!))}>{details.program}</button>}</Line>
        <Line name={say('processPanel.command')}><code>{details?.args.length ? details.args.join(' ') : p.command}</code></Line>
        <Line name={say('processPanel.service')}>{p.service?.name}</Line>
        <Line name={say('processPanel.container')}>{p.container?.slice(0, 12)}</Line>
        <Line name={say('processPanel.user')}>{p.user}</Line>
        <Line name="PID">{p.pid}</Line>
        <Line name={say('processPanel.startedBy')}>{parent && link(parent)}</Line>
        <Line name={say('processPanel.subprocesses')}>{children.length > 0 && <>{children.slice(0, 8).map((c) => <div key={c.pid}>{link(c)}</div>)}{children.length > 8 && say('processPanel.andMore', { n: children.length - 8 })}</>}</Line>
        <Line name={say('processPanel.threads')}>{p.threads}</Line>
        <Line name={say('processPanel.runsFor')}>{since(p.age * 1000)}</Line>
        <Line name={say('processPanel.mostMemory')}>{details?.memoryPeak && bytes(details.memoryPeak, 1024)}</Line>
        <Line name={say('processPanel.inSwap')}>{details?.swap ? bytes(details.swap, 1024) : null}</Line>
        <Line name={say('processPanel.readAll')}>{details?.read ? bytes(details.read) : null}</Line>
        <Line name={say('processPanel.writtenAll')}>{details?.written ? bytes(details.written) : null}</Line>
        <Line name={say('processPanel.connections')}>{details && details.connections.length > 0 && details.connections.slice(0, 8).map((c) => <div key={c}>{c}</div>)}</Line>
        <Line name={say('processPanel.openFiles2')}>{details && details.files.length > 0 && <>{details.files.slice(0, 12).map((f) => <div key={f}><button className="link" title={say('processPanel.showFolderFiles')} onClick={() => openApp('files', true, parentOf(f))}>{f}</button></div>)}{details.files.length > 12 && say('processPanel.andMore', { n: details.files.length - 12 })}</>}</Line>
      </dl>
      {problem && !ended && <p className="problem">{problem}</p>}
    </aside>
  )
}
