import { useCallback, useMemo, useRef, useState } from 'react'
import { rich, say } from '../../language'
import { age, deviceTime, since } from '../../format'
import { changeCron, changeTask, changeTimer, pauseCron, readAllTasks, showLog, useManager } from '../../manager'
import { jobsAt, type Job } from '../../probe/read'
import { fromCalendar, runsWithin, sayWhen, toCron, type SystemTimer, type Task } from '../../probe/tasks'
import { showMenu, useApp } from '../../store'
import { useNow } from '../Desktop'
import { Icon } from '../icons'
import { Switch } from '../settings/parts'
import { Empty, Hero, Loading, Trouble, useReading } from './shared'
import { JobForm } from './JobForm'

const TONES = ['a', 'b', 'c', 'd', 'e', 'f']

/** Shows the lines in /etc too, which the system and its programs set up. */
const SYSTEM_JOBS = 'systemJobs'

export function Scheduled() {
  const info = useApp((s) => s.info)!
  const takenAt = useApp((s) => s.takenAt)
  const { tasks, timers } = useManager()
  const [form, setForm] = useState<{ line?: Job; task?: Task } | null>(null)
  const [system, setSystem] = useState(() => localStorage.getItem(SYSTEM_JOBS) === 'yes')
  // The form takes the place of the list. Back in the list, it is where it was.
  const scrolled = useRef(0)
  const page = useCallback((el: HTMLDivElement | null) => { if (el) el.scrollTop = scrolled.current }, [])
  const pace = useReading('jobs', readAllTasks)
  const now = info.clock.now + (useNow(5_000) - takenAt)
  if (form) return <JobForm {...form} close={() => setForm(null)} />

  const mine = (tasks ?? []).filter((t) => t.id.startsWith('job-'))
  const all = jobsAt(info, now).filter((j) => j.group !== 'timers' && j.schedule !== '@reboot')
  const ofSystem = all.filter((j) => j.group === 'system').length
  const cron = system ? all : all.filter((j) => j.group !== 'system')
  // What runs next comes first, and what is paused last.
  const jobs = [
    ...mine.map((t) => ({ id: t.id, title: t.title, next: t.on ? t.next : null, row: <JobRow key={t.id} task={t} now={now} edit={() => setForm({ task: t })} /> })),
    ...cron.map((j) => ({ id: j.id, title: j.title, next: j.next, row: <JobRow key={j.id} line={j} now={now} edit={() => setForm({ line: j })} /> })),
  ].sort((a, b) => (a.next ?? Infinity) - (b.next ?? Infinity) || a.title.localeCompare(b.title))
  const first = jobs.find((j) => j.next)
  const bad = mine.filter((t) => t.last && !t.last.ok).length
  function showSystem(on: boolean) {
    setSystem(on)
    localStorage.setItem(SYSTEM_JOBS, on ? 'yes' : 'no')
  }
  return (
    <>
      {pace}
      <div className="sm-page mg-jobs" ref={page} onScroll={(e) => (scrolled.current = e.currentTarget.scrollTop)}>
        <div className="mg-stay">
          <Trouble />
          <Hero tone="indigo" icon="clock" title={first ? <>{rich('scheduled.nextJob', { span: since(Math.max(0, first.next! - now)), mark: (words) => <b className="mg-count">{words}</b> })}</> : say('scheduled.letDeviceDo')}
            about={first ? say('scheduled.at', { title: first.title, next: deviceTime(first.next!, info.clock, { hour: '2-digit', minute: '2-digit' }) }) : say('scheduled.jobRunsByItself')}
            below={<Day mine={mine} cron={cron} now={now} />}>
            <button className="sm-go mg-light" onClick={() => setForm({})}><Icon name="plus" size={15} /> {say('scheduled.newJob')}</button>
          </Hero>
        </div>
        {!tasks ? <Loading text={say('scheduled.readingJobs')} /> : (
          <>
            <div className="sm-bar">
              <h3>{say('scheduled.yourJobs')}{bad > 0 && <span className="mg-tag bad">{say('scheduled.failedJobs', { n: bad })}</span>}</h3>
              {ofSystem > 0 && <label className="mg-system"><span>{say('scheduled.systemCronJobs', { ofSystem })}</span><Switch on={system} label={say('scheduled.showSystemCronJobs')} onChange={showSystem} /></label>}
            </div>
            {jobs.length === 0 ? <Empty icon="clock" title={say('scheduled.noJobsYet')} text={say('scheduled.copyFilesNightWater')}><button className="sm-go" onClick={() => setForm({})}>{say('scheduled.makeFirstOne')}</button></Empty>
              : <ul className="mg-list">{jobs.map((j) => j.row)}</ul>}
            {!info.sawOtherUsers && <p className="hint">{say('scheduled.jobsOtherUsersDont')}</p>}
            {timers.length > 0 && <Timers timers={timers} now={now} />}
          </>
        )}
      </div>
    </>
  )
}

