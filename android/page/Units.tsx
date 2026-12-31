/** What Linux runs by itself. */
import { useEffect, useMemo, useState } from 'react'
import { say } from '../../src/language'
import { backend, toSshError } from '../../src/backend'
import { bytes, span } from '../../src/format'
import { changeUnit, deviceNow, readAllUnits, useManager } from '../../src/manager'
import { knownFor, type Unit } from '../../src/probe/units'
import { usePageVisible, useSeldom } from '../../src/pace'
import { useApp } from '../../src/store'
import { Icon } from '../../src/ui/icons'
import { open } from './nav'
import { Badge, Bar, Chips, Empty, Facts, Group, IconButton, Next, Row, Scroll, Spinner, SwitchRow } from './parts'
import { useReading } from './Refresh'

type View = 'running' | 'failed' | 'added' | 'off' | 'all'
const VIEWS: { value: View; name: string; of: (u: Unit) => boolean }[] = [
  { value: 'running', name: say('services.running'), of: (u) => u.state === 'running' || u.state === 'starting' }, { value: 'failed', name: say('services.failed'), of: (u) => u.state === 'failed' },
  { value: 'added', name: say('systemServices.addedBy'), of: (u) => u.added }, { value: 'off', name: say('systemServices.notRunning'), of: (u) => u.state === 'stopped' || u.state === 'done' }, { value: 'all', name: say('processes.all'), of: () => true },
]
const WORD: Record<Unit['state'], string> = { running: say('systemServices.runs'), done: say('systemServices.didWork'), starting: say('units.changing'), failed: say('services.failed'), stopped: say('units.stopped') }
const DOT: Record<Unit['state'], string> = { running: 'is-running', done: 'is-stopped', starting: 'is-waiting', failed: 'is-failed', stopped: 'is-stopped' }

export function UnitsPage() {
  const { units, problem } = useManager()
  const [view, setView] = useState<View>('running')
  const [words, setWords] = useState('')
  const pace = useReading('units', readAllUnits)
  const find = words.trim().toLowerCase()
  const shown = useMemo(() => (units ?? []).filter((u) => (find ? `${u.name} ${u.title} ${knownFor(u.name)?.is ?? ''}`.toLowerCase().includes(find) : VIEWS.find((v) => v.value === view)!.of(u))), [units, view, find])
  const count = (v: (typeof VIEWS)[number]) => units?.filter(v.of).length ?? 0
  const failed = count(VIEWS[1]!)
  return (
    <>
      <Bar title={say('services.systemServices')}><IconButton icon="log" label={say('logs.logSystem')} onClick={() => open({ is: 'logs', unit: '' })} /></Bar>
      <Scroll onRefresh={readAllUnits}>
        {pace}
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!units ? !problem && <Spinner text={say('systemServices.readingWhatRunsBackground')} /> : (
          <>
            <p className={failed ? 'verdict bad' : 'verdict'}><b>{failed ? say('units.failed', { failed }) : say('systemServices.systemHealthy')}</b><span>{say('units.runInBackground', { n: count(VIEWS[0]!) })}</span></p>
            <label className="search-box"><input type="search" placeholder={say('systemServices.searchServices')} value={words} autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" onChange={(e) => setWords(e.target.value)} /></label>
            {!find && <div className="after-search"><Chips turns label={say('systemServices.whichServices')} value={view} onChange={setView} options={VIEWS.map((v) => ({ value: v.value, name: `${v.name} ${count(v)}` }))} /></div>}
            {shown.length > 0 ? (
              <div className={find ? 'card list after-search' : 'card list'}>{shown.map((u) => (
                <Row key={u.id} lead={<i className={`dot ${DOT[u.state]}`} />} title={u.name} note={knownFor(u.name)?.is ?? u.title} end={<small>{u.memory ? bytes(u.memory, 1024) : u.state === 'running' ? '' : WORD[u.state]}</small>} onClick={() => open({ is: 'unit', name: u.id })} />
              ))}</div>
            ) : <Empty icon={view === 'failed' && !find ? 'check' : 'search'} title={find ? say('systemServices.noServiceMatches') : view === 'failed' ? say('systemServices.nothingFailed') : say('systemServices.nothingHere')} />}
          </>
        )}
      </Scroll>
    </>
  )
}

