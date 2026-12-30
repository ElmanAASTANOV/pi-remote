/** What runs at set times or when the device starts: your own jobs, lines of cron, and the timers of the system. */
import { useEffect, useMemo, useState } from 'react'
import { toSshError } from '../../src/backend'
import { age, deviceTime, span } from '../../src/format'
import { addCron, changeCron, changeTask, changeTimer, checkFiles, deviceNow, pauseCron, readAllTasks, readLastBoot, saveTask, scriptOf, useManager } from '../../src/manager'
import { loadPeople, usePeople } from '../../src/people'
import { filesOf, sayFound, type Checked } from '../../src/probe/command'
import { describeSchedule, parseSchedule } from '../../src/probe/cron'
import { jobsAt, type Job } from '../../src/probe/read'
import { fromCalendar, idFor, runsWithin, sayWhen, toCron, type BootTimes, type Task, type When } from '../../src/probe/tasks'
import { ask, refresh, useApp } from '../../src/store'
import { Icon } from '../../src/ui/icons'
import { leavePage, open, useBack } from './nav'
import { Badge, Bar, buzz, Chips, Empty, Field, FormSheet, Group, LongField, Next, Row, Scroll, showActions, Spinner, SwitchRow, TextButton, useEvery } from './parts'
import { useReading } from './Refresh'