/** The next 24 hours, a lane for each job. */
function Day({ mine, cron, now }: { mine: Task[]; cron: Job[]; now: number }) {
  const clock = useApp((s) => s.info!.clock)
  const offset = clock.offsetMinutes * 60_000
  const minute = Math.floor(now / 60_000)
  const lanes = useMemo(() => {
    const all = [...mine.filter((t) => t.on && t.when).map((t) => ({ title: t.title, cron: toCron(t.when!), next: t.next })), ...cron.filter((j) => !j.paused).map((j) => ({ title: j.title, cron: j.schedule, next: j.next }))]
    const at = minute * 60_000
    return all.map((l) => ({ title: l.title, runs: l.cron ? runsWithin(l.cron, at + offset, 24).map((r) => (r - offset - at) / 86_400_000) : l.next && l.next - at < 86_400_000 ? [(l.next - at) / 86_400_000] : [] })).filter((l) => l.runs.length).slice(0, 6)
  }, [mine, cron, minute, offset])
  if (lanes.length === 0) return null
  const hours = Array.from({ length: 8 }, (_, i) => {
    const first = Math.ceil((now + offset) / 10_800_000) * 10_800_000
    const at = first + i * 10_800_000
    return { left: (at - offset - now) / 86_400_000, name: new Date(at).getUTCHours() }
  }).filter((h) => h.left < 0.985)
  return (
    <div className="mg-day" role="img" aria-label={say('scheduled.jobsNext24Hours', { value: lanes.map((l) => say('scheduled.jobTimes', { title: l.title, n: l.runs.length })).join('; ') })}>
      <div className="mg-lanes">
        {hours.map((h) => <u key={h.left} style={{ left: `${h.left * 100}%` }}><small>{String(h.name).padStart(2, '0')}</small></u>)}
        {lanes.map((l, i) => (
          <div key={`${l.title}${i}`} className={`mg-lane ${TONES[i]}`} title={l.title}>
            {l.runs.length > 60 ? <s /> : l.runs.map((r, n) => <i key={n} className={n === 0 ? 'next' : undefined} style={{ left: `${r * 100}%`, animationDelay: `${Math.round(r * 500) + i * 50}ms` }} />)}
          </div>
        ))}
      </div>
      <div className="mg-legend">{lanes.map((l, i) => <span key={`${l.title}${i}`} className={TONES[i]}><i />{l.title}</span>)}</div>
    </div>
  )
}

