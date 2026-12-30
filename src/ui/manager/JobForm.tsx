import { useEffect, useState } from 'react'
import { toSshError } from '../../backend'
import { addCron, changeCron, checkFiles, goToPage, saveTask, scriptOf, useManager } from '../../manager'
import { loadPeople, usePeople } from '../../people'
import { filesOf, linesOf, outputOf, sayFound, type Checked } from '../../probe/command'
import { parseSchedule, PAUSED } from '../../probe/cron'
import type { Job } from '../../probe/read'
import { fromCron, idFor, toCron, type Task, type When } from '../../probe/tasks'
import { useApp } from '../../store'
import { Icon } from '../icons'
import { Choice } from '../Monitor'
import { plain, WhenPicker } from './TaskForm'

/** cron reads % as the end of the command, unless a \ is before it. */
const forCron = (command: string) => command.trim().replace(/(?<!\\)%/g, '\\%')

type Kind = 'cron' | 'timer'
const KINDS: { value: Kind; name: string }[] = [{ value: 'cron', name: 'Cron job' }, { value: 'timer', name: 'Systemd timer' }]
const ABOUT: Record<Kind, string> = {
  cron: 'One line in a list of cron, the classic way. A run is skipped if the device is off at that time, and there is no log of its own.',
  timer: 'A script with a timer of systemd. It has a log, says if the last run worked, and makes up for a missed run when the device is on again.',
}
/** Where a new kind starts, as a time of one's own and the start of the Pi are written differently or not known there. */
const START: When = { every: 'day', at: '03:00' }

