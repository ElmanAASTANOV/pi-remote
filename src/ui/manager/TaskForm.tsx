import { useEffect, useMemo, useState } from 'react'
import { toSshError } from '../../backend'
import { deviceTime } from '../../format'
import { deviceNow, saveTask, scriptOf, useManager } from '../../manager'
import { idFor, runsWithin, sayWhen, toCron, type Task, type When } from '../../probe/tasks'
import { useApp } from '../../store'
import { Icon } from '../icons'
import { Choice } from '../Monitor'
import { Switch } from '../settings/parts'

const DAYS: [string, number][] = [['Mon', 1], ['Tue', 2], ['Wed', 3], ['Thu', 4], ['Fri', 5], ['Sat', 6], ['Sun', 0]]
const KINDS: { value: When['every']; name: string; start: When }[] = [
  { value: 'minutes', name: 'Minutes', start: { every: 'minutes', n: 15 } },
  { value: 'hours', name: 'Hours', start: { every: 'hours', n: 1, minute: 0 } },
  { value: 'day', name: 'Day', start: { every: 'day', at: '03:00' } },
  { value: 'week', name: 'Week', start: { every: 'week', days: [1, 3, 5], at: '03:00' } },
  { value: 'month', name: 'Month', start: { every: 'month', day: 1, at: '03:00' } },
  { value: 'own', name: 'Own', start: { every: 'own', text: 'Mon..Fri *-*-* 08,20:00:00' } },
]
const plain = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false }

/** Makes or changes a job, or a script that runs when the Pi starts. */
export function TaskForm({ kind, task, close }: { kind: 'job' | 'startup'; task: Task | null; close: () => void }) {
  const me = useApp((s) => s.info!.user)
  const tasks = useManager((s) => s.tasks)
  const [title, setTitle] = useState(task?.title ?? '')
  const [script, setScript] = useState<string | null>(task ? null : '')
  const [user, setUser] = useState(task?.user ?? me)
  const [when, setWhen] = useState<When>(task?.when ?? { every: 'day', at: '03:00' })
  const [net, setNet] = useState(task?.net ?? false)
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!task) return
    let current = true
    scriptOf(task.id).then((t) => current && setScript(t), (e) => current && setProblem(toSshError(e).message))
    return () => void (current = false)
  }, [task])

  const missing = !title.trim() ? 'Give it a name.' : !script?.trim() ? 'Write what it should do.' : when.every === 'week' && when.days.length === 0 && kind === 'job' ? 'Choose at least one day.' : null
  async function save() {
    if (missing) return setProblem(missing)
    setSaving(true)
    const id = task?.id ?? idFor(kind, title, new Set(tasks?.map((t) => t.id)))
    const worked = await saveTask({ id, title, user, script: script!, when: kind === 'job' ? when : null, net, fresh: !task })
    setSaving(false)
    if (worked) close()
  }
  return (
    <form className="sm-page mg-form" onSubmit={(e) => { e.preventDefault(); void save() }} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="sm-steps">
        <button type="button" className="sm-dots" aria-label="Back" onClick={close}><Icon name="back" size={16} /></button>
        <h2>{task ? task.title : kind === 'job' ? 'New job' : 'New script at startup'}</h2>
      </div>
      <section className="sm-card">
        <h3>What</h3>
        <input className="sm-field" aria-label="Name" placeholder={kind === 'job' ? 'Name, such as Copy the photos' : 'Name, such as Turn the lights on'} maxLength={80} value={title} autoFocus onChange={(e) => setTitle(e.target.value)} />
        <textarea className="sm-field mg-script" aria-label="Commands" rows={7} placeholder={'Commands, as you would type them in the Terminal.\nrsync -a ~/photos/ /mnt/disk/photos/'} disabled={script === null} value={script ?? 'Reading the script…'} onChange={(e) => setScript(e.target.value)} {...plain}
          onKeyDown={(e) => e.key === 'Escape' && e.stopPropagation()} />
      </section>
      {kind === 'job' && <WhenPicker when={when} change={setWhen} />}
      <section className="sm-card">
        <h3>Who</h3>
        <div className="mg-who">
          <Choice label="Runs as" value={user} options={[...new Set([me, task?.user ?? me, 'root'])].map((u) => ({ value: u, name: u }))} onChange={setUser} />
          <small>{user === 'root' ? 'root may change everything on the Pi. A mistake in the script can break the system.' : `It can do what ${user} can do, and starts in the home folder of ${user}.`}</small>
        </div>
        {kind === 'startup' && <label className="mg-boot"><Switch on={net} label="Wait for the network" onChange={setNet} /><span>Wait until the Pi is in the network</span></label>}
      </section>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="buttons"><button type="button" onClick={close}>Cancel</button><button className="sm-go" disabled={saving || script === null}>{saving ? <><span className="spinner" /> Saving…</> : task ? 'Save' : kind === 'job' ? 'Schedule it' : 'Add it'}</button></div>
    </form>
  )
}

