import { useEffect, useState } from 'react'
import { toSshError } from '../../backend'
import { addCron, checkFiles, goToPage } from '../../manager'
import { loadPeople, usePeople } from '../../people'
import { filesOf, sayFound, type Checked } from '../../probe/command'
import { parseSchedule } from '../../probe/cron'
import { toCron, type When } from '../../probe/tasks'
import { useApp } from '../../store'
import { Icon } from '../icons'
import { Choice } from '../Monitor'
import { plain, WhenPicker } from './TaskForm'

/** cron reads % as the end of the command, unless a \ is before it. */
const forCron = (command: string) => command.trim().replace(/(?<!\\)%/g, '\\%')

/** Adds a line to a crontab. */
export function CronForm({ close }: { close: (added: boolean) => void }) {
  const info = useApp((s) => s.info)!
  const people = usePeople((s) => s.people)
  const [command, setCommand] = useState('')
  const [when, setWhen] = useState<When>({ every: 'day', at: '03:00' })
  const [user, setUser] = useState(info.user)
  const [keep, setKeep] = useState<'no' | 'file'>('no')
  const [file, setFile] = useState('cron.log')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [checked, setChecked] = useState<{ of: string; files: Checked[]; problem?: string } | null>(null)
  useEffect(() => void loadPeople(), [])

  const time = when.every === 'own' ? when.text : toCron(when)!
  const what = forCron(command)
  const log = file.trim().replace(/^~\//, '')
  const path = log.startsWith('/') ? log : `$HOME/${log}`
  const output = keep === 'file' && log ? ` >> "${forCron(path)}" 2>&1` : ''
  // Brackets, so that the output of every command goes into the file and not only that of the last one.
  const whole = output && /[;&|]/.test(what) ? `(${what})` : what
  const who = [...new Set([info.user, ...(people?.all.map((p) => p.name) ?? []), 'root'])]
  const other = user !== info.user
  const missing = !what ? 'Write what it should do.' : when.every === 'week' && !when.days.length ? 'Choose at least one day.' : time !== '@reboot' && !parseSchedule(time) ? 'cron does not understand the time.' : keep === 'file' && !log ? 'Name the file for the output.' : null

  // An answer counts only for the command and the user it was given for.
  const asked = `${user} ${command}`
  const result = checked?.of === asked ? checked : null
  const files = filesOf(command)
  async function look() {
    setChecking(true)
    setChecked(await checkFiles(user, files).then((all) => ({ of: asked, files: all }), (e) => ({ of: asked, files: [], problem: toSshError(e).message })))
    setChecking(false)
  }

  async function save() {
    setProblem(missing)
    if (missing) return
    setSaving(true)
    const worked = await addCron(user, `${time} ${whole}${output}`)
    setSaving(false)
    if (worked) close(true)
    if (worked && time === '@reboot') goToPage('startup') // those are listed there
  }
  return (
    <form className="sm-page mg-form" onSubmit={(e) => { e.preventDefault(); void save() }} onKeyDown={(e) => e.key === 'Escape' && close(false)}>
      <div className="sm-steps">
        <button type="button" className="sm-dots" aria-label="Back" onClick={() => close(false)}><Icon name="back" size={16} /></button>
        <h2>New cron job</h2>
      </div>
      <p className="hint">This adds a plain line to cron. If you want a log, a Run now button or several commands, make a job with New job instead.</p>
      <section className="sm-card">
        <h3>What</h3>
        <textarea className="sm-field mg-script" aria-label="Command" rows={2} autoFocus placeholder="/home/pi/backup.sh --all" value={command} onChange={(e) => setCommand(e.target.value.replace(/\n/g, ' '))} {...plain}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.form!.requestSubmit() } }} />
        <div className="mg-check">
          <small>One line. Write the full path of a script, because cron looks for programs in few folders.</small>
          <button type="button" className="mg-add" disabled={!files.length || checking} onClick={() => void look()}>{checking ? <span className="spinner" /> : <Icon name="search" size={14} />} {checking ? 'Checking…' : 'Check the file'}</button>
        </div>
        {result && (
          <ul className="mg-found" role="status">
            {result.problem && <li className="bad"><Icon name="warning" size={15} /><span>{result.problem}</span></li>}
            {result.files.map((f) => <li key={f.how + f.file} className={f.found === 'ok' ? 'good' : 'bad'}><Icon name={f.found === 'ok' ? 'check' : 'warning'} size={15} /><span>{sayFound(f, user)}</span></li>)}
          </ul>
        )}
      </section>
      <WhenPicker when={when} change={setWhen} inCron />
      <section className="sm-card">
        <h3>Who</h3>
        <div className="mg-who">
          <Choice label="Runs as" value={user} options={who.map((u) => ({ value: u, name: u }))} onChange={setUser} />
          <small>{user === 'root' ? 'root may change everything on the Pi. A mistake in the command can break the system.' : `It can do what ${user} can do, and starts in the home folder of ${user}.`}</small>
        </div>
        {other && !info.sawOtherUsers && <p className="mg-says"><Icon name="lock" size={15} /><span>The Pi asks for your password when you add it. The job won’t show in the list afterwards, because the Pi asks for a password to read the jobs of {user} too.</span></p>}
      </section>
      <section className="sm-card">
        <h3>What it prints</h3>
        <div className="mg-who">
          <Choice label="What it prints" value={keep} options={[{ value: 'no', name: 'Leave to cron' }, { value: 'file', name: 'Add to a file' }]} onChange={setKeep} />
          {keep === 'file' ? <input className="sm-field command mg-out" aria-label="File for the output" value={file} onChange={(e) => setFile(e.target.value)} {...plain} /> : <small>cron mails it to the user. Without a mail program on the Pi, it is lost.</small>}
        </div>
        {keep === 'file' && <small>{log.startsWith('/') ? `${user} must be allowed to write there.` : `In the home folder of ${user}. Errors go there too.`}</small>}
      </section>
      <section className="mg-newline" aria-label="The line for cron">
        <header>New line in the crontab of {user}</header>
        <code><b>{time}</b> {what ? whole : <i>your command</i>}<u>{output}</u></code>
      </section>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="buttons"><button type="button" onClick={() => close(false)}>Cancel</button><button className="sm-go" disabled={saving}>{saving ? <><span className="spinner" /> Adding…</> : 'Add to cron'}</button></div>
    </form>
  )
}
