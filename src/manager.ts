/** What the pages of Service Manager know about the system of the device. Each page reads only while it is open. */
import { create } from 'zustand'
import { say } from './language'
import { backend, newWatch, toSshError } from './backend'
import { guard, refused } from './guard'
import { readChecked, type Checked, type Needed } from './probe/command'
import { PAUSED } from './probe/cron'
import { journalArgs, readJournal, readJournalFacts, type JournalFacts, type LogFilter, type LogLine } from './probe/journal'
import type { Job } from './probe/read'
import { readBoot, readTasks, toCalendar, type BootTimes, type SystemTimer, type Task, type When } from './probe/tasks'
import { dangerOf, readUnits, type Unit, type UnitAction } from './probe/units'
import { onDevice, openApp, refresh, tell, useApp } from './store'

export type ManagerPage = 'apps' | 'web' | 'names' | 'units' | 'jobs' | 'startup' | 'certs' | 'logs'

interface State {
  page: ManagerPage
  units: Unit[] | null
  tasks: Task[] | null
  timers: SystemTimer[]
  boot: BootTimes | null
  facts: JournalFacts | null
  /** Why the page that is open has nothing to show. */
  problem: string | null
  /** What has a change on its way: names of services, jobs and timers. */
  busy: ReadonlySet<string>
  /** The service whose log the Logs page opens with. */
  logOf: string
}

const NOTHING: State = { page: 'apps', units: null, tasks: null, timers: [], boot: null, facts: null, problem: null, busy: new Set(), logOf: '' }
export const useManager = create<State>(() => NOTHING)
const { getState: get, setState: set } = useManager
const here = () => useApp.getState().device
export const admin = () => (useApp.getState().info?.user === 'root' ? null : 'root')

useApp.subscribe((now, before) => {
  if (now.device !== before.device) set(NOTHING)
})

export const goToPage = (page: ManagerPage) => set({ page, problem: null, logOf: '' })
export function openManager(page: ManagerPage) {
  goToPage(page)
  openApp('services')
}
export const showLog = (unit: string) => set({ page: 'logs', problem: null, logOf: unit })

/** Reads as the one who signed in. An answer for a device that is no longer open is dropped. */
async function read(name: 'units' | 'tasks' | 'boot' | 'journal-facts', keep: (text: string) => Partial<State>) {
  const device = here()
  if (!device) return
  try {
    const text = await backend.tool({ id: device.id, as: null }, name, [])
    if (here() === device) set({ ...keep(text), problem: null })
  } catch (e) {
    if (here() === device) set({ problem: toSshError(e).message })
  }
}
/** The clock of the device, which may differ from the one of this Mac. */
export function deviceNow(): number {
  const { info, takenAt } = useApp.getState()
  return info ? info.clock.now + (Date.now() - takenAt) : Date.now()
}
export const readAllUnits = () => read('units', (t) => ({ units: readUnits(t, deviceNow()) }))
export const readAllTasks = () => read('tasks', (t) => readTasks(t, deviceNow()))
export const readLastBoot = () => read('boot', (t) => ({ boot: readBoot(t) }))
export const readFacts = () => read('journal-facts', (t) => ({ facts: readJournalFacts(t) }))

/** Runs a change with a sign of life on `id`. Says if it worked. */
async function change(id: string, run: () => Promise<unknown>, after: () => Promise<unknown>, done?: string): Promise<boolean> {
  if (get().busy.has(id)) return false
  set((s) => ({ busy: new Set([...s.busy, id]) }))
  let worked = true
  try {
    await run()
    if (done) tell({ text: done })
  } catch (e) {
    worked = false
    refused(e)
  }
  await after()
  set((s) => ({ busy: new Set([...s.busy].filter((b) => b !== id)) }))
  return worked
}
const asRoot = (name: Parameters<typeof backend.tool>[1], args: string[], input?: string) => () => onDevice(admin(), (on) => backend.tool(on, name, args, input))

// ---- services of the system ----

const DONE = { start: 'manager.runs', stop: 'manager.isStopped', restart: 'manager.runsAgain', on: 'manager.nowStartsWithDevice', off: 'manager.noLongerStartsWith', kill: 'manager.wasForcedQuit' } as const satisfies Record<UnitAction, string>

export async function changeUnit(unit: Unit, what: UnitAction) {
  const danger = dangerOf(unit, what)
  if (danger && !(await guard(danger))) return
  await change(unit.id, asRoot('unit', [what, unit.id]), readAllUnits, say(DONE[what], { name: unit.name }))
}

// ---- jobs and scripts at startup ----

export interface TaskEdit { id: string; title: string; user: string; script: string; when: When | null; net: boolean; fresh: boolean }

export const saveTask = (t: TaskEdit) =>
  change(t.id, asRoot('task-save', [t.id, t.title.trim(), t.user, t.when ? toCalendar(t.when) : '', t.net ? 'yes' : 'no', t.fresh ? 'yes' : 'no'], t.script.replace(/\s*$/, '\n')), readAllTasks, say(t.fresh ? 'manager.isSetUp' : 'manager.isSaved', { title: t.title.trim() }))

export async function changeTask(t: Task, what: 'run' | 'stop' | 'on' | 'off' | 'delete') {
  if (what === 'delete' && !(await guard({
    title: say('manager.delete', { title: t.title }),
    button: say('manager.deleteIt'),
    points: [say('manager.scriptGoneGoodDoes'), ...(t.running ? [say('manager.runsRightNowStops')] : [])],
  }))) return
  await change(t.id, asRoot('task', [what, t.id]), readAllTasks, what === 'run' ? say('manager.started', { title: t.title }) : what === 'delete' ? say('manager.isDeleted', { title: t.title }) : undefined)
}