function WhenPicker({ when, change }: { when: When; change: (w: When) => void }) {
  const clock = useApp((s) => s.info!.clock)
  const next = useMemo(() => {
    const cron = toCron(when)
    if (!cron || (when.every === 'week' && !when.days.length)) return []
    const offset = clock.offsetMinutes * 60_000
    return runsWithin(cron, deviceNow() + offset, 24 * 62, 3).map((at) => at - offset)
  }, [when, clock])
  const number = (value: number, least: number, most: number, set: (n: number) => void, label: string) => (
    <input className="sm-field mg-number" type="number" aria-label={label} min={least} max={most} value={value} onChange={(e) => set(Math.min(most, Math.max(least, Number(e.target.value) || least)))} />
  )
  const time = (at: string, set: (at: string) => void) => <input className="sm-field mg-time" type="time" aria-label="Time" value={at} required onChange={(e) => e.target.value && set(e.target.value.slice(0, 5))} />
  return (
    <section className="sm-card">
      <h3>When</h3>
      <Choice label="Repeats every" value={when.every} options={KINDS} onChange={(k) => {
        const start = KINDS.find((x) => x.value === k)!.start
        change('at' in start && 'at' in when ? { ...start, at: when.at } : start)
      }} />
      <div key={when.every} className="mg-when">
        {when.every === 'minutes' && <>Every {number(when.n, 1, 59, (n) => change({ ...when, n }), 'Minutes')} minutes</>}
        {when.every === 'hours' && <>Every {number(when.n, 1, 23, (n) => change({ ...when, n }), 'Hours')} hours, at minute {number(when.minute, 0, 59, (minute) => change({ ...when, minute }), 'Minute')}</>}
        {when.every === 'day' && <>Every day at {time(when.at, (at) => change({ ...when, at }))}</>}
        {when.every === 'week' && <>
          <div className="mg-days" role="group" aria-label="Days">{DAYS.map(([name, d]) => (
            <button key={d} type="button" aria-pressed={when.days.includes(d)} onClick={() => change({ ...when, days: when.days.includes(d) ? when.days.filter((x) => x !== d) : [...when.days, d] })}>{name}</button>
          ))}</div> at {time(when.at, (at) => change({ ...when, at }))}</>}
        {when.every === 'month' && <>On day {number(when.day, 1, 31, (day) => change({ ...when, day }), 'Day of the month')} at {time(when.at, (at) => change({ ...when, at }))}</>}
        {when.every === 'own' && <input className="sm-field command" aria-label="Time in the words of systemd" value={when.text} onChange={(e) => change({ every: 'own', text: e.target.value })} {...plain} />}
      </div>
      <p className="mg-says">
        <Icon name="clock" size={15} />
        <span>{when.every === 'own' ? 'A calendar time as systemd writes it. The Pi checks it when you save.' : <><b>{sayWhen(when)}.</b> {next.length > 0 && <>Next: {next.map((at) => deviceTime(at, clock, { weekday: 'short', hour: '2-digit', minute: '2-digit' })).join(', ')}</>}</>}{when.every === 'month' && when.day > 28 && ' Months without this day are left out.'}</span>
      </p>
    </section>
  )
}