/** A script that runs when the Pi starts. */
export function TaskCard({ task: t, now, edit }: { task: Task; now: number; edit: () => void }) {
  const busy = useManager((s) => s.busy.has(t.id))
  const unit = `pi-remote-${t.id}.service`
  const menu = [
    { label: say('scheduled.edit'), run: edit }, { label: say('scheduled.showLog'), run: () => showLog(unit) }, null,
    { label: t.on ? say('scheduled.turnOff') : say('scheduled.turnOn'), run: () => void changeTask(t, t.on ? 'off' : 'on') },
    { label: say('scheduled.delete'), run: () => void changeTask(t, 'delete') },
  ]
  return (
    <li className={`mg-card${t.on ? '' : ' paused'}${t.running ? ' running' : ''}`} onContextMenu={(e) => showMenu(e, menu)}>
      <header>
        <button className="mg-name" onClick={edit}><b>{t.title}</b><small>{say(t.net ? 'scheduled.onceNetworkAs' : 'scheduled.startAs', { user: t.user })}</small></button>
        <Switch on={t.on} label={say(t.on ? 'scheduled.turnOffJob' : 'scheduled.turnOnJob', { title: t.title })} disabled={busy} onChange={(on) => void changeTask(t, on ? 'on' : 'off')} />
      </header>
      <div className="mg-result">
        {t.running ? <span className="mg-badge run"><span className="spinner" />{say('scheduled.runsNow')}</span>
          : t.last ? <span className={t.last.ok ? 'mg-badge good' : 'mg-badge bad'}><Icon name={t.last.ok ? 'check' : 'warning'} size={13} />{t.last.ok ? say('scheduled.worked') : say('scheduled.failedWithError', { code: t.last.code })}{t.last.at !== null && `, ${age(now - t.last.at)}`}</span>
            : <span className="mg-badge">{say('scheduled.didNotRunYet')}</span>}
      </div>
      <footer>
        {t.running ? <button disabled={busy} onClick={() => void changeTask(t, 'stop')}><Icon name="stop" size={14} /> {say('scheduled.stop')}</button> : <button disabled={busy} onClick={() => void changeTask(t, 'run')}><Icon name="play" size={14} /> {say('scheduled.runNow')}</button>}
        <button onClick={() => showLog(unit)}><Icon name="log" size={14} /> {say('scheduled.log')}</button>
        <button onClick={edit}><Icon name="edit" size={14} /> {say('scheduled.edit')}</button>
        <button className="bad" aria-label={say('scheduled.delete2', { title: t.title })} title={say('scheduled.delete3')} disabled={busy} onClick={() => void changeTask(t, 'delete')}><Icon name="trash" size={14} /></button>
      </footer>
    </li>
  )
}

/** Lines that run the scripts of a whole folder belong to the system and stay as they are. */
const canChange = (j: Job) => j.line !== null && j.scripts.length === 0

