import { useMemo, useState, type MouseEvent } from 'react'
import { toSshError, backend } from '../../backend'
import { age, bytes } from '../../format'
import { changeUnit, deviceNow, readAllUnits, showLog, useManager } from '../../manager'
import { knownFor, type Unit } from '../../probe/units'
import { openApp, showMenu, tell, useApp } from '../../store'
import { Icon } from '../icons'
import { Switch } from '../settings/parts'
import { Empty, Hero, Loading, Trouble, useReading } from './shared'

const VIEWS = [
  { id: 'running', name: 'Running', of: (u: Unit) => u.state === 'running' || u.state === 'starting' },
  { id: 'failed', name: 'Failed', of: (u: Unit) => u.state === 'failed' },
  { id: 'added', name: 'Added by you', of: (u: Unit) => u.added },
  { id: 'off', name: 'Not running', of: (u: Unit) => u.state === 'stopped' || u.state === 'done' },
  { id: 'all', name: 'All', of: () => true },
] as const
type View = (typeof VIEWS)[number]['id']

const WORD: Record<Unit['state'], string> = { running: 'Runs', done: 'Did its work', starting: 'Changing…', failed: 'Failed', stopped: 'Stopped' }

export function SystemServices() {
  const { units } = useManager()
  const [view, setView] = useState<View>('running')
  const [words, setWords] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const pace = useReading('units', readAllUnits)
  const find = words.trim().toLowerCase()
  const shown = useMemo(() => (units ?? []).filter((u) =>
    (find ? `${u.name} ${u.title} ${knownFor(u.name)?.is ?? ''}`.toLowerCase().includes(find) : VIEWS.find((v) => v.id === view)!.of(u))), [units, view, find])
  const count = (of: (u: Unit) => boolean) => units?.filter(of).length ?? 0
  const failed = count(VIEWS[1].of)
  const most = Math.max(1, ...shown.map((u) => u.memory ?? 0))
  return (
    <>
      {pace}
      <div className="sm-page">
        <Trouble />
        <Hero tone={failed ? 'red' : 'slate'} icon="gear" title={!units ? 'Services of the system' : failed ? `${failed} ${failed === 1 ? 'service' : 'services'} failed` : 'The system is healthy'}
          about={units ? `${count(VIEWS[0].of)} services run in the background. Most of them came with the system.` : 'Reading what runs in the background…'}
          below={units && <Pulse units={units} pick={(name) => { setWords(''); setView('all'); setOpen(name); requestAnimationFrame(() => document.getElementById(`unit-${name}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })) }} />} />
        <div className="mg-bar">
          <div className="mg-chips" role="tablist" aria-label="Which services">
            {VIEWS.map((v) => <button key={v.id} role="tab" aria-selected={!find && view === v.id} className={v.id === 'failed' && failed ? 'bad' : undefined} onClick={() => { setWords(''); setView(v.id) }}>{v.name}<small>{count(v.of)}</small></button>)}
          </div>
          <label className="search"><Icon name="search" size={15} /><input type="search" placeholder="Search services" value={words} onChange={(e) => setWords(e.target.value)} /></label>
        </div>
        {!units ? <Loading text="Reading the services…" /> : shown.length === 0 ? (
          <Empty icon={view === 'failed' && !find ? 'check' : 'search'} title={find ? 'No service matches' : view === 'failed' ? 'Nothing failed' : 'Nothing here'} text={find ? 'Try another word.' : view === 'added' ? 'Services that somebody adds in /etc/systemd/system show up here.' : 'All is as it should be.'} />
        ) : (
          <ul className="mg-list">{shown.map((u) => <Row key={u.id} unit={u} most={most} open={open === u.name} toggle={() => setOpen(open === u.name ? null : u.name)} />)}</ul>
        )}
      </div>
    </>
  )
}

/** Every service as one small light. */
function Pulse({ units, pick }: { units: Unit[]; pick: (name: string) => void }) {
  return (
    <div className="mg-lights" aria-hidden="true">
      {units.map((u, i) => <i key={u.id} className={u.state} title={`${u.name}: ${WORD[u.state].toLowerCase()}`} style={{ animationDelay: `${Math.min(i * 9, 700)}ms` }} onClick={() => pick(u.name)} />)}
    </div>
  )
}

function Row({ unit: u, most, open, toggle }: { unit: Unit; most: number; open: boolean; toggle: () => void }) {
  const busy = useManager((s) => s.busy.has(u.id))
  const known = knownFor(u.name)
  const on = u.state === 'running' || u.state === 'starting'
  const act = (what: Parameters<typeof changeUnit>[1]) => (e: MouseEvent) => { e.stopPropagation(); void changeUnit(u, what) }
  const menu = (e: MouseEvent) => showMenu(e, [
    { label: 'Show its log', run: () => showLog(u.id) },
    null,
    { label: on ? 'Stop…' : 'Start', run: () => void changeUnit(u, on ? 'stop' : 'start') },
    { label: 'Restart', disabled: !on, run: () => void changeUnit(u, 'restart') },
    { label: 'Force quit…', disabled: !u.pid, run: () => void changeUnit(u, 'kill') },
  ])
  return (
    <li id={`unit-${u.name}`} className={`mg-row is-${u.state}${open ? ' open' : ''}`} onContextMenu={menu}>
      <div className="mg-line" onClick={toggle}>
        <span className={`mg-dot ${u.state}`} />
        <button className="mg-name" aria-expanded={open}><b>{u.name}{known?.wayIn && <span className="mg-tag">Way in</span>}{u.added && <span className="mg-tag own">Added</span>}</b><small>{known?.is ?? u.title}</small></button>
        {u.memory ? <span className="mg-mem" title="Memory it uses"><i><u style={{ transform: `scaleX(${Math.max(0.03, u.memory / most)})` }} /></i><small>{bytes(u.memory, 1024)}</small></span> : <span className="mg-word">{WORD[u.state]}</span>}
        <span className="mg-acts" aria-busy={busy}>
          {busy ? <span className="spinner" /> : on
            ? <><button title="Restart" aria-label={`Restart ${u.name}`} onClick={act('restart')}><Icon name="refresh" size={15} /></button><button title="Stop" aria-label={`Stop ${u.name}`} onClick={act('stop')}><Icon name="stop" size={15} /></button></>
            : <button title="Start" aria-label={`Start ${u.name}`} disabled={u.boot === 'blocked'} onClick={act('start')}><Icon name="play" size={15} /></button>}
        </span>
        <Icon name="chevron" size={13} />
      </div>
      {open && <Details unit={u} on={on} busy={busy} />}
    </li>
  )
}

function Details({ unit: u, on, busy }: { unit: Unit; on: boolean; busy: boolean }) {
  const [file, setFile] = useState<string | null>(null)
  const known = knownFor(u.name)
  const read = () => {
    const { device } = useApp.getState()
    if (file !== null) return setFile(null)
    backend.tool({ id: device!.id, as: null }, 'unit-file', [u.id]).then(setFile, (e) => tell({ bad: true, text: toSshError(e).message }))
  }
  return (
    <div className="mg-more">
      {u.why && <p className="mg-why"><Icon name="warning" size={15} />{u.why}.</p>}
      <p>{u.title}{known?.loss ? `. Without it: ${known.loss}` : ''}</p>
      <dl>
        <div><dt>State</dt><dd>{WORD[u.state]}{u.since !== null && ` since ${age(deviceNow() - u.since)}`}</dd></div>
        <div><dt>Runs as</dt><dd>{u.user}</dd></div>
        {u.pid && <div><dt>Process</dt><dd>{u.pid}</dd></div>}
        {u.restarts > 0 && <div><dt>Restarts</dt><dd>{u.restarts}</dd></div>}
        {u.startedBy && <div><dt>Started by</dt><dd>{u.startedBy}</dd></div>}
      </dl>
      <div className="mg-foot">
        <label className="mg-boot">
          <Switch on={u.boot === 'on'} label={`Start ${u.name} with the device`} disabled={busy || u.boot === 'fixed' || u.boot === 'blocked'} onChange={(to) => void changeUnit(u, to ? 'on' : 'off')} />
          <span>{u.boot === 'fixed' ? 'The system decides when it starts' : u.boot === 'blocked' ? 'Somebody blocked it, so it can’t start' : 'Starts with the device'}</span>
        </label>
        <button onClick={() => showLog(u.id)}><Icon name="log" size={14} /> Log</button>
        <button onClick={read}><Icon name="file" size={14} /> {file === null ? 'Show its file' : 'Hide its file'}</button>
        {u.added && u.file && <button onClick={() => openApp('editor', false, u.file, 'root')}><Icon name="edit" size={14} /> Edit</button>}
        {on && u.pid && <button className="bad" disabled={busy} onClick={() => void changeUnit(u, 'kill')}><Icon name="close" size={13} /> Force quit</button>}
      </div>
      {file !== null && <pre className="mg-file">{file}</pre>}
    </div>
  )
}
