import { useEffect, useMemo, useState } from 'react'
import { toSshError } from '../../backend'
import { deviceTime } from '../../format'
import { deviceNow, saveTask, scriptOf, useManager } from '../../manager'
import { describeSchedule, parseSchedule } from '../../probe/cron'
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
/** The same for a line of cron, which writes a time of one's own in five parts and knows the start of the device. */
const REBOOT = '@reboot'
const CRON_KINDS: { value: When['every'] | 'start'; name: string; start: When }[] = [
  ...KINDS.slice(0, -1),
  { value: 'start', name: 'At startup', start: { every: 'own', text: REBOOT } },
  { value: 'own', name: 'Own', start: { every: 'own', text: '0 8,20 * * 1-5' } },
]
const PARTS = ['Minute', 'Hour', 'Day', 'Month', 'Weekday']
export const plain = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false }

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

export function WhenPicker({ when, change, inCron = false }: { when: When; change: (w: When) => void; inCron?: boolean }) {
  const clock = useApp((s) => s.info!.clock)
  const next = useMemo(() => {
    const cron = inCron && when.every === 'own' ? when.text : toCron(when)
    if (!cron || (when.every === 'week' && !when.days.length)) return []
    const offset = clock.offsetMinutes * 60_000
    return runsWithin(cron, deviceNow() + offset, 24 * 62, 3).map((at) => at - offset)
  }, [when, clock, inCron])
  const kind = inCron && when.every === 'own' && when.text === REBOOT ? 'start' : when.every
  const kinds = inCron ? CRON_KINDS : KINDS
  const own = inCron && kind === 'own' && when.every === 'own' ? when.text : null
  const parts = own?.split(' ')
  const good = own === null || !!parseSchedule(own)
  const list = next.map((at) => deviceTime(at, clock, { weekday: 'short', hour: '2-digit', minute: '2-digit' })).join(', ')
  const number = (value: number, least: number, most: number, set: (n: number) => void, label: string) => (
    <input className="sm-field mg-number" type="number" aria-label={label} min={least} max={most} value={value} onChange={(e) => set(Math.min(most, Math.max(least, Number(e.target.value) || least)))} />
  )
  const time = (at: string, set: (at: string) => void) => <input className="sm-field mg-time" type="time" aria-label="Time" value={at} required onChange={(e) => e.target.value && set(e.target.value.slice(0, 5))} />
  return (
    <section className="sm-card">
      <h3>When</h3>
      <Choice label="Repeats every" value={kind} options={kinds} onChange={(k) => {
        const start = kinds.find((x) => x.value === k)!.start
        change('at' in start && 'at' in when ? { ...start, at: when.at } : start)
      }} />
      <div key={kind} className="mg-when">
        {when.every === 'minutes' && <>Every {number(when.n, 1, 59, (n) => change({ ...when, n }), 'Minutes')} minutes</>}
        {when.every === 'hours' && <>Every {number(when.n, 1, 23, (n) => change({ ...when, n }), 'Hours')} hours, at minute {number(when.minute, 0, 59, (minute) => change({ ...when, minute }), 'Minute')}</>}
        {when.every === 'day' && <>Every day at {time(when.at, (at) => change({ ...when, at }))}</>}
        {when.every === 'week' && <>
          <div className="mg-days" role="group" aria-label="Days">{DAYS.map(([name, d]) => (
            <button key={d} type="button" aria-pressed={when.days.includes(d)} onClick={() => change({ ...when, days: when.days.includes(d) ? when.days.filter((x) => x !== d) : [...when.days, d] })}>{name}</button>
          ))}</div> at {time(when.at, (at) => change({ ...when, at }))}</>}
        {when.every === 'month' && <>On day {number(when.day, 1, 31, (day) => change({ ...when, day }), 'Day of the month')} at {time(when.at, (at) => change({ ...when, at }))}</>}
        {kind === 'start' && <>Once, each time the Pi starts</>}
        {parts && PARTS.map((name, i) => <label key={name} className="mg-part">{name}<input className="sm-field command" value={parts[i] ?? ''} onChange={(e) => change({ every: 'own', text: PARTS.map((_, n) => (n === i ? e.target.value.replace(/\s/g, '') : parts[n] ?? '')).join(' ') })} {...plain} /></label>)}
        {!inCron && when.every === 'own' && <input className="sm-field command" aria-label="Time in the words of systemd" value={when.text} onChange={(e) => change({ every: 'own', text: e.target.value })} {...plain} />}
      </div>
      <p className="mg-says">
        <Icon name={good ? 'clock' : 'warning'} size={15} />
        <span>{!good ? 'cron does not understand this. Each part takes a number, a list such as 8,20, a range such as 1-5, or * for every one.' : kind === 'start' ? <b>Every time the Pi starts.</b> : own !== null ? <><b>{describeSchedule(own)}.</b> {list && <>Next: {list}</>}</> : when.every === 'own' ? 'A calendar time as systemd writes it. The Pi checks it when you save.' : <><b>{sayWhen(when)}.</b> {next.length > 0 && <>Next: {list}</>}</>}{inCron && when.every === 'minutes' && 60 % when.n !== 0 && ' cron starts to count again at every full hour, so the last wait of an hour is shorter.'}{when.every === 'month' && when.day > 28 && ' Months without this day are left out.'}</span>
      </p>
    </section>
  )
}
