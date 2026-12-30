/** The live side of the System Monitor: starts and stops the readings and keeps what they add up to. */
import { create } from 'zustand'
import { backend, newWatch, toSshError } from './backend'
import { guard } from './guard'
import { branch } from './probe/processes'
import { observe, type Observed, type Process } from './probe/monitor'
import { ask, fileName, onDevice, openApp, tell, useApp } from './store'

export type MonitorPage = 'overview' | 'cpu' | 'gpu' | 'memory' | 'storage' | 'network' | 'processes'
const PAGE = 'monitor-page'
/** Seconds between two readings that you can choose from. */
export const RATES = [1, 2, 5, 10, 30]
const RATE = 'monitor-every'
const savedRate = Number(localStorage.getItem(RATE))
const TRY_AGAIN = 4000

interface MonitorState {
  now: Observed | null
  page: MonitorPage
  /** Seconds between two readings. */
  every: number
  /** When the last reading came in, by this Mac's clock. */
  readAt: number
  /** Processes that were asked to end and have not yet. */
  ending: ReadonlySet<string>
  /** Seconds the charts reach back. */
  range: number
  paused: boolean
  /** True when the device shows us only our own user's processes in full. */
  limited: boolean
  /** True while readings come in. */
  live: boolean
  problem: string | null
  selected: number | null
  /** The process whose log is open. */
  log: Process | null
}

export const useMonitor = create<MonitorState>(() => ({
  now: null, page: (sessionStorage.getItem(PAGE) as MonitorPage | null) ?? 'overview', every: RATES.includes(savedRate) ? savedRate : 2, readAt: 0, ending: new Set(), range: 120, paused: false, limited: false, live: false, problem: null, selected: null, log: null,
}))
const { getState: get, setState: set } = useMonitor

export function showPage(page: MonitorPage) {
  sessionStorage.setItem(PAGE, page)
  set({ page, log: null })
}

/** Counts for all pages and all devices. */
export function setEvery(every: number) {
  localStorage.setItem(RATE, String(every))
  set({ every })
  if (watching !== null) startWatching()
}

export function openMonitor(page: MonitorPage) {
  showPage(page)
  openApp('monitor')
}

export function showProcess(pid: number) {
  showPage('processes')
  set({ selected: pid })
}

/** Who to ask as. Root sees all processes in full. Null when that is not possible or not needed. */
const viewer = () => (get().limited || useApp.getState().info?.user === 'root' ? null : 'root')

/** What the script on the device calls the pages. It reads only what the open one shows. */
const LETTERS: Record<MonitorPage, string> = { overview: 'o', cpu: 'c', gpu: 'g', memory: 'm', storage: 's', network: 'n', processes: 'p' }
const letter = () => LETTERS[get().page] ?? LETTERS.processes

let watching: number | null = null
/** When the script was told of another page. It takes a moment until a reading shows that. */
let toldAt = 0
function tellPage() {
  if (watching === null) return
  toldAt = Date.now()
  void backend.tellWatch(watching, letter()).catch(() => {})
}
useMonitor.subscribe((now, before) => { if (now.page !== before.page) tellPage() })

let watchedDevice: string | null = null
let retry: ReturnType<typeof setTimeout> | undefined

/** With `insist`, asks for the password if the device wants one. Otherwise it makes do with what this user may see. */
export function startWatching(insist = false) {
  stopWatching()
  const device = useApp.getState().device
  if (!device) return
  if (watchedDevice !== device.id) set({ now: null, limited: false, problem: null, selected: null, log: null })
  watchedDevice = device.id
  const mine = (watching = newWatch())
  const as = insist && useApp.getState().info?.user !== 'root' ? 'root' : viewer()
  const run = (on: { id: string; as: string | null }) =>
    backend.watch(on, mine, get().every, letter(), (text) => {
      if (watching !== mine) return
      // The page may have changed before the script could listen.
      if (!text.includes(`@page ${letter()}\n`) && Date.now() - toldAt > 3000) tellPage()
      set({ now: observe(get().now, text), readAt: Date.now(), live: true, problem: null, ...(as && { limited: false }) })
    })
  ;(insist ? onDevice(as, run) : run({ id: device.id, as })).catch((e) => {
    if (watching !== mine) return
    const { kind, message } = toSshError(e)
    if (as && ['needsPassword', 'wrongPassword', 'noAdmin', 'stopped', 'missing'].includes(kind)) {
      set({ limited: true })
      if (insist && kind !== 'stopped') tell({ bad: true, text: `${message}.` })
      return startWatching()
    }
    set({ problem: message || 'The device stopped sending readings.' })
    retry = setTimeout(() => watching === mine && startWatching(), TRY_AGAIN)
  })
}

