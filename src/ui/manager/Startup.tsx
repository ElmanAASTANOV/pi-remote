import { useEffect, useState } from 'react'
import { digits, rich, say } from '../../language'
import { readAllTasks, readLastBoot, useManager } from '../../manager'
import { jobsAt, type Job } from '../../probe/read'
import type { BootTimes, Task } from '../../probe/tasks'
import { openApp, useApp } from '../../store'
import { useNow } from '../Desktop'
import { Icon } from '../icons'
import { JobForm } from './JobForm'
import { CronRow, TaskCard } from './Scheduled'
import { Empty, Hero, Loading, Trouble, useReading } from './shared'
import { TaskForm } from './TaskForm'

const seconds = (s: number) => (s >= 60 ? say('startup.minS', { name: Math.floor(s / 60), name2: Math.round(s % 60) }) : `${s < 10 ? digits(s, 1) : Math.round(s)} s`)

export function Startup() {
  const info = useApp((s) => s.info)!
  const takenAt = useApp((s) => s.takenAt)
  const { tasks, boot } = useManager()
  const [form, setForm] = useState<Task | 'new' | null>(null)
  const [line, setLine] = useState<Job | null>(null)
  const pace = useReading('startup', readAllTasks)
  useEffect(() => void readLastBoot(), [])
  const now = info.clock.now + (useNow(5_000) - takenAt)
  if (line) return <JobForm line={line} close={() => setLine(null)} />
  if (form) return <TaskForm task={form === 'new' ? null : form} close={() => setForm(null)} />
  const mine = (tasks ?? []).filter((t) => t.id.startsWith('startup-'))
  const lines = jobsAt(info, now).filter((j) => j.schedule === '@reboot')
  const total = boot?.parts.reduce((all, p) => all + p.seconds, 0) ?? 0
  return (
    <>
      {pace}
      <div className="sm-page">
        <Trouble />
        <Hero tone="green" icon="power" title={total ? <>{rich('startup.deviceWasReady', { total: seconds(total), mark: (words) => <b className="mg-count">{words}</b> })}</> : say('startup.whenDeviceStarts')} about={say('startup.theseScriptsRunBy')}
          below={boot && total > 0 && <Rail boot={boot} total={total} />}>
          <button className="sm-go mg-light" onClick={() => setForm('new')}><Icon name="plus" size={15} /> {say('startup.newScript')}</button>
        </Hero>
        {!tasks ? <Loading text={say('startup.readingScripts')} /> : (
          <>
            <div className="sm-bar"><h3>{say('startup.yourScripts')}</h3></div>
            {mine.length === 0 ? <Empty icon="power" title={say('startup.nothingRunsStartupYet')} text={say('startup.turnLightsConnectDisk')}><button className="sm-go" onClick={() => setForm('new')}>{say('startup.addScript')}</button></Empty>
              : <ul className="mg-cards">{mine.map((t) => <TaskCard key={t.id} task={t} now={now} edit={() => setForm(t)} />)}</ul>}
            {lines.length > 0 && <><div className="sm-bar"><h3>{say('startup.inCron')}</h3></div><ul className="mg-list">{lines.map((j) => <CronRow key={j.id} job={j} now={now} edit={() => setLine(j)} />)}</ul></>}
            {boot && boot.rc.length > 0 && (
              <div className="sm-strip"><Icon name="file" size={16} /><span>{say('startup.rcLocal', { n: boot.rc.length })}</span><button onClick={() => openApp('editor', false, '/etc/rc.local', 'root')}>{say('startup.edit')}</button></div>
            )}
            {boot && boot.slowest.length > 0 && <Slowest boot={boot} />}
          </>
        )}
      </div>
    </>
  )
}

/** The last start from left to right, with a light that runs along it once. */
function Rail({ boot, total }: { boot: BootTimes; total: number }) {
  return (
    <div className="mg-rail" role="img" aria-label={boot.parts.map((p) => `${p.name} ${seconds(p.seconds)}`).join(', ')}>
      {boot.parts.map((p, i) => <div key={p.name} style={{ flexGrow: Math.max(p.seconds / total, 0.14) }}><i style={{ animationDelay: `${i * 260}ms` }} /><b>{p.name}</b><small>{seconds(p.seconds)}</small></div>)}
      <span className="mg-flag"><Icon name="check" size={14} /></span>
    </div>
  )
}

function Slowest({ boot }: { boot: BootTimes }) {
  const most = Math.max(...boot.slowest.map((s) => s.seconds))
  return (
    <>
      <div className="sm-bar"><h3>{say('startup.whatTookLongest')}</h3><small>{say('startup.manyTheseStartSide')}</small></div>
      <ul className="mg-slow">{boot.slowest.slice(0, 8).map((s, i) => <li key={s.name}><span title={s.name}>{s.name.replace(/\.service$/, '')}</span><i><u style={{ transform: `scaleX(${s.seconds / most})`, animationDelay: `${i * 50}ms` }} /></i><small>{seconds(s.seconds)}</small></li>)}</ul>
    </>
  )
}