type Kind = 'job' | 'startup'
const seconds = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${s < 10 ? s.toFixed(1) : Math.round(s)} s`)

export function JobsPage() {
  const info = useApp((s) => s.info!)
  const { tasks, timers, boot, problem, busy } = useManager()
  const [kind, setKind] = useState<Kind>('job')
  const [line, setLine] = useState<Job | null>(null)
  const [timersOpen, setTimersOpen] = useState(false)
  const [, tick] = useState(0)
  const pace = useReading('jobs', readAllTasks)
  useEvery(() => tick((n) => n + 1), 5)
  useEffect(() => void readLastBoot(), [])
  const now = deviceNow()
  const time = (at: number) => deviceTime(at, info.clock, { weekday: 'short', hour: '2-digit', minute: '2-digit' })
  const mine = (tasks ?? []).filter((t) => t.id.startsWith(`${kind}-`))
  const cron = jobsAt(info, now).filter((j) => (kind === 'job' ? j.group !== 'timers' && j.schedule !== '@reboot' : j.schedule === '@reboot'))
  const next = kind === 'job' ? [...mine.filter((t) => t.on && t.next).map((t) => ({ title: t.title, next: t.next! })), ...cron.filter((j) => j.next).map((j) => ({ title: j.title, next: j.next! }))].sort((a, b) => a.next - b.next)[0] : undefined
  const total = boot?.parts.reduce((all, p) => all + p.seconds, 0) ?? 0
  const say = (t: Task) => [t.running ? 'Runs now' : t.last ? (t.last.ok ? 'Worked' : `Failed with error ${t.last.code}`) + (t.last.at !== null ? `${t.last.ok ? '' : ','} ${age(now - t.last.at)}` : '') : null, !t.on ? 'paused' : kind === 'startup' ? (t.net ? 'once in the network' : 'as the Pi starts') : t.next ? `next in ${span(Math.max(0, t.next - now))}` : t.when && sayWhen(t.when)].filter(Boolean).join(', ')
  const actions = (t: Task) => showActions({ title: t.title, note: `${kind === 'startup' ? 'When the Pi starts' : t.when ? sayWhen(t.when) : 'No set time'}, as ${t.user}${t.on && t.next ? `. Next: ${time(t.next)}` : ''}`, items: [
    t.running ? { label: 'Stop it', icon: 'stop', run: () => void changeTask(t, 'stop') } : { label: 'Run it now', icon: 'play', run: () => void changeTask(t, 'run') },
    { label: 'Its log', icon: 'log', run: () => open({ is: 'logs', unit: `pi-remote-${t.id}.service` }) },
    { label: 'Edit', icon: 'edit', run: () => open({ is: 'job', kind, id: t.id }) },
    { label: t.on ? 'Pause it' : 'Go on', icon: t.on ? 'pause' : 'play', run: () => void changeTask(t, t.on ? 'off' : 'on') },
    null, { label: 'Delete', icon: 'trash', bad: true, run: () => void changeTask(t, 'delete') },
  ] })
  const cronActions = (j: Job) => showActions({ title: j.title, note: `${j.when}${j.user ? `, as ${j.user}` : ''}. ${j.source}`, items: j.line === null || j.scripts.length ? [{ label: 'Set by a program on the device', icon: 'lock', disabled: true, run: () => {} }] : [
    { label: 'Edit', icon: 'edit', run: () => setLine(j) }, { label: j.paused ? 'Go on' : 'Pause it', icon: j.paused ? 'play' : 'pause', run: () => void pauseCron(j) }, null, { label: 'Delete', icon: 'trash', bad: true, run: () => void changeCron(j, '') },
  ] })
  return (
    <>
      <Bar title="Scheduled jobs" />
      <Scroll onRefresh={() => Promise.all([readAllTasks(), refresh()])}>
        <div className="top-chips"><Chips turns label="Which jobs" value={kind} onChange={setKind} options={[{ value: 'job', name: 'At set times', icon: 'clock' }, { value: 'startup', name: 'At startup', icon: 'power' }]} /></div>
        {pace}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <p className="verdict"><b>{kind === 'startup' ? (total ? `Ready in ${seconds(total)}` : 'When the Pi starts') : next ? `Next job in ${span(Math.max(0, next.next - now))}` : 'Let the Pi do it for you'}</b><span>{kind === 'startup' ? 'These scripts run at every start' : next ? `${next.title}, ${time(next.next)}` : 'A job runs by itself at the time you choose.'}</span></p>
        {kind === 'job' ? <Day mine={mine} cron={cron} now={now} /> : boot && total > 0 && <Rail boot={boot} total={total} />}
        {!tasks ? !problem && <Spinner text="Reading the jobs…" /> : mine.length > 0 ? (
          <Group title="Your own"><div className="card list">{mine.map((t) => (
            <Row key={t.id} lead={<Badge icon={t.running ? 'play' : !t.on ? 'pause' : t.last && !t.last.ok ? 'warning' : kind === 'job' ? 'clock' : 'power'} tint={t.running ? 'green' : !t.on ? 'slate' : t.last && !t.last.ok ? 'brick' : 'amber'} />} title={t.title} note={say(t)} end={busy.has(t.id) ? <i className="spinner" /> : <span className="next"><Icon name="dots" size={20} /></span>} onClick={() => actions(t)} />
          ))}</div></Group>
        ) : <Empty icon={kind === 'job' ? 'clock' : 'power'} title={kind === 'job' ? 'No jobs yet' : 'Nothing runs at startup yet'} text={kind === 'job' ? 'Copy files at night, water the plants, restart a camera: write the commands and choose a time.' : 'Turn on the lights, connect a disk or send yourself the address of the Pi.'} />}
        <Group title="In cron" note="Set by hand or by programs on the device" action={<TextButton onClick={() => open({ is: 'cron' })}>Add</TextButton>}>
          <div className="card list">
            {cron.map((j) => <Row key={j.id} lead={<Badge icon={j.paused ? 'pause' : 'log'} tint="slate" />} title={j.title} note={`${j.when}${j.paused ? ', paused' : ''}`} end={busy.has(j.id) ? <i className="spinner" /> : <span className="next"><Icon name="dots" size={20} /></span>} onClick={() => cronActions(j)} />)}
            {!cron.length && <Row title="Nothing in cron" note={info.sawOtherUsers ? undefined : 'Jobs of other users don’t show here.'} />}
          </div>
        </Group>
        {kind === 'startup' && !!boot?.slowest.length && (
          <Group title="What took longest" note="Many of these start side by side"><ul className="card slow">{boot.slowest.slice(0, 8).map((s) => <li key={s.name}><span>{s.name.replace(/\.service$/, '')}</span><b>{seconds(s.seconds)}</b><i style={{ width: `${(s.seconds / boot.slowest[0]!.seconds) * 100}%` }} /></li>)}</ul></Group>
        )}
        {kind === 'job' && timers.length > 0 && (
          <Group title="Timers of the system" note={`${timers.length}, for updates, cleaning up and the like`} action={<TextButton onClick={() => setTimersOpen(!timersOpen)}>{timersOpen ? 'Hide' : 'Show'}</TextButton>}>
            {timersOpen && <div className="card list">{timers.map((t) => {
              const calendar = fromCalendar(t.when)
              const about = calendar.every === 'own' ? t.when : sayWhen(calendar)
              return <Row key={t.id} lead={<i className={t.on ? 'dot is-running' : 'dot is-stopped'} />} title={t.title} note={[about, t.on ? t.next && `in ${span(Math.max(0, t.next - now))}` : 'off'].filter(Boolean).join(', ')} end={busy.has(t.id) ? <i className="spinner" /> : <Next />}
                onClick={() => showActions({ title: t.title, note: about, items: [{ label: 'Run it now', icon: 'play', run: () => void changeTimer(t, 'run') }, { label: t.on ? 'Turn it off' : 'Turn it on', icon: 'power', bad: t.on, run: () => void changeTimer(t, t.on ? 'off' : 'on') }] })} />
            })}</div>}
          </Group>
        )}
      </Scroll>
      <button className="fab wide" onClick={() => open({ is: 'job', kind, id: null })}><Icon name="plus" size={26} />{kind === 'job' ? 'New job' : 'New script'}</button>
      {line && <LineSheet job={line} onClose={() => setLine(null)} />}
    </>
  )
}

const TONES = ['blue', 'amber', 'violet', 'green', 'berry']
/** The next 24 hours, a line for each job. */
function Day({ mine, cron, now }: { mine: Task[]; cron: Job[]; now: number }) {
  const offset = useApp((s) => s.info!.clock.offsetMinutes) * 60_000
  const minute = Math.floor(now / 60_000)
  const lanes = useMemo(() => {
    const at = minute * 60_000
    const all = [...mine.filter((t) => t.on && t.when).map((t) => ({ title: t.title, cron: toCron(t.when!), next: t.next })), ...cron.filter((j) => !j.paused).map((j) => ({ title: j.title, cron: j.schedule, next: j.next }))]
    return all.map((l) => ({ title: l.title, runs: l.cron ? runsWithin(l.cron, at + offset, 24).map((r) => (r - offset - at) / 86_400_000) : l.next && l.next - at < 86_400_000 ? [(l.next - at) / 86_400_000] : [] })).filter((l) => l.runs.length).slice(0, 5)
  }, [mine, cron, minute, offset])
  if (!lanes.length) return null
  const first = Math.ceil((now + offset) / 21_600_000) * 21_600_000
  const hours = [0, 1, 2, 3].map((i) => ({ left: (first + i * 21_600_000 - offset - now) / 86_400_000, name: new Date(first + i * 21_600_000).getUTCHours() })).filter((h) => h.left < 0.94)
  return (
    <section className="card day" role="img" aria-label={`Jobs in the next 24 hours: ${lanes.map((l) => `${l.title}, ${l.runs.length} times`).join('; ')}`}>
      {lanes.map((l, i) => <div key={`${l.title}${i}`} className={TONES[i]}><small>{l.title}</small><span>{l.runs.length > 60 ? <s /> : l.runs.map((r) => <i key={r} style={{ left: `${r * 100}%` }} />)}</span></div>)}
      <p><u style={{ left: 0 }}>Now</u>{hours.filter((h) => h.left > 0.1).map((h) => <u key={h.left} style={{ left: `${h.left * 100}%` }}>{String(h.name).padStart(2, '0')}:00</u>)}</p>
    </section>
  )
}

/** The last start of the device from left to right. */
const Rail = ({ boot, total }: { boot: BootTimes; total: number }) => (
  <section className="card rail" role="img" aria-label={boot.parts.map((p) => `${p.name} ${seconds(p.seconds)}`).join(', ')}>
    {boot.parts.map((p, i) => <div key={p.name} style={{ flexGrow: Math.max(p.seconds / total, 0.2) }}><i className={TONES[i % TONES.length]} /><b>{p.name}</b><small>{seconds(p.seconds)}</small></div>)}
  </section>
)

// ---- when

const DAYS: [string, number][] = [['Mon', 1], ['Tue', 2], ['Wed', 3], ['Thu', 4], ['Fri', 5], ['Sat', 6], ['Sun', 0]]
const REBOOT = '@reboot'
type Every = When['every'] | 'start'
const KINDS: { value: Every; name: string; start: When }[] = [
  { value: 'day', name: 'Day', start: { every: 'day', at: '03:00' } }, { value: 'week', name: 'Week', start: { every: 'week', days: [1, 3, 5], at: '03:00' } }, { value: 'month', name: 'Month', start: { every: 'month', day: 1, at: '03:00' } },
  { value: 'hours', name: 'Some hours', start: { every: 'hours', n: 1, minute: 0 } }, { value: 'minutes', name: 'Some minutes', start: { every: 'minutes', n: 15 } },
]
const inJob: typeof KINDS = [...KINDS, { value: 'own', name: 'Own words', start: { every: 'own', text: 'Mon..Fri *-*-* 08,20:00:00' } }]
const inCron: typeof KINDS = [...KINDS, { value: 'start', name: 'Start of the device', start: { every: 'own', text: REBOOT } }, { value: 'own', name: 'Own words', start: { every: 'own', text: '0 8,20 * * 1-5' } }]

function WhenPicker({ when, change, cron = false }: { when: When; change: (w: When) => void; cron?: boolean }) {
  const clock = useApp((s) => s.info!.clock)
  const next = useMemo(() => {
    const line = cron && when.every === 'own' ? when.text : toCron(when)
    if (!line || line === REBOOT || (when.every === 'week' && !when.days.length)) return []
    const offset = clock.offsetMinutes * 60_000
    return runsWithin(line, deviceNow() + offset, 24 * 62, 3).map((at) => deviceTime(at - offset, clock, { weekday: 'short', hour: '2-digit', minute: '2-digit' }))
  }, [when, clock, cron])
  const kinds = cron ? inCron : inJob
  const kind: Every = cron && when.every === 'own' && when.text === REBOOT ? 'start' : when.every
  const own = kind === 'own' && when.every === 'own' ? when.text : null
  const good = !cron || own === null || !!parseSchedule(own)
  const number = (label: string, value: number, least: number, most: number, set: (n: number) => void) => (
    <div className="line"><span>{label}</span><span className="stepper"><button type="button" aria-label={`${label}, less`} disabled={value <= least} onClick={() => set(value - 1)}>−</button><input inputMode="numeric" aria-label={label} value={value} onChange={(e) => set(Math.min(most, Math.max(least, Number(e.target.value.replace(/\D/g, '')) || least)))} /><button type="button" aria-label={`${label}, more`} disabled={value >= most} onClick={() => set(value + 1)}>+</button></span></div>
  )
  return (
    <Group title="When">
      <div className="stack">
        <Chips label="Repeats every" value={kind} options={kinds} onChange={(k) => { const start = kinds.find((x) => x.value === k)!.start; change('at' in start && 'at' in when ? { ...start, at: when.at } : start) }} />
        {when.every === 'week' && <div className="days" role="group" aria-label="Days">{DAYS.map(([name, d]) => <button key={d} type="button" aria-pressed={when.days.includes(d)} onClick={() => { buzz(6); change({ ...when, days: when.days.includes(d) ? when.days.filter((x) => x !== d) : [...when.days, d] }) }}>{name}</button>)}</div>}
        {when.every === 'month' && number('Day of the month', when.day, 1, 31, (day) => change({ ...when, day }))}
        {when.every === 'minutes' && number('Every so many minutes', when.n, 1, 59, (n) => change({ ...when, n }))}
        {when.every === 'hours' && <>{number('Every so many hours', when.n, 1, 23, (n) => change({ ...when, n }))}{number('At minute', when.minute, 0, 59, (minute) => change({ ...when, minute }))}</>}
        {'at' in when && <label className="field"><span>Time</span><input type="time" value={when.at} required onChange={(e) => e.target.value && change({ ...when, at: e.target.value.slice(0, 5) })} /></label>}
        {own !== null && <Field label={cron ? 'Minute, hour, day, month, weekday' : 'As systemd writes it'} value={own} onChange={(text) => change({ every: 'own', text })} problem={good ? null : 'cron does not understand this. It takes five parts.'} />}
        <p className="says"><Icon name="clock" size={20} /><span><b>{kind === 'start' ? 'Every time the Pi starts' : own !== null ? (cron && good ? describeSchedule(own) : 'At a time of your own') : sayWhen(when)}</b>{next.length > 0 && <small>Next: {next.join(', ')}</small>}</span></p>
      </div>
    </Group>
  )
}

const About = ({ user }: { user: string }) => <p className="hint">{user === 'root' ? 'root may change everything on the Pi. A mistake can break the system.' : `It can do what ${user} can do, and starts in the home folder of ${user}.`}</p>

const useSureToDrop = (typed: boolean) => useBack(typed, () => ask({ title: 'Drop what you typed?', text: 'Nothing of it is saved yet.', answers: [{ label: 'Go back' }, { label: "Don't save", run: leavePage }] }))

/** Makes or changes a job, or a script that runs when the device starts. */
export function JobForm({ kind, id }: { kind: Kind; id: string | null }) {
  const me = useApp((s) => s.info!.user)
  const tasks = useManager((s) => s.tasks)
  const [task] = useState(() => tasks?.find((t) => t.id === id) ?? null)
  const [title, setTitle] = useState(task?.title ?? '')
  const [script, setScript] = useState<string | null>(task ? null : '')
  const [user, setUser] = useState(task?.user ?? me)
  const [when, setWhen] = useState<When>(task?.when ?? { every: 'day', at: '03:00' })
  const [net, setNet] = useState(task?.net ?? false)
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!task) return
    let mine = true
    scriptOf(task.id).then((t) => { if (mine) { setScript(t); setFirst(t) } }, (e) => mine && setProblem(toSshError(e).message))
    return () => void (mine = false)
  }, [task])
  const [first, setFirst] = useState('')
  useSureToDrop(title !== (task?.title ?? '') || (script !== null && script !== first))
  async function save() {
    const missing = !title.trim() ? 'Give it a name.' : !script?.trim() ? 'Write what it should do.' : kind === 'job' && when.every === 'week' && !when.days.length ? 'Choose at least one day.' : null
    setProblem(missing)
    if (missing) return buzz(40)
    setSaving(true)
    const worked = await saveTask({ id: task?.id ?? idFor(kind, title, new Set(tasks?.map((t) => t.id))), title, user, script: script!, when: kind === 'job' ? when : null, net, fresh: !task })
    setSaving(false)
    if (worked) leavePage()
  }
  return (
    <form className="contents" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <Bar title={task ? 'Edit' : kind === 'job' ? 'New job' : 'New script'} />
      <Scroll>
        <div className="stack">
          <Field label="Name" value={title} onChange={(t) => setTitle(t.slice(0, 80))} hint={kind === 'job' ? 'Copy the photos' : 'Turn the lights on'} />
          {script === null ? <Spinner text="Reading the script…" /> : <LongField label="Commands, as in the Terminal" value={script} onChange={setScript} rows={6} hint="rsync -a ~/photos/ /mnt/disk/photos/" />}
        </div>
        {kind === 'job' && <WhenPicker when={when} change={setWhen} />}
        <Group title="Who">
          <Chips label="Runs as" value={user} onChange={setUser} options={[...new Set([me, task?.user ?? me, 'root'])].map((u) => ({ value: u, name: u }))} />
          <About user={user} />
          {kind === 'startup' && <div className="card list"><SwitchRow title="Wait for the network" on={net} onChange={setNet} /></div>}
        </Group>
        {problem && <p className="problem after-map" role="alert">{problem}</p>}
      </Scroll>
      <footer className="thumb"><button className="strong wide" disabled={saving || script === null}>{saving && <i className="spinner" />}{task ? 'Save' : kind === 'job' ? 'Schedule it' : 'Add it'}</button></footer>
    </form>
  )
}

/** cron reads % as the end of the command, unless a \ is before it. */
const forCron = (command: string) => command.trim().replace(/(?<!\\)%/g, '\\%')

export function CronForm() {
  const info = useApp((s) => s.info!)
  const people = usePeople((s) => s.people)
  const [name, setName] = useState('')
  const [command, setCommand] = useState('')
  const [when, setWhen] = useState<When>({ every: 'day', at: '03:00' })
  const [user, setUser] = useState(info.user)
  const [keep, setKeep] = useState(false)
  const [file, setFile] = useState('cron.log')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [checked, setChecked] = useState<{ of: string; files: Checked[]; problem?: string } | null>(null)
  useEffect(() => void loadPeople(), [])
  const time = when.every === 'own' ? when.text : toCron(when)!
  const what = forCron(command)
  const log = file.trim().replace(/^~\//, '')
  const output = keep && log ? ` >> "${forCron(log.startsWith('/') ? log : `$HOME/${log}`)}" 2>&1` : ''
  // Brackets, so that the output of every command goes into the file and not only that of the last one.
  const whole = output && /[;&|]/.test(what) ? `(${what})` : what
  // An answer counts only for the command and the user it was given for.
  const asked = `${user} ${command}`
  const files = filesOf(command)
  useSureToDrop(!!command || !!name)
  async function look() {
    setChecking(true)
    setChecked(await checkFiles(user, files).then((all) => ({ of: asked, files: all }), (e) => ({ of: asked, files: [], problem: toSshError(e).message })))
    setChecking(false)
  }
  async function save() {
    const missing = !name.trim() ? 'Give it a name.' : !what ? 'Write what it should do.' : when.every === 'week' && !when.days.length ? 'Choose at least one day.' : time !== REBOOT && !parseSchedule(time) ? 'cron does not understand the time.' : keep && !log ? 'Name the file for the output.' : null
    setProblem(missing)
    if (missing) return buzz(40)
    setSaving(true)
    const worked = await addCron(user, `${time} ${whole}${output}`, name.trim())
    setSaving(false)
    if (worked) leavePage()
  }
  return (
    <form className="contents" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <Bar title="New line in cron" />
      <Scroll>
        <p className="lead"><small>A plain line for cron. If you want a log, a “Run it now” or several commands, make a job instead.</small></p>
        <Field label="Name" value={name} onChange={(t) => setName(t.slice(0, 80))} hint="Copy the photos" />
        <LongField label="Command" value={command} onChange={(t) => setCommand(t.replace(/\n/g, ' '))} rows={2} hint="/home/pi/backup.sh --all" />
        {files.length > 0 && <TextButton busy={checking} onClick={() => void look()}>Check the file</TextButton>}
        {checked?.of === asked && <ul className="found" role="status">{checked.problem && <li className="bad"><Icon name="warning" size={18} />{checked.problem}</li>}{checked.files.map((f) => <li key={f.how + f.file} className={f.found === 'ok' ? 'good' : 'bad'}><Icon name={f.found === 'ok' ? 'check' : 'warning'} size={18} />{sayFound(f, user)}</li>)}</ul>}
        <WhenPicker when={when} change={setWhen} cron />
        <Group title="Who"><Chips label="Runs as" value={user} onChange={setUser} options={[...new Set([info.user, ...(people?.all.map((p) => p.name) ?? []), 'root'])].map((u) => ({ value: u, name: u }))} /><About user={user} /></Group>
        <Group title="What it prints">
          <div className="stack"><div className="card list"><SwitchRow title="Add it to a file" note={keep ? undefined : 'Otherwise cron mails it, and without a mail program it is lost'} on={keep} onChange={setKeep} /></div>
            {keep && <Field label="File" value={file} onChange={setFile} />}
            <p className="shown-text"><b>{time}</b> {what ? whole : 'your command'}{output}</p></div>
        </Group>
        {problem && <p className="problem after-map" role="alert">{problem}</p>}
      </Scroll>
      <footer className="thumb"><button className="strong wide" disabled={saving}>{saving && <i className="spinner" />}Add to cron</button></footer>
    </form>
  )
}

/** Edits one line of cron. It stays where it is. */
function LineSheet({ job, onClose }: { job: Job; onClose: () => void }) {
  const mark = job.paused ? job.line!.slice(0, job.line!.indexOf('# ') + 2) : ''
  const [time, setTime] = useState(job.schedule ?? '')
  const [what, setWhat] = useState(job.command ?? '')
  // The files in /etc have no names for jobs.
  const system = job.source.startsWith('/etc/')
  const [name, setName] = useState(job.name ?? '')
  const good = time.trim() === REBOOT || !!parseSchedule(time.trim())
  return (
    <FormSheet title="Edit this job" text={`The line is in ${job.source}.`} button="Save" off={!good || !what.trim()} onClose={onClose}
      run={() => changeCron(job, `${mark}${time.trim()} ${system ? `${job.user} ` : ''}${what.trim()}`, name.trim()).then((done) => (done ? null : 'Not changed.'))}>
      {!system && <Field label="Name" value={name} onChange={(t) => setName(t.slice(0, 80))} hint={job.title} />}
      <Field label="When, as cron writes it" value={time} onChange={setTime} problem={good ? null : 'It takes five parts: minute, hour, day, month and weekday.'} />
      {good && <p className="says"><Icon name="clock" size={20} /><b>{time.trim() === REBOOT ? 'Every time the Pi starts' : describeSchedule(time.trim())}</b></p>}
      <LongField label="What" value={what} onChange={(t) => setWhat(t.replace(/\n/g, ' '))} rows={3} />
    </FormSheet>
  )
}
