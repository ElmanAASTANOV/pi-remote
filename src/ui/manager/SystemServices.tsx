import { useMemo, useState, type MouseEvent } from 'react'
import { say } from '../../language'
import { toSshError, backend } from '../../backend'
import { age, bytes } from '../../format'
import { changeUnit, deviceNow, readAllUnits, showLog, useManager } from '../../manager'
import { knownFor, type Unit } from '../../probe/units'
import { openApp, showMenu, tell, useApp } from '../../store'
import { Icon } from '../icons'
import { Switch } from '../settings/parts'
import { Empty, Hero, Loading, Trouble, useReading } from './shared'

const VIEWS = [
  { id: 'running', name: say('systemServices.running'), of: (u: Unit) => u.state === 'running' || u.state === 'starting' },
  { id: 'failed', name: say('systemServices.failed'), of: (u: Unit) => u.state === 'failed' },
  { id: 'added', name: say('systemServices.addedBy'), of: (u: Unit) => u.added },
  { id: 'off', name: say('systemServices.notRunning'), of: (u: Unit) => u.state === 'stopped' || u.state === 'done' },
  { id: 'all', name: say('systemServices.all'), of: () => true },
] as const
type View = (typeof VIEWS)[number]['id']

const WORD: Record<Unit['state'], string> = { running: say('systemServices.runs'), done: say('systemServices.didWork'), starting: say('systemServices.changing'), failed: say('systemServices.failed'), stopped: say('systemServices.stopped') }
const LIGHT: Record<Unit['state'], string> = { running: say('systemServices.lightRuns'), done: say('systemServices.lightDone'), starting: say('systemServices.lightChanging'), failed: say('systemServices.lightFailed'), stopped: say('systemServices.lightStopped') }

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
        <Hero tone={failed ? 'red' : 'slate'} icon="gear" title={!units ? say('systemServices.servicesSystem') : failed ? say('systemServices.failedMany', { n: failed }) : say('systemServices.systemHealthy')}
          about={units ? say('systemServices.servicesRunBackgroundMost', { of: count(VIEWS[0].of) }) : say('systemServices.readingWhatRunsBackground')}
          below={units && <Pulse units={units} pick={(name) => { setWords(''); setView('all'); setOpen(name); requestAnimationFrame(() => document.getElementById(`unit-${name}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })) }} />} />
        <div className="mg-bar">
          <div className="mg-chips" role="tablist" aria-label={say('systemServices.whichServices')}>
            {VIEWS.map((v) => <button key={v.id} role="tab" aria-selected={!find && view === v.id} className={v.id === 'failed' && failed ? 'bad' : undefined} onClick={() => { setWords(''); setView(v.id) }}>{v.name}<small>{count(v.of)}</small></button>)}
          </div>
          <label className="search"><Icon name="search" size={15} /><input type="search" placeholder={say('systemServices.searchServices')} value={words} onChange={(e) => setWords(e.target.value)} /></label>
        </div>
        {!units ? <Loading text={say('systemServices.readingServices')} /> : shown.length === 0 ? (
          <Empty icon={view === 'failed' && !find ? 'check' : 'search'} title={find ? say('systemServices.noServiceMatches') : view === 'failed' ? say('systemServices.nothingFailed') : say('systemServices.nothingHere')} text={find ? say('systemServices.tryAnotherWord') : view === 'added' ? say('systemServices.servicesSomebodyAddsEtc') : say('systemServices.allAsShouldBe')} />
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
      {units.map((u, i) => <i key={u.id} className={u.state} title={say('systemServices.lightOf', { name: u.name, state: LIGHT[u.state] })} style={{ animationDelay: `${Math.min(i * 9, 700)}ms` }} onClick={() => pick(u.name)} />)}
    </div>
  )
}

function Row({ unit: u, most, open, toggle }: { unit: Unit; most: number; open: boolean; toggle: () => void }) {
  const busy = useManager((s) => s.busy.has(u.id))
  const known = knownFor(u.name)
  const on = u.state === 'running' || u.state === 'starting'
  const act = (what: Parameters<typeof changeUnit>[1]) => (e: MouseEvent) => { e.stopPropagation(); void changeUnit(u, what) }
  const menu = (e: MouseEvent) => showMenu(e, [
    { label: say('systemServices.showLog'), run: () => showLog(u.id) },
    null,
    { label: on ? say('systemServices.stop') : say('systemServices.start'), run: () => void changeUnit(u, on ? 'stop' : 'start') },
    { label: say('systemServices.restart'), disabled: !on, run: () => void changeUnit(u, 'restart') },
    { label: say('systemServices.forceQuit'), disabled: !u.pid, run: () => void changeUnit(u, 'kill') },
  ])
  return (
    <li id={`unit-${u.name}`} className={`mg-row is-${u.state}${open ? ' open' : ''}`} onContextMenu={menu}>
      <div className="mg-line" onClick={toggle}>
        <span className={`mg-dot ${u.state}`} />
        <button className="mg-name" aria-expanded={open}><b>{u.name}{known?.wayIn && <span className="mg-tag">{say('systemServices.wayIn')}</span>}{u.added && <span className="mg-tag own">{say('systemServices.added')}</span>}</b><small>{known?.is ?? u.title}</small></button>
        {u.memory ? <span className="mg-mem" title={say('systemServices.memoryUses')}><i><u style={{ transform: `scaleX(${Math.max(0.03, u.memory / most)})` }} /></i><small>{bytes(u.memory, 1024)}</small></span> : <span className="mg-word">{WORD[u.state]}</span>}
        <span className="mg-acts" aria-busy={busy}>
          {busy ? <span className="spinner" /> : on
            ? <><button title={say('systemServices.restart')} aria-label={say('systemServices.restart2', { name: u.name })} onClick={act('restart')}><Icon name="refresh" size={15} /></button><button title={say('systemServices.stop2')} aria-label={say('systemServices.stop3', { name: u.name })} onClick={act('stop')}><Icon name="stop" size={15} /></button></>
            : <button title={say('systemServices.start')} aria-label={say('systemServices.start2', { name: u.name })} disabled={u.boot === 'blocked'} onClick={act('start')}><Icon name="play" size={15} /></button>}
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
      <p>{known?.loss ? say('systemServices.withoutIt', { title: u.title, loss: known.loss }) : u.title}</p>
      <dl>
        <div><dt>{say('systemServices.state')}</dt><dd>{u.since === null ? WORD[u.state] : say('systemServices.since', { state: WORD[u.state], time: age(deviceNow() - u.since) })}</dd></div>
        <div><dt>{say('systemServices.runsAs')}</dt><dd>{u.user}</dd></div>
        {u.pid && <div><dt>{say('systemServices.process')}</dt><dd>{u.pid}</dd></div>}
        {u.restarts > 0 && <div><dt>{say('systemServices.restarts')}</dt><dd>{u.restarts}</dd></div>}
        {u.startedBy && <div><dt>{say('systemServices.startedBy')}</dt><dd>{u.startedBy}</dd></div>}
      </dl>
      <div className="mg-foot">
        <label className="mg-boot">
          <Switch on={u.boot === 'on'} label={say('systemServices.startWithDevice', { name: u.name })} disabled={busy || u.boot === 'fixed' || u.boot === 'blocked'} onChange={(to) => void changeUnit(u, to ? 'on' : 'off')} />
          <span>{u.boot === 'fixed' ? say('systemServices.systemDecidesWhenStarts') : u.boot === 'blocked' ? say('systemServices.somebodyBlockedSoCant') : say('systemServices.startsWithDevice')}</span>
        </label>
        <button onClick={() => showLog(u.id)}><Icon name="log" size={14} /> {say('systemServices.log')}</button>
        <button onClick={read}><Icon name="file" size={14} /> {file === null ? say('systemServices.showFile') : say('systemServices.hideFile')}</button>
        {u.added && u.file && <button onClick={() => openApp('editor', false, u.file, 'root')}><Icon name="edit" size={14} /> {say('systemServices.edit')}</button>}
        {on && u.pid && <button className="bad" disabled={busy} onClick={() => void changeUnit(u, 'kill')}><Icon name="close" size={13} /> {say('systemServices.forceQuit2')}</button>}
      </div>
      {file !== null && <pre className="mg-file">{file}</pre>}
    </div>
  )
}