/** The script of a task. Only root and its user may read it. */
export const scriptOf = async (id: string): Promise<string> => {
  const read = (as: string | null) => onDevice(as, (on) => backend.tool(on, 'task-text', [id]))
  return read(null).catch((e) => {
    if (toSshError(e).kind !== 'denied') throw e
    return read('root')
  })
}

export async function changeTimer(t: SystemTimer, what: 'on' | 'off' | 'run') {
  if (what === 'off' && !(await guard({
    title: say('manager.turnOff', { title: t.title }),
    button: say('manager.turnOff2'),
    points: [say('manager.cameWithSystemOr'), say('manager.canTurnAgainHere')],
  }))) return
  await change(t.id, asRoot('timer', [what, t.id]), readAllTasks, what === 'run' ? say('manager.started2', { value: t.starts.replace(/\.service$/, '') }) : undefined)
}

// ---- lines of cron ----

/** Whose crontab a job is in, and in which file. */
function placeOf(job: Job): { who: string; file: string; as: string | null } {
  if (job.source.startsWith('/etc/')) return { who: '', file: job.source, as: admin() }
  return job.group === 'mine' ? { who: '', file: '', as: null } : { who: job.user ?? '', file: '', as: admin() }
}

/** Changes one line and its name, and no other. An empty line deletes both. */
export async function changeCron(job: Job, line: string, name = job.name ?? ''): Promise<boolean> {
  const { who, file, as } = placeOf(job)
  if ((file || !line) && !(await guard({
    title: line ? say('manager.changeJobSystem') : say('manager.delete', { title: job.title }),
    button: line ? say('manager.changeIt') : say('manager.deleteIt'),
    points: [line ? say('manager.lineSystemOrProgram', { file }) : say('manager.lineGoneGoodKeep')],
  }))) return false
  return change(job.id, () => onDevice(as, (on) => backend.tool(on, 'cron', [who, file, job.line ?? '', line, job.name ?? '', name])), refresh)
}
/** Adds a line at the end of the crontab of `user`. The lines that are there stay as they are. */
export const addCron = (user: string, line: string, name: string) => {
  const mine = user === useApp.getState().info?.user
  return change('cron-new', () => onDevice(mine ? null : admin(), (on) => backend.tool(on, 'cron', [mine ? '' : user, '', '', line, '', name])), refresh, say('manager.setUp', { name }))
}
/** Looks at the files of a command as the user who will run it, because the answer depends on who asks. */
export async function checkFiles(user: string, needed: Needed[]): Promise<Checked[]> {
  const as = user === useApp.getState().info?.user ? null : user
  return readChecked(needed, await onDevice(as, (on) => backend.tool(on, 'cron-check', [], needed.map((n) => `${n.how}\t${n.file}\n`).join(''))))
}
export const pauseCron = (job: Job) => changeCron(job, job.paused ? job.line!.slice(PAUSED.length) : PAUSED + job.line!)

// ---- logs ----

/** Logs as root if this user may not see all of them. */
const logReader = () => (get().facts?.all === false ? admin() : null)
const BATCH = 1500

/** Sends what is there, and then each new line while `live`. Gives back what ends it. */
export function followJournal(filter: LogFilter, live: boolean, onLines: (lines: LogLine[], fresh: boolean) => void, onProblem: (text: string) => void): () => void {
  let over = false
  let watch: number | null = null
  const as = logReader()
  const fail = (e: unknown) => !over && onProblem(toSshError(e).message)
  void (async () => {
    try {
      if (!live) {
        const text = await onDevice(as, (on) => backend.tool(on, 'journal', journalArgs(filter, BATCH, false)))
        if (!over) onLines(readJournal(text), true)
        return
      }
      let fresh = true
      await onDevice(as, (on) => {
        if (over) return Promise.reject({ kind: 'stopped', message: '' })
        watch = newWatch()
        return backend.watchTool(on, watch, 'journal', journalArgs(filter, BATCH, true), (text) => {
          if (over) return
          onLines(readJournal(text), fresh)
          fresh = false
        })
      })
    } catch (e) {
      fail(e)
    }
  })()
  return () => {
    over = true
    if (watch !== null) backend.stopWatch(watch)
  }
}

export async function changeJournal(what: 'keep' | 'forget' | 'shrink', size = '') {
  const danger = {
    keep: null,
    forget: { title: say('manager.forgetLogsEachRestart'), button: say('manager.forgetThem'), points: [say('manager.afterCrashCanNo'), say('manager.logsDiskStayThere')] },
    shrink: { title: say('manager.keepOnlyNewestLogs', { value: size.replace('M', ' MB') }), button: say('manager.deleteOldLogs'), points: [say('manager.deviceDeletesOlderLines')] },
  }[what]
  if (danger && !(await guard(danger))) return
  await change('journal', asRoot('journal-do', [what, size]), readFacts, what === 'keep' ? say('manager.logsNowOutlastRestart') : what === 'forget' ? say('manager.logsNowGoWith') : say('manager.oldLogsAreGone'))
}

export async function exportLog(name: string, lines: LogLine[]) {
  const text = lines.map((l) => `${new Date(l.at).toISOString()} ${l.severity.padEnd(5)} ${l.from}${l.pid ? `[${l.pid}]` : ''}: ${l.text}`).join('\n')
  try {
    const file = await backend.saveText(name, `${text}\n`)
    tell({ text: say('manager.savedDownloads', { value: file.slice(file.lastIndexOf('/') + 1) }) })
  } catch (e) {
    refused(e)
  }
}
