import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { age, deviceTime, span } from '../../format'
import { changeCron, changeTask, changeTimer, pauseCron, readAllTasks, showLog, useManager } from '../../manager'
import { describeSchedule, parseSchedule } from '../../probe/cron'
import { jobsAt, type Job } from '../../probe/read'
import { fromCalendar, runsWithin, sayWhen, toCron, type SystemTimer, type Task } from '../../probe/tasks'
import { showMenu, useApp } from '../../store'
import { useNow } from '../Desktop'
import { Icon } from '../icons'
import { OverAll, Switch } from '../settings/parts'
import { Empty, Hero, Loading, Trouble, useReading } from './shared'
import { CronForm } from './CronForm'
import { TaskForm } from './TaskForm'

const TONES = ['a', 'b', 'c', 'd', 'e', 'f']

export function Scheduled() {
  const info = useApp((s) => s.info)!
  const takenAt = useApp((s) => s.takenAt)
  const { tasks, timers } = useManager()
  const [form, setForm] = useState<Task | 'new' | null>(null)
  const [line, setLine] = useState<Job | null>(null)
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState(false)
  useReading(readAllTasks, 15)
  const now = info.clock.now + (useNow(5_000) - takenAt)
  if (adding) return <CronForm close={(done) => { setAdding(false); setAdded(done) }} />
  if (form) return <TaskForm kind="job" task={form === 'new' ? null : form} close={() => setForm(null)} />

  const mine = (tasks ?? []).filter((t) => t.id.startsWith('job-'))
  const cron = jobsAt(info, now).filter((j) => j.group !== 'timers' && j.schedule !== '@reboot')
  const nextTask = [...mine.filter((t) => t.on && t.next).map((t) => ({ title: t.title, next: t.next! })), ...cron.filter((j) => j.next).map((j) => ({ title: j.title, next: j.next! }))].sort((a, b) => a.next - b.next)[0]
  const bad = mine.filter((t) => t.last && !t.last.ok).length
  return (
    <div className="sm-page">
      <Trouble />
      <Hero tone="indigo" icon="clock" title={nextTask ? <>Next job in <b className="mg-count">{span(Math.max(0, nextTask.next - now))}</b></> : 'Let the Pi do it for you'}
        about={nextTask ? `${nextTask.title}, at ${deviceTime(nextTask.next, info.clock, { hour: '2-digit', minute: '2-digit' })}` : 'A job runs by itself at the time you choose.'}
        below={<Day mine={mine} cron={cron} now={now} />}>
        <button className="sm-go mg-light" onClick={() => setForm('new')}><Icon name="plus" size={15} /> New job</button>
      </Hero>
      {!tasks ? <Loading text="Reading the jobs…" /> : (
        <>
          <div className="sm-bar"><h3>Your jobs{bad > 0 && <span className="mg-tag bad">{bad} failed</span>}</h3></div>
          {mine.length === 0 ? <Empty icon="clock" title="No jobs yet" text="Copy files at night, water the plants, restart a camera: write the commands and choose a time."><button className="sm-go" onClick={() => setForm('new')}>Make the first one</button></Empty>
            : <ul className="mg-cards">{mine.map((t) => <TaskCard key={t.id} task={t} now={now} edit={() => setForm(t)} />)}</ul>}
          <CronLines jobs={cron} now={now} edit={setLine} show={added} add={() => setAdding(true)} all={info.sawOtherUsers} />
          {timers.length > 0 && <Timers timers={timers} now={now} />}
        </>
      )}
      {line && <LineSheet job={line} close={() => setLine(null)} />}
    </div>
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
    <div className="mg-day" role="img" aria-label={`Jobs in the next 24 hours: ${lanes.map((l) => `${l.title}, ${l.runs.length} times`).join('; ')}`}>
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

export function TaskCard({ task: t, now, edit }: { task: Task; now: number; edit: () => void }) {
  const clock = useApp((s) => s.info!.clock)
  const busy = useManager((s) => s.busy.has(t.id))
  const job = t.id.startsWith('job-')
  const unit = `pi-remote-${t.id}.service`
  const menu = [
    { label: 'Edit', run: edit }, { label: 'Show its log', run: () => showLog(unit) }, null,
    { label: t.on ? (job ? 'Pause' : 'Turn off') : job ? 'Go on' : 'Turn on', run: () => void changeTask(t, t.on ? 'off' : 'on') },
    { label: 'Delete…', run: () => void changeTask(t, 'delete') },
  ]
  return (
    <li className={`mg-card${t.on ? '' : ' paused'}${t.running ? ' running' : ''}`} onContextMenu={(e) => showMenu(e, menu)}>
      <header>
        <button className="mg-name" onClick={edit}><b>{t.title}</b><small>{job ? (t.when ? sayWhen(t.when) : 'No set time') : t.net ? 'Once the Pi is in the network' : 'As soon as the Pi starts'}, as {t.user}</small></button>
        <Switch on={t.on} label={t.on ? `Pause ${t.title}` : `Turn ${t.title} on`} disabled={busy} onChange={(on) => void changeTask(t, on ? 'on' : 'off')} />
      </header>
      <div className="mg-result">
        {t.running ? <span className="mg-badge run"><span className="spinner" />Runs now</span>
          : t.last ? <span className={t.last.ok ? 'mg-badge good' : 'mg-badge bad'}><Icon name={t.last.ok ? 'check' : 'warning'} size={13} />{t.last.ok ? 'Worked' : `Failed with error ${t.last.code}`}{t.last.at !== null && `, ${age(now - t.last.at)}`}</span>
            : <span className="mg-badge">Did not run yet</span>}
        {job && <span className="mg-next">{!t.on ? 'Paused' : t.next ? <>Next in <b>{span(Math.max(0, t.next - now))}</b>, {deviceTime(t.next, clock, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</> : ''}</span>}
      </div>
      <footer>
        {t.running ? <button disabled={busy} onClick={() => void changeTask(t, 'stop')}><Icon name="stop" size={14} /> Stop</button> : <button disabled={busy} onClick={() => void changeTask(t, 'run')}><Icon name="play" size={14} /> Run now</button>}
        <button onClick={() => showLog(unit)}><Icon name="log" size={14} /> Log</button>
        <button onClick={edit}><Icon name="edit" size={14} /> Edit</button>
        <button className="bad" aria-label={`Delete ${t.title}`} title="Delete" disabled={busy} onClick={() => void changeTask(t, 'delete')}><Icon name="trash" size={14} /></button>
      </footer>
    </li>
  )
}

function CronLines({ jobs, now, edit, add, show, all }: { jobs: Job[]; now: number; edit: (j: Job) => void; add: () => void; /** Just added to, so it scrolls into view. */ show: boolean; all: boolean }) {
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => { if (show) list.current?.scrollIntoView({ block: 'center' }) }, [show])
  return (
    <>
      <div className="sm-bar"><h3>In cron</h3><small>Set by hand or by programs on the Pi</small><button className="mg-add" onClick={add}><Icon name="plus" size={14} /> Add cron job</button></div>
      {jobs.length > 0 ? <ul className="mg-list" ref={list}>{jobs.map((j) => <CronRow key={j.id} job={j} now={now} edit={() => edit(j)} />)}</ul> : <p className="hint">No jobs in cron yet.</p>}
      {!all && <p className="hint">Jobs of other users don’t show here, because the Pi asks for a password to read them.</p>}
    </>
  )
}

export function CronRow({ job: j, now, edit }: { job: Job; now: number; edit: () => void }) {
  const busy = useManager((s) => s.busy.has(j.id))
  const own = j.line !== null && j.scripts.length === 0
  return (
    <li className={`mg-row${j.paused ? ' paused' : ''}`}>
      <div className="mg-line cron">
        <button className="mg-name" disabled={!own} onClick={edit}><b className="command">{j.title}</b><small>{j.when}{j.user ? `, as ${j.user}` : ''} · {j.source}</small></button>
        <span className="mg-word">{j.paused ? 'Paused' : j.next ? `in ${span(Math.max(0, j.next - now))}` : ''}</span>
        <span className="mg-acts" aria-busy={busy}>
          {busy ? <span className="spinner" /> : own && <>
            <button title={j.paused ? 'Go on' : 'Pause'} aria-label={`${j.paused ? 'Go on with' : 'Pause'} ${j.title}`} onClick={() => void pauseCron(j)}><Icon name={j.paused ? 'play' : 'pause'} size={15} /></button>
            <button title="Edit" aria-label={`Edit ${j.title}`} onClick={edit}><Icon name="edit" size={15} /></button>
            <button title="Delete" aria-label={`Delete ${j.title}`} onClick={() => void changeCron(j, '')}><Icon name="trash" size={15} /></button>
          </>}
        </span>
      </div>
    </li>
  )
}

/** Edits one line of cron. It stays where it is. */
export function LineSheet({ job, close }: { job: Job; close: () => void }) {
  const mark = job.paused ? job.line!.slice(0, job.line!.indexOf('# ') + 2) : ''
  const bare = job.line!.slice(mark.length)
  const command = bare.slice(bare.length - job.title.length)
  const [time, setTime] = useState(job.schedule ?? '')
  const [what, setWhat] = useState(command)
  const [saving, setSaving] = useState(false)
  const good = time === '@reboot' || !!parseSchedule(time.trim())
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!good || !what.trim()) return
    setSaving(true)
    const user = job.source.startsWith('/etc/') ? `${job.user} ` : ''
    const worked = await changeCron(job, `${mark}${time.trim()} ${user}${what.trim()}`)
    setSaving(false)
    if (worked) close()
  }
  return (
    <OverAll>
      <form className="sheet" role="dialog" aria-label="Edit a line of cron" onSubmit={(e) => void save(e)} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2>Edit this job</h2>
        <label className="mg-label">When, as cron writes it<input className="sm-field command" value={time} autoFocus onChange={(e) => setTime(e.target.value)} {...{ autoComplete: 'off', autoCorrect: 'off', spellCheck: false }} /></label>
        <p className="mg-says"><Icon name={good ? 'clock' : 'warning'} size={15} /><span>{good ? <b>{describeSchedule(time.trim())}.</b> : 'cron does not understand this. It takes five parts: minute, hour, day, month and weekday.'}</span></p>
        <label className="mg-label">What<textarea className="sm-field mg-script" rows={3} value={what} onChange={(e) => setWhat(e.target.value.replace(/\n/g, ' '))} spellCheck={false} /></label>
        <small>The line is in {job.source}.</small>
        <div className="buttons"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={!good || !what.trim() || saving}>{saving ? 'Saving…' : 'Save'}</button></div>
      </form>
    </OverAll>
  )
}

function Timers({ timers, now }: { timers: SystemTimer[]; now: number }) {
  const [open, setOpen] = useState(false)
  const busy = useManager((s) => s.busy)
  return (
    <>
      <button className="mg-fold" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="chevron" size={13} /><b>Timers of the system</b><small>{timers.length}, for updates, cleaning up and the like</small></button>
      {open && (
        <ul className="mg-list">{timers.map((t) => {
          const calendar = fromCalendar(t.when)
          return (
            <li key={t.id} className={`mg-row${t.on ? '' : ' paused'}`}>
              <div className="mg-line cron">
                <span className="mg-name"><b>{t.title}</b><small>{calendar.every === 'own' ? t.when : sayWhen(calendar)}</small></span>
                <span className="mg-word">{t.on && t.next ? `in ${span(Math.max(0, t.next - now))}` : t.on ? '' : 'Off'}</span>
                <span className="mg-acts">{busy.has(t.id) ? <span className="spinner" /> : <button title="Run now" aria-label={`Run ${t.title} now`} onClick={() => void changeTimer(t, 'run')}><Icon name="play" size={15} /></button>}</span>
                <Switch on={t.on} label={t.title} disabled={busy.has(t.id)} onChange={(on) => void changeTimer(t, on ? 'on' : 'off')} />
              </div>
            </li>
          )
        })}</ul>
      )}
    </>
  )
}
