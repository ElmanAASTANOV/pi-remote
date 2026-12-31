import { useEffect, useState } from 'react'
import { say } from '../../language'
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
const KINDS: { value: Kind; name: string }[] = [{ value: 'cron', name: say('jobForm.cronJob') }, { value: 'timer', name: say('jobForm.systemdTimer') }]
const ABOUT: Record<Kind, string> = {
  cron: say('jobForm.oneLineListCron'),
  timer: say('jobForm.scriptWithTimerSystemd'),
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
  const missing = !name.trim() && !line ? say('jobForm.giveName') : !what ? say('jobForm.writeWhatShouldDo') : when.every === 'week' && !when.days.length ? say('jobForm.chooseLeastOneDay') : !cron ? null : what.includes('\n') ? say('jobForm.cronJobTakesOne') : time !== '@reboot' && !parseSchedule(time) ? say('jobForm.cronDoesNotUnderstand') : keep === 'file' && !log ? say('jobForm.nameFileOutput') : null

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
        <button type="button" className="sm-dots" aria-label={say('jobForm.back')} onClick={close}><Icon name="back" size={16} /></button>
        <h2>{task?.title ?? line?.title ?? say('jobForm.newJob')}</h2>
      </div>
      <section className="sm-card">
        <h3>{say('jobForm.kind')}</h3>
        <div className="mg-who">
          <Choice label={say('jobForm.kindJob')} value={kind} options={KINDS.filter((k) => !old || k.value === kind)} onChange={choose} />
          <small>{ABOUT[kind]}</small>
        </div>
      </section>
      <section className="sm-card">
        <h3>{say('jobForm.what')}</h3>
        {!system && <input className="sm-field" aria-label={say('jobForm.name')} placeholder={line ? say('jobForm.nameNowShownAs', { title: line.title }) : say('jobForm.nameSuchAsCopy')} maxLength={80} value={name} autoFocus onChange={(e) => setName(e.target.value)} />}
        <textarea className="sm-field mg-script" aria-label={say('jobForm.command')} rows={cron ? 2 : 7} placeholder={cron ? '/home/pi/backup.sh --all' : say('jobForm.commandsAsWouldType')} disabled={reading} value={reading ? say('jobForm.readingScript') : command} onChange={(e) => setCommand(cron && !command.includes('\n') ? e.target.value.replace(/\n/g, ' ') : e.target.value)} {...plain}
          onKeyDown={(e) => { if (cron && e.key === 'Enter') { e.preventDefault(); e.currentTarget.form!.requestSubmit() } }} />
        <div className="mg-check">
          <small>{cron ? say('jobForm.oneLineWriteFull') : say('jobForm.asManyLinesAs')}</small>
          <button type="button" className="mg-add" disabled={!files.length || checking} onClick={() => void look()}>{checking ? <span className="spinner" /> : <Icon name="search" size={14} />} {checking ? say('jobForm.checking') : say('jobForm.checkFile')}</button>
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
        <h3>{say('jobForm.who')}</h3>
        <div className="mg-who">
          <Choice label={say('jobForm.runsAs')} value={user} options={who.map((u) => ({ value: u, name: u }))} onChange={setUser} />
          <small>{user === 'root' ? say('jobForm.rootMayChangeEverything') : say('jobForm.canDoWhatCan', { user })}</small>
        </div>
        {cron && !line && other && !info.sawOtherUsers && <p className="mg-says"><Icon name="lock" size={15} /><span>{say('jobForm.deviceAsksPasswordWhen', { user })}</span></p>}
      </section>
      {cron && <><section className="sm-card">
        <h3>{say('jobForm.whatPrints')}</h3>
        <div className="mg-who">
          <Choice label={say('jobForm.whatPrints')} value={keep} options={[{ value: 'no', name: say('jobForm.leaveCron') }, { value: 'file', name: say('jobForm.addFile') }]} onChange={setKeep} />
          {keep === 'file' ? <input className="sm-field command mg-out" aria-label={say('jobForm.fileOutput')} value={file} onChange={(e) => setFile(e.target.value)} {...plain} /> : <small>{say(/>/.test(what) ? 'jobForm.cronMailsRest' : 'jobForm.cronMails')}</small>}
        </div>
        {keep === 'file' && <small>{log.startsWith('/') ? say('jobForm.mustBeAllowedWrite', { user }) : say('jobForm.homeFolderErrorsGo', { user })}</small>}
      </section>
      <section className="mg-newline" aria-label={say('jobForm.lineCron')}>
        <header>{!line ? say('jobForm.newLineCrontab', { user }) : line.group === 'mine' ? say('jobForm.lineInCrontab', { user }) : say('jobForm.lineIn', { source: line.source })}{line?.paused && `, ${say('jobForm.paused')}`}</header>
        <code><b>{time}</b> {system && `${user} `}{same ? line!.command : <>{what ? whole : <i>{say('jobForm.yourCommand')}</i>}<u>{output}</u></>}</code>
      </section></>}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="buttons"><button type="button" onClick={close}>{say('jobForm.cancel')}</button><button className="sm-go" disabled={saving || reading}>{saving ? <><span className="spinner" /> {old ? say('jobForm.saving') : say('jobForm.adding')}</> : old ? say('jobForm.save') : say('jobForm.addJob')}</button></div>
    </form>
  )
}