/** Makes a job, or changes the one it gets: a line in a crontab, or a timer of systemd with a script. */
export function JobForm({ line, task, close }: { line?: Job; task?: Task; close: () => void }) {
  const info = useApp((s) => s.info)!
  const people = usePeople((s) => s.people)
  const tasks = useManager((s) => s.tasks)
  const [kind, setKind] = useState<Kind>(task ? 'timer' : 'cron')
  const cron = kind === 'cron'
  const old = line ?? task
  const system = !!line?.source.startsWith('/etc/') // these files name the user in the line, and have no names for jobs
  const [was] = useState(() => outputOf(line?.command ?? ''))
  const [first] = useState<When>(() => (line?.schedule ? fromCron(line.schedule) : task?.when ?? START))
  const [name, setName] = useState(task?.title ?? line?.name ?? '')
  const [command, setCommand] = useState(was.command)
  const [reading, setReading] = useState(!!task)
  const [when, setWhen] = useState<When>(first)
  const [user, setUser] = useState(old?.user ?? info.user)
  const [keep, setKeep] = useState<'no' | 'file'>(was.file ? 'file' : 'no')
  const [file, setFile] = useState(was.file ?? 'cron.log')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [checked, setChecked] = useState<{ of: string; files: Checked[]; problem?: string } | null>(null)
  useEffect(() => void loadPeople(), [])
  useEffect(() => {
    if (!task) return
    let current = true
    scriptOf(task.id).then((t) => { if (current) { setCommand(t); setReading(false) } }, (e) => current && setProblem(toSshError(e).message))
    return () => void (current = false)
  }, [task])

  function choose(next: Kind) {
    if (next === kind) return
    setKind(next)
    setProblem(null)
    if (when.every === 'own') setWhen(START)
  }
  // What nobody touched stays as it was written, such as @daily or a % that is meant for cron.
  const time = line && when === first ? line.schedule! : when.every === 'own' ? when.text : toCron(when)!
  const what = line && command === was.command ? command : forCron(command)
  const log = file.trim().replace(/^~\//, '')
  const path = log.startsWith('/') ? log : `$HOME/${log}`
  const output = keep === 'file' && log ? ` >> "${forCron(path)}" 2>&1` : ''
  // Brackets, so that the output of every command goes into the file and not only that of the last one.
  const whole = output && /[;&|]/.test(what) ? `(${what})` : what
  const same = !!line && command === was.command && keep === (was.file ? 'file' : 'no') && (keep === 'no' || file === was.file)
  const who = line ? [user] : [...new Set([info.user, ...(task ? [task.user] : []), ...(people?.all.map((p) => p.name) ?? []), 'root'])]
  const other = user !== info.user
  const missing = !name.trim() && !line ? 'Give it a name.' : !what ? 'Write what it should do.' : when.every === 'week' && !when.days.length ? 'Choose at least one day.' : !cron ? null : what.includes('\n') ? 'A cron job takes one line. Put the commands in one line, or choose systemd timer.' : time !== '@reboot' && !parseSchedule(time) ? 'cron does not understand the time.' : keep === 'file' && !log ? 'Name the file for the output.' : null

  // An answer counts only for the command and the user it was given for.
  const asked = `${kind} ${user} ${command}`
  const result = checked?.of === asked ? checked : null
  // cron looks for programs in fewer folders than systemd, so a program without a folder is only checked for cron.
  const files = filesOf(linesOf(command)).filter((f) => cron || f.how === 'read' || f.file.includes('/'))
  async function look() {
    setChecking(true)
    setChecked(await checkFiles(user, files).then((all) => ({ of: asked, files: all }), (e) => ({ of: asked, files: [], problem: toSshError(e).message })))
    setChecking(false)
  }

  async function save() {
    setProblem(missing)
    if (missing) return
    setSaving(true)
    const text = `${time} ${system ? `${user} ` : ''}${same ? line!.command : whole + output}`
    const worked = line ? await changeCron(line, (line.paused ? PAUSED : '') + text, name.trim())
      : cron ? await addCron(user, text, name.trim())
        : await saveTask({ id: task?.id ?? idFor('job', name, new Set(tasks?.map((t) => t.id))), title: name, user, script: command, when, net: task?.net ?? false, fresh: !task })
    setSaving(false)
    if (!worked) return
    close()
    if (cron) goToPage(time === '@reboot' ? 'startup' : 'jobs') // where it is listed
  }
  return (
    <form className="sm-page mg-form" onSubmit={(e) => { e.preventDefault(); void save() }} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="sm-steps">
        <button type="button" className="sm-dots" aria-label="Back" onClick={close}><Icon name="back" size={16} /></button>
        <h2>{task?.title ?? line?.title ?? 'New job'}</h2>
      </div>
      <section className="sm-card">
        <h3>Kind</h3>
        <div className="mg-who">
          <Choice label="Kind of job" value={kind} options={KINDS.filter((k) => !old || k.value === kind)} onChange={choose} />
          <small>{ABOUT[kind]}</small>
        </div>
      </section>
      <section className="sm-card">
        <h3>What</h3>
        {!system && <input className="sm-field" aria-label="Name" placeholder={line ? `Name, now shown as ${line.title}` : 'Name, such as Copy the photos'} maxLength={80} value={name} autoFocus onChange={(e) => setName(e.target.value)} />}
        <textarea className="sm-field mg-script" aria-label="Command" rows={cron ? 2 : 7} placeholder={cron ? '/home/pi/backup.sh --all' : 'Commands, as you would type them in the Terminal.\nrsync -a ~/photos/ /mnt/disk/photos/'} disabled={reading} value={reading ? 'Reading the script…' : command} onChange={(e) => setCommand(cron && !command.includes('\n') ? e.target.value.replace(/\n/g, ' ') : e.target.value)} {...plain}
          onKeyDown={(e) => { if (cron && e.key === 'Enter') { e.preventDefault(); e.currentTarget.form!.requestSubmit() } }} />
        <div className="mg-check">
          <small>{cron ? 'One line. Write the full path of a script, because cron looks for programs in few folders.' : 'As many lines as you like. They are kept on the device as a script.'}</small>
          <button type="button" className="mg-add" disabled={!files.length || checking} onClick={() => void look()}>{checking ? <span className="spinner" /> : <Icon name="search" size={14} />} {checking ? 'Checking…' : 'Check the file'}</button>
        </div>
        {result && (
          <ul className="mg-found" role="status">
            {result.problem && <li className="bad"><Icon name="warning" size={15} /><span>{result.problem}</span></li>}
            {result.files.map((f) => <li key={f.how + f.file} className={f.found === 'ok' ? 'good' : 'bad'}><Icon name={f.found === 'ok' ? 'check' : 'warning'} size={15} /><span>{sayFound(f, user)}</span></li>)}
          </ul>
        )}
      </section>
      <WhenPicker when={when} change={setWhen} inCron={cron} />
      <section className="sm-card">
        <h3>Who</h3>
        <div className="mg-who">
          <Choice label="Runs as" value={user} options={who.map((u) => ({ value: u, name: u }))} onChange={setUser} />
          <small>{user === 'root' ? 'root may change everything on the device. A mistake in the command can break the system.' : `It can do what ${user} can do, and starts in the home folder of ${user}.`}</small>
        </div>
        {cron && !line && other && !info.sawOtherUsers && <p className="mg-says"><Icon name="lock" size={15} /><span>The device asks for your password when you add it. The job won’t show in the list afterwards, because the device asks for a password to read the jobs of {user} too.</span></p>}
      </section>
      {cron && <><section className="sm-card">
        <h3>What it prints</h3>
        <div className="mg-who">
          <Choice label="What it prints" value={keep} options={[{ value: 'no', name: 'Leave to cron' }, { value: 'file', name: 'Add to a file' }]} onChange={setKeep} />
          {keep === 'file' ? <input className="sm-field command mg-out" aria-label="File for the output" value={file} onChange={(e) => setFile(e.target.value)} {...plain} /> : <small>{/>/.test(what) ? 'What the command does not write to a file itself, cron mails to the user.' : 'cron mails it to the user.'} Without a mail program on the device, it is lost.</small>}
        </div>
        {keep === 'file' && <small>{log.startsWith('/') ? `${user} must be allowed to write there.` : `In the home folder of ${user}. Errors go there too.`}</small>}
      </section>
      <section className="mg-newline" aria-label="The line for cron">
        <header>{line ? `The line in ${line.group === 'mine' ? `the crontab of ${user}` : line.source}` : `New line in the crontab of ${user}`}{line?.paused && ', paused'}</header>
        <code><b>{time}</b> {system && `${user} `}{same ? line!.command : <>{what ? whole : <i>your command</i>}<u>{output}</u></>}</code>
      </section></>}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="buttons"><button type="button" onClick={close}>Cancel</button><button className="sm-go" disabled={saving || reading}>{saving ? <><span className="spinner" /> {old ? 'Saving…' : 'Adding…'}</> : old ? 'Save' : 'Add job'}</button></div>
    </form>
  )
}
