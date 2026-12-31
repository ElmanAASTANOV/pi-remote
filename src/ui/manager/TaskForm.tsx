import { useEffect, useMemo, useState } from 'react'
import { rich, say } from '../../language'
import { toSshError } from '../../backend'
import { deviceTime } from '../../format'
import { deviceNow, saveTask, scriptOf, useManager } from '../../manager'
import { describeSchedule, parseSchedule } from '../../probe/cron'
import { idFor, runsWithin, sayWhen, toCron, type Task, type When } from '../../probe/tasks'
import { useApp } from '../../store'
import { Icon } from '../icons'
import { Choice } from '../Monitor'
import { Switch } from '../settings/parts'

const DAYS: [string, number][] = [[say('taskForm.mon'), 1], [say('taskForm.tue'), 2], [say('taskForm.wed'), 3], [say('taskForm.thu'), 4], [say('taskForm.fri'), 5], [say('taskForm.sat'), 6], [say('taskForm.sun'), 0]]
const KINDS: { value: When['every']; name: string; start: When }[] = [
  { value: 'minutes', name: say('taskForm.minutes'), start: { every: 'minutes', n: 15 } },
  { value: 'hours', name: say('taskForm.hours'), start: { every: 'hours', n: 1, minute: 0 } },
  { value: 'day', name: say('taskForm.day'), start: { every: 'day', at: '03:00' } },
  { value: 'week', name: say('taskForm.week'), start: { every: 'week', days: [1, 3, 5], at: '03:00' } },
  { value: 'month', name: say('taskForm.month'), start: { every: 'month', day: 1, at: '03:00' } },
  { value: 'own', name: say('taskForm.own'), start: { every: 'own', text: 'Mon..Fri *-*-* 08,20:00:00' } },
]
/** The same for a line of cron, which writes a time of one's own in five parts and knows the start of the device. */
const REBOOT = '@reboot'
const CRON_KINDS: { value: When['every'] | 'start'; name: string; start: When }[] = [
  ...KINDS.slice(0, -1),
  { value: 'start', name: say('taskForm.atStartup'), start: { every: 'own', text: REBOOT } },
  { value: 'own', name: say('taskForm.own'), start: { every: 'own', text: '0 8,20 * * 1-5' } },
]
const PARTS = [say('taskForm.minute'), say('taskForm.hour'), say('taskForm.day'), say('taskForm.month'), say('taskForm.weekday')]
export const plain = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false }