export function stopWatching() {
  clearTimeout(retry)
  if (watching !== null) backend.stopWatch(watching)
  watching = null
  if (get().live) set({ live: false })
}

export const idOf = (p: Process) => `${p.pid}:${p.start}`
const as = () => ({ id: useApp.getState().device!.id, as: viewer() })
export const detailsOf = (p: Process) => backend.processDetails(as(), idOf(p))
export const logOf = (kind: string, name: string) => backend.processLog(as(), kind, name)

/** Why ending a process is not offered at all, or null. */
export const cannotEnd = (p: Process) =>
  p.kind === 'init' ? 'The whole system runs below this process.' : p.kind === 'kernel' ? 'This is a part of the kernel.' : p.state === 'Z' ? 'It has ended already. Its parent has not cleared it away yet.' : null

/** Asks first, then ends a process, or it and all below it. */
export function askToEnd(p: Process, withAll = false) {
  const all = withAll ? branch(get().now?.processes ?? [], p.pid) : [p]
  if (all.some(cannotEnd)) return tell({ bad: true, text: cannotEnd(p) ?? 'One of these processes is a part of the system.' })
  const link = all.some((x) => x.kind === 'link')
  const user = useApp.getState().info!.user
  const others = [...new Set(all.map((x) => x.user).filter((u) => u && u !== user))]
  const below = branch(get().now?.processes ?? [], p.pid).length - 1
  const cancel = { label: 'Cancel' }
  // What root runs is mostly the system itself, and this Mac may need it to get in.
  const go = async (force: boolean) => {
    if ((link || others.includes('root')) && !(await guard({
      title: `${force ? 'Force' : 'Ask'} ${p.name} to quit?`,
      button: force ? 'Force it to quit' : 'End it',
      points: [
        link ? 'The app reaches the device through this. You may be locked out until the device starts again.' : 'Root runs it, so it may be a part of the system. Something else may stop with it.',
        ...(force ? ['It gets no time to save its work.'] : []),
        ...(p.service ? [`It is part of ${p.service.name}. To stop it for longer, use System services in Service Manager.`] : []),
      ],
    }))) return
    await end(p, all, force)
  }
  const forceQuit = { label: 'Force quit', run: () => void go(true) }
  const quit = { label: 'Quit', run: () => void go(false) }
  ask({
    title: withAll ? `End ${p.name} and ${all.length - 1} ${all.length === 2 ? 'subprocess' : 'subprocesses'}?` : `End ${p.name}?`,
    text: [
      link && 'Careful: the app reaches the device through this. If you end it, you may be locked out until the device starts again.',
      'Quit lets the program save its work first. Force quit stops it at once.',
      others.length > 0 && `It belongs to ${others.join(' and ')}, so the app does this as root.`,
      p.service && `It is part of ${p.service.name}, so the system may start it again.`,
      !withAll && below > 0 && `It has ${below} ${below === 1 ? 'subprocess' : 'subprocesses'}, which may go on or end with it.`,
    ].filter(Boolean).join(' '),
    // The last answer is the one the Return key takes.
    answers: link ? [quit, forceQuit, cancel] : [cancel, forceQuit, quit],
  })
}

async function end(p: Process, all: Process[], force: boolean) {
  const user = useApp.getState().info!.user
  const by = all.every((x) => x.user === user) || user === 'root' ? null : 'root'
  const ids = all.map(idOf)
  set((s) => ({ ending: new Set([...s.ending, ...ids]) }))
  try {
    const { left } = await onDevice(by, (on) => backend.endProcesses(on, all.map(idOf), force))
    const still = all.filter((x) => left.includes(x.pid))
    if (!still.length) return
    if (force) return tell({ bad: true, text: `${p.name} still runs. It may wait for a disk or another device.` })
    ask({
      title: `${p.name} did not quit`,
      text: `${still.length === 1 ? 'It still runs' : `${still.length} processes still run`} after three seconds. Force quit stops ${still.length === 1 ? 'it' : 'them'} at once, and unsaved work is lost.`,
      answers: [{ label: 'Cancel' }, { label: 'Force quit', run: () => void end(p, still, true) }],
    })
  } catch (e) {
    const error = toSshError(e)
    if (error.kind !== 'stopped') tell({ bad: true, text: `${p.name}: ${error.message}` })
  } finally {
    set((s) => ({ ending: new Set([...s.ending].filter((id) => !ids.includes(id))) }))
  }
}

export const shortPath = (path: string) => fileName(path) || path
