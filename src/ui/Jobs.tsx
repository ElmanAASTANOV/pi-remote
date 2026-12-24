import { useState } from 'react'
import { deviceTime, span } from '../format'
import { jobsAt, type DeviceInfo, type Job, type JobGroup } from '../probe/read'
import { useApp } from '../store'
import { useNow } from './Desktop'
import { Icon } from './icons'

const GROUPS: { id: JobGroup | 'all'; name: string }[] = [
  { id: 'all', name: 'All jobs' },
  { id: 'mine', name: 'Mine' },
  { id: 'others', name: 'Other users' },
  { id: 'system', name: 'System' },
  { id: 'timers', name: 'System timers' },
]

export function Jobs() {
  const info = useApp((s) => s.info)!
  const takenAt = useApp((s) => s.takenAt)
  const [group, setGroup] = useState<JobGroup | 'all'>('all')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const deviceNow = info.clock.now + (useNow(10_000) - takenAt)
  const words = search.trim().toLowerCase()
  const shown = jobsAt(info, deviceNow).filter(
    (j) => (group === 'all' || j.group === group) && `${j.title} ${j.when} ${j.user ?? ''} ${j.source}`.toLowerCase().includes(words),
  )
  const count = (id: JobGroup | 'all') => (id === 'all' ? info.jobs.length : info.jobs.filter((j) => j.group === id).length)
  const hidden = !info.sawOtherUsers && (group === 'all' || group === 'others')

  return (
    <div className="split">
      <nav className="sidebar">
        {GROUPS.map((g) => (
          <button key={g.id} aria-current={g.id === group ? 'page' : undefined} onClick={() => setGroup(g.id)}>
            {g.name} <small>{g.id === 'others' && !info.sawOtherUsers ? '?' : count(g.id)}</small>
          </button>
        ))}
      </nav>
      <div className="page jobs">
        <label className="search"><Icon name="search" size={15} /><input type="search" placeholder="Search jobs" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        {hidden && <p className="note">Other users' cron jobs need admin rights without a password, so they are not in this list.</p>}
        {!info.sawTimers && (group === 'all' || group === 'timers') && <p className="note">This system can't list its timers in a form this app reads.</p>}
        {shown.length === 0 && !(group === 'others' && hidden) && <p className="empty">{words ? 'No job matches your search.' : 'No jobs here.'}</p>}
        <ul>
          {shown.map((job) => (
            <JobRow key={job.id} job={job} now={deviceNow} clock={info.clock} open={open === job.id} toggle={() => setOpen(open === job.id ? null : job.id)} />
          ))}
        </ul>
      </div>
    </div>
  )
}

function JobRow({ job, now, clock, open, toggle }: { job: Job; now: number; clock: DeviceInfo['clock']; open: boolean; toggle: () => void }) {
  const day = (at: number) => deviceTime(at, clock, { day: 'numeric', month: 'short' })
  const next = job.next !== null && (
    <>
      <b>{job.next > now ? `in ${span(job.next - now)}` : 'was due'}</b>
      <small>{deviceTime(job.next, clock, { hour: '2-digit', minute: '2-digit' })}{day(job.next) === day(now) ? '' : `, ${day(job.next)}`}</small>
    </>
  )
  return (
    <li className={open ? 'job open' : 'job'}>
      <button onClick={toggle} aria-expanded={open}>
        <span className="job-text"><span className="command">{job.title}</span><small>{job.when}{job.user ? `, as ${job.user}` : ''}</small></span>
        <span className="next">{next || <small>no set time</small>}</span>
      </button>
      {open && (
        <dl>
          <dt>Set in</dt><dd>{job.source}</dd>
          {job.line && <><dt>{job.group === 'timers' ? 'Action' : 'Line'}</dt><dd><code>{job.line}</code></dd></>}
          {job.scripts.length > 0 && <><dt>Runs</dt><dd>{job.scripts.map((s) => <code key={s}>{s}</code>)}</dd></>}
        </dl>
      )}
    </li>
  )
}