/** Makes or changes a script that runs when the Pi starts. */
export function TaskForm({ task, close }: { task: Task | null; close: () => void }) {
  const me = useApp((s) => s.info!.user)
  const tasks = useManager((s) => s.tasks)
  const [title, setTitle] = useState(task?.title ?? '')
  const [script, setScript] = useState<string | null>(task ? null : '')
  const [user, setUser] = useState(task?.user ?? me)
  const [net, setNet] = useState(task?.net ?? false)
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!task) return
    let current = true
    scriptOf(task.id).then((t) => current && setScript(t), (e) => current && setProblem(toSshError(e).message))
    return () => void (current = false)
  }, [task])

  const missing = !title.trim() ? say('taskForm.giveName') : !script?.trim() ? say('taskForm.writeWhatShouldDo') : null
  async function save() {
    if (missing) return setProblem(missing)
    setSaving(true)
    const id = task?.id ?? idFor('startup', title, new Set(tasks?.map((t) => t.id)))
    const worked = await saveTask({ id, title, user, script: script!, when: null, net, fresh: !task })
    setSaving(false)
    if (worked) close()
  }
  return (
    <form className="sm-page mg-form" onSubmit={(e) => { e.preventDefault(); void save() }} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="sm-steps">
        <button type="button" className="sm-dots" aria-label={say('taskForm.back')} onClick={close}><Icon name="back" size={16} /></button>
        <h2>{task ? task.title : say('taskForm.newScriptStartup')}</h2>
      </div>
      <section className="sm-card">
        <h3>{say('taskForm.what')}</h3>
        <input className="sm-field" aria-label={say('taskForm.name')} placeholder={say('taskForm.nameSuchAsTurn')} maxLength={80} value={title} autoFocus onChange={(e) => setTitle(e.target.value)} />
        <textarea className="sm-field mg-script" aria-label={say('taskForm.commands')} rows={7} placeholder={say('taskForm.commandsAsWouldType')} disabled={script === null} value={script ?? say('taskForm.readingScript')} onChange={(e) => setScript(e.target.value)} {...plain}
          onKeyDown={(e) => e.key === 'Escape' && e.stopPropagation()} />
      </section>
      <section className="sm-card">
        <h3>{say('taskForm.who')}</h3>
        <div className="mg-who">
          <Choice label={say('taskForm.runsAs')} value={user} options={[...new Set([me, task?.user ?? me, 'root'])].map((u) => ({ value: u, name: u }))} onChange={setUser} />
          <small>{user === 'root' ? say('taskForm.rootMayChangeEverything') : say('taskForm.canDoWhatCan', { user })}</small>
        </div>
        <label className="mg-boot"><Switch on={net} label={say('taskForm.waitNetwork')} onChange={setNet} /><span>{say('taskForm.waitUntilDeviceNetwork')}</span></label>
      </section>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="buttons"><button type="button" onClick={close}>{say('taskForm.cancel')}</button><button className="sm-go" disabled={saving || script === null}>{saving ? <><span className="spinner" /> {say('taskForm.saving')}</> : task ? say('taskForm.save') : say('taskForm.addIt')}</button></div>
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
  const time = (at: string, set: (at: string) => void) => <input className="sm-field mg-time" type="time" aria-label={say('taskForm.time')} value={at} required onChange={(e) => e.target.value && set(e.target.value.slice(0, 5))} />
  return (
    <section className="sm-card">
      <h3>{say('taskForm.when')}</h3>
      <Choice label={say('taskForm.repeatsEvery')} value={kind} options={kinds} onChange={(k) => {
        const start = kinds.find((x) => x.value === k)!.start
        change('at' in start && 'at' in when ? { ...start, at: when.at } : start)
      }} />
      <div key={kind} className="mg-when">
        {when.every === 'minutes' && <>{rich('taskForm.everyMinutes', { number: number(when.n, 1, 59, (n) => change({ ...when, n }), say('taskForm.minutesLabel')) })}</>}
        {when.every === 'hours' && <>{rich('taskForm.everyHoursMinute', { number: number(when.n, 1, 23, (n) => change({ ...when, n }), say('taskForm.hoursLabel')), minute: number(when.minute, 0, 59, (minute) => change({ ...when, minute }), say('taskForm.minuteLabel')) })}</>}
        {when.every === 'day' && <>{rich('taskForm.everyDay', { at: time(when.at, (at) => change({ ...when, at })) })}</>}
        {when.every === 'week' && <>
          <div className="mg-days" role="group" aria-label={say('taskForm.days')}>{DAYS.map(([name, d]) => (
            <button key={d} type="button" aria-pressed={when.days.includes(d)} onClick={() => change({ ...when, days: when.days.includes(d) ? when.days.filter((x) => x !== d) : [...when.days, d] })}>{name}</button>
          ))}</div> {rich('taskForm.at', { at: time(when.at, (at) => change({ ...when, at })) })}</>}
        {when.every === 'month' && <>{rich('taskForm.onDayAt', { day: number(when.day, 1, 31, (day) => change({ ...when, day }), say('taskForm.dayOfMonth')), at: time(when.at, (at) => change({ ...when, at })) })}</>}
        {kind === 'start' && <>{say('taskForm.onceEachTimeDevice')}</>}
        {parts && PARTS.map((name, i) => <label key={name} className="mg-part">{name}<input className="sm-field command" value={parts[i] ?? ''} onChange={(e) => change({ every: 'own', text: PARTS.map((_, n) => (n === i ? e.target.value.replace(/\s/g, '') : parts[n] ?? '')).join(' ') })} {...plain} /></label>)}
        {!inCron && when.every === 'own' && <input className="sm-field command" aria-label={say('taskForm.timeWordsSystemd')} value={when.text} onChange={(e) => change({ every: 'own', text: e.target.value })} {...plain} />}
      </div>
      <p className="mg-says">
        <Icon name={good ? 'clock' : 'warning'} size={15} />
        <span>{!good ? say('taskForm.cronDoesNotUnderstand') : kind === 'start' ? <b>{say('taskForm.everyTimeDeviceStarts')}</b> : own !== null ? <><b>{describeSchedule(own)}.</b> {list && <>{say('taskForm.next', { list })}</>}</> : when.every === 'own' ? say('taskForm.calendarTimeAsSystemd') : <><b>{sayWhen(when)}.</b> {next.length > 0 && <>{say('taskForm.next', { list })}</>}</>}{inCron && when.every === 'minutes' && 60 % when.n !== 0 && ` ${say('taskForm.cronStartsCountAgain')}`}{when.every === 'month' && when.day > 28 && ` ${say('taskForm.monthsWithoutDayAre')}`}</span>
      </p>
    </section>
  )
}