/** A job in one row, the same for both kinds. Only timers know how a run went, and can run at once. */
function JobRow({ task: t, line: j, now, edit }: { task?: Task; line?: Job; now: number; edit: () => void }) {
  const clock = useApp((s) => s.info!.clock)
  const job = (t ?? j)!
  const busy = useManager((s) => s.busy.has(job.id))
  const own = !j || canChange(j)
  const on = t ? t.on : !j!.paused
  const unit = `pi-remote-${job.id}.service`
  const turn = () => void (t ? changeTask(t, on ? 'off' : 'on') : pauseCron(j!))
  const remove = () => void (t ? changeTask(t, 'delete') : changeCron(j!, ''))
  const menu = [
    { label: say('scheduled.edit'), run: edit }, ...(t ? [{ label: t.running ? say('scheduled.stop') : say('scheduled.runNow'), run: () => void changeTask(t, t.running ? 'stop' : 'run') }, { label: say('scheduled.showLog'), run: () => showLog(unit) }] : []), null,
    { label: on ? say('scheduled.pause') : say('scheduled.goOn'), run: turn }, { label: say('scheduled.delete'), run: remove },
  ]
  const about = t ? (t.when ? sayWhen(t.when) : say('scheduled.noSetTime')) : j!.when
  return (
    <li className={`mg-row mg-job${on ? '' : ' paused'}`} onContextMenu={own ? (e) => showMenu(e, menu) : undefined}>
      <div className="mg-line">
        <button className="mg-name" disabled={!own} title={j?.command} onClick={edit}><b>{job.title}{j?.group === 'system' && <span className="mg-tag own">{say('scheduled.system')}</span>}</b><small>{about}{job.user ? `, ${say('scheduled.as', { user: job.user })}` : ''}</small></button>
        {t && (t.running ? <span className="mg-badge run"><span className="spinner" />{say('scheduled.runsNow')}</span>
          : t.last && <span className={t.last.ok ? 'mg-badge good' : 'mg-badge bad'} title={t.last.ok ? undefined : say('scheduled.failedWithError', { code: t.last.code })}><Icon name={t.last.ok ? 'check' : 'warning'} size={13} />{t.last.ok ? say('scheduled.worked') : say('scheduled.failed')}{t.last.at !== null && `, ${age(now - t.last.at)}`}</span>)}
        <span className="mg-word" title={on && job.next ? deviceTime(job.next, clock, { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : undefined}>{!on ? say('scheduled.paused') : job.next ? say('scheduled.inSpan', { span: since(Math.max(0, job.next - now)) }) : ''}</span>
        <span className="mg-acts" aria-busy={busy}>
          {busy ? <span className="spinner" /> : own && <>
            {t && <>
              <button title={t.running ? say('scheduled.stop') : say('scheduled.runNow')} aria-label={t.running ? say('scheduled.stop2', { title: t.title }) : say('scheduled.runNow2', { title: t.title })} onClick={() => void changeTask(t, t.running ? 'stop' : 'run')}><Icon name={t.running ? 'stop' : 'play'} size={15} /></button>
              <button title={say('scheduled.log')} aria-label={say('scheduled.logOf', { title: t.title })} onClick={() => showLog(unit)}><Icon name="log" size={15} /></button>
            </>}
            <button title={say('scheduled.edit')} aria-label={say('scheduled.edit2', { title: job.title })} onClick={edit}><Icon name="edit" size={15} /></button>
            <button title={say('scheduled.delete3')} aria-label={say('scheduled.delete2', { title: job.title })} onClick={remove}><Icon name="trash" size={15} /></button>
          </>}
        </span>
        <span className="mg-turn">{own && <Switch on={on} label={on ? say('scheduled.pause2', { title: job.title }) : say('scheduled.goWith', { title: job.title })} disabled={busy} onChange={turn} />}</span>
      </div>
    </li>
  )
}

export function CronRow({ job: j, now, edit }: { job: Job; now: number; edit: () => void }) {
  const busy = useManager((s) => s.busy.has(j.id))
  const own = canChange(j)
  return (
    <li className={`mg-row${j.paused ? ' paused' : ''}`}>
      <div className="mg-line cron">
        <button className="mg-name" disabled={!own} onClick={edit}><b>{j.title}</b><small>{j.when}{j.user ? `, ${say('scheduled.as', { user: j.user })}` : ''} · {j.source}</small></button>
        <span className="mg-word">{j.paused ? say('scheduled.paused') : j.next ? say('scheduled.inSpan', { span: since(Math.max(0, j.next - now)) }) : ''}</span>
        <span className="mg-acts" aria-busy={busy}>
          {busy ? <span className="spinner" /> : own && <>
            <button title={j.paused ? say('scheduled.goOn') : say('scheduled.pause')} aria-label={say(j.paused ? 'scheduled.goWith' : 'scheduled.pause2', { title: j.title })} onClick={() => void pauseCron(j)}><Icon name={j.paused ? 'play' : 'pause'} size={15} /></button>
            <button title={say('scheduled.edit')} aria-label={say('scheduled.edit2', { title: j.title })} onClick={edit}><Icon name="edit" size={15} /></button>
            <button title={say('scheduled.delete3')} aria-label={say('scheduled.delete2', { title: j.title })} onClick={() => void changeCron(j, '')}><Icon name="trash" size={15} /></button>
          </>}
        </span>
      </div>
    </li>
  )
}

function Timers({ timers, now }: { timers: SystemTimer[]; now: number }) {
  const [open, setOpen] = useState(false)
  const busy = useManager((s) => s.busy)
  return (
    <>
      <button className="mg-fold" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="chevron" size={13} /><b>{say('scheduled.timersSystem')}</b><small>{say('scheduled.updatesCleaningUpLike', { n: timers.length })}</small></button>
      {open && (
        <ul className="mg-list">{timers.map((t) => {
          const calendar = fromCalendar(t.when)
          return (
            <li key={t.id} className={`mg-row${t.on ? '' : ' paused'}`}>
              <div className="mg-line cron">
                <span className="mg-name"><b>{t.title}</b><small>{calendar.every === 'own' ? t.when : sayWhen(calendar)}</small></span>
                <span className="mg-word">{t.on && t.next ? say('scheduled.inSpan', { span: since(Math.max(0, t.next - now)) }) : t.on ? '' : say('scheduled.off')}</span>
                <span className="mg-acts">{busy.has(t.id) ? <span className="spinner" /> : <button title={say('scheduled.runNow')} aria-label={say('scheduled.runNow2', { title: t.title })} onClick={() => void changeTimer(t, 'run')}><Icon name="play" size={15} /></button>}</span>
                <Switch on={t.on} label={t.title} disabled={busy.has(t.id)} onChange={(on) => void changeTimer(t, on ? 'on' : 'off')} />
              </div>
            </li>
          )
        })}</ul>
      )}
    </>
  )
}