export function UnitPage({ id }: { id: string }) {
  const u = useManager((s) => s.units?.find((x) => x.id === id))
  const busy = useManager((s) => s.busy.has(id))
  const [file, setFile] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useSeldom('units', readAllUnits, usePageVisible())
  useEffect(() => {
    let mine = true
    backend.tool({ id: useApp.getState().device!.id, as: null }, 'unit-file', [id]).then((t) => mine && setFile(t), (e) => mine && setProblem(toSshError(e).message))
    return () => void (mine = false)
  }, [id])
  const title = id.replace(/\.service$/, '')
  if (!u) return <><Bar title={title} /><Spinner text={say('newService.readingService')} /></>
  const known = knownFor(u.name)
  const on = u.state === 'running' || u.state === 'starting'
  return (
    <>
      <Bar title={title} note={<><i className={`dot ${DOT[u.state]}`} />{u.since === null ? WORD[u.state] : say(u.state === 'running' ? 'units.stateFor' : 'units.stateSince', { state: WORD[u.state], span: span(deviceNow() - u.since) })}</>} />
      <Scroll onRefresh={readAllUnits}>
        {u.why && <p className="problem">{u.why}.</p>}
        <p className="lead">{known?.is ?? u.title}.{known?.loss && <small>{say('units.withoutIt', { loss: known.loss })}</small>}</p>
        <div className="card list">
          <SwitchRow lead={<Badge icon="power" tint="green" />} title={say('systemServices.startsWithDevice')} note={u.boot === 'fixed' ? say('systemServices.systemDecidesWhenStarts') : u.boot === 'blocked' ? say('units.somebodyBlockedSoCant') : undefined} on={u.boot === 'on'} disabled={busy || u.boot === 'fixed' || u.boot === 'blocked'} onChange={(to) => void changeUnit(u, to ? 'on' : 'off')} />
          <Row lead={<Badge icon="log" tint="slate" />} title={say('jobs.itsLog')} end={<Next />} onClick={() => open({ is: 'logs', unit: u.id })} />
          {u.added && u.file && <Row lead={<Badge icon="edit" tint="amber" />} title={say('units.editFile')} note={u.file} end={<Next />} onClick={() => open({ is: 'editor', path: u.file!, as: 'root' })} />}
          {on && u.pid && <Row lead={<Badge icon="close" tint="brick" />} title={say('monitor.forceQuit')} bad onClick={busy ? undefined : () => void changeUnit(u, 'kill')} />}
        </div>
        <Group title={say('units.details')}><Facts facts={[[say('bluetooth.name'), u.title], [say('jobForm.runsAs'), u.user], [say('units.memory'), u.memory !== null && bytes(u.memory, 1024)], [say('systemServices.process'), u.pid && String(u.pid)], [say('systemServices.restarts'), u.restarts > 0 && String(u.restarts)], [say('processPanel.startedBy'), u.startedBy], [say('kinds.file'), u.file, true]]} /></Group>
        <Group title={say('units.itsFile')}>{file !== null ? <pre className="shown-text">{file}</pre> : problem ? <p className="problem">{problem}</p> : <Spinner />}</Group>
      </Scroll>
      <footer className="thumb two">
        {on ? <><button className="soft" disabled={busy} onClick={() => void changeUnit(u, 'stop')}><Icon name="stop" size={22} />{say('devicePicker.stop')}</button><button className="strong" disabled={busy} onClick={() => void changeUnit(u, 'restart')}>{busy ? <i className="spinner" /> : <Icon name="refresh" size={22} />}{say('systemServices.restart')}</button></>
          : <button className="strong" disabled={busy || u.boot === 'blocked'} onClick={() => void changeUnit(u, 'start')}>{busy ? <i className="spinner" /> : <Icon name="play" size={22} />}{say('systemServices.start')}</button>}
      </footer>
    </>
  )
}
