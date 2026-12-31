/** Backups of the open device on this computer. The device lists and sends, and all the rest happens here. */
import { create } from 'zustand'
import { say } from './language'
import { addWork } from './actions'
import { backend, toSshError, type BackupItem, type BackupPlan, type Backups } from './backend'
import { refused } from './guard'
import { admin } from './manager'
import { ask, fileName, filesChanged, isActive, onDevice, tell, useApp } from './store'

interface State {
  all: Backups | null
  problem: string | null
  /** The backup you look into, and the folder in it. */
  open: { at: number; path: string } | null
  /** Why the daily one did not start by itself. */
  waits: string | null
}
const NOTHING: State = { all: null, problem: null, open: null, waits: null }
export const useBackups = create<State>(() => NOTHING)
const { setState: set, getState: get } = useBackups
const here = () => useApp.getState().device

useApp.subscribe((now, before) => {
  if (now.device !== before.device) set(NOTHING)
})

export const DAY = 86_400_000

/** What a backup can hold, by what it is for. */
export const PARTS = [
  { id: 'home', name: say('backup.homeFolders'), text: say('backup.everythingHomeRoot'), icon: 'home', folders: ['/home', '/root'] },
  { id: 'system', name: say('backup.systemSettings'), text: say('backup.usersNetworkSshAll'), icon: 'gear', folders: ['/etc'] },
  { id: 'services', name: say('backup.servicesTheirData'), text: say('backup.foldersAndStoker'), icon: 'program', folders: ['/opt', '/srv', '/usr/local', '/var/lib/stoker'] },
  { id: 'jobs', name: say('backup.scheduledJobs'), text: say('backup.timetablesAllUsers'), icon: 'clock', folders: ['/var/spool/cron'] },
] as const
const KNOWN: ReadonlySet<string> = new Set(PARTS.flatMap((p) => p.folders))

export const holds = (plan: BackupPlan, part: (typeof PARTS)[number]) => part.folders.every((f) => plan.folders.includes(f))
/** Folders that you added yourself. */
export const extras = (plan: BackupPlan) => plan.folders.filter((f) => !KNOWN.has(f))
export const flip = (plan: BackupPlan, part: (typeof PARTS)[number]): BackupPlan => {
  const rest = plan.folders.filter((f) => !(part.folders as readonly string[]).includes(f))
  return { ...plan, folders: holds(plan, part) ? rest : [...rest, ...part.folders] }
}

/** Why this can't be a folder for the list. Null if it can. */
export function folderProblem(path: string, taken: string[]): string | null {
  if (!path.startsWith('/')) return say('backup.writeWholePathBeginning')
  if (path === '/' || /^\/(proc|sys|dev|run|tmp)(\/|$)/.test(path)) return say('backup.systemMakesUpOr')
  if (path.split('/').some((p) => p === '..' || p === '.')) return say('backup.writePathWithoutDots')
  return taken.includes(path) ? say('backup.oneList') : null
}
export const cleanPath = (path: string) => path.trim().replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1')

export async function loadBackups() {
  const device = here()
  if (!device) return
  try {
    const all = await backend.backups(device.id)
    if (here() === device) set({ all, problem: null })
  } catch (e) {
    if (here() === device) set({ problem: toSshError(e).message })
  }
}

/** Shows at once. If it can't be saved, the old one comes back. */
export async function setPlan(plan: BackupPlan) {
  const [device, before] = [here(), get().all]
  if (!device || !before) return
  set({ all: { ...before, plan } })
  try {
    await backend.setBackupPlan(device.id, plan)
    if (plan.to !== before.plan.to) await loadBackups()
  } catch (e) {
    if (here() === device) set({ all: before })
    refused(e)
  }
}

export async function choosePlace() {
  const { all } = get()
  try {
    const to = await backend.chooseFolder()
    if (!to || !all || to === all.plan.to) return
    await setPlan({ ...all.plan, to })
    if (all.runs.length) tell({ text: say('backup.newBackupsGoThere') })
  } catch (e) {
    refused(e)
  }
}

export const running = () => useApp.getState().uploads.find((u) => u.kind === 'backup' && isActive(u))

export async function backUp(as: string | null = admin()) {
  if (running()) return
  const [device, plan] = [here(), get().all?.plan]
  if (!device) return
  set({ waits: null })
  try {
    const run = await addWork({ kind: 'backup', title: say('backup.backupOf', { host: useApp.getState().info?.host ?? device.name }), folder: plan?.to ?? say('backup.thisComputer'), as, shown: true }, (id, progress) => onDevice(as, (on) => backend.backUp(on, id, progress)))
    if (here() === device && run.missed && as === null) tell({ text: say('backup.itemsAreNotBackup', { n: run.missed }) })
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (here() !== device) return
    if (as !== null && (kind === 'noAdmin' || kind === 'denied')) {
      ask({ title: say('backup.rootNotOpenUser'), text: say('backup.appCanStillSave'), answers: [{ label: say('backup.cancel') }, { label: say('backup.backUpWhatI'), run: () => void backUp(null) }] })
    } else if (kind !== 'stopped') tell({ bad: true, text: say('backup.thereNoNewBackup', { message }) })
  }
  if (here() === device) await loadBackups()
}

/** True if a day has passed since the last one. It never makes the first one by itself: that is yours to begin. */
export const isDue = ({ plan, runs }: Pick<Backups, 'plan' | 'runs'>, now: number) => plan.daily && runs.length > 0 && now - runs[0]!.at >= DAY

/** The daily one. It stays quiet, and it never asks for a password: without one it waits for you. */
async function daily() {
  const { device, live, away } = useApp.getState()
  if (!device || !live || away || running()) return
  try {
    const all = await backend.backups(device.id)
    if (here() !== device) return
    set({ all, problem: null })
    if (all.gone || !isDue(all, Date.now())) return
    const as = all.runs[0]!.whole ? admin() : null
    await addWork({ kind: 'backup', title: say('backup.dailyBackup'), folder: all.plan.to ?? say('backup.thisComputer'), as, shown: false }, (id, progress) => backend.backUp({ id: device.id, as }, id, progress))
    if (here() === device) set({ waits: null })
    await loadBackups()
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (here() === device && kind !== 'stopped') set({ waits: kind === 'needsPassword' ? say('backup.needsPasswordSoBegin') : message })
  }
}

export function watchBackups() {
  let first = 0
  useApp.subscribe((now, before) => {
    if (now.live === before.live && now.device === before.device) return
    clearTimeout(first)
    // Let the desktop come up before.
    if (now.live) first = window.setTimeout(() => void daily(), 60_000)
  })
  setInterval(() => void daily(), 30 * 60_000)
}

export function askToDelete(at: number, when: string) {
  ask({
    title: say('backup.deleteBackup', { when }),
    text: say('backup.whatOnlyBackupHolds'),
    answers: [{ label: say('backup.delete'), is: 'harm', run: () => {
      const device = here()
      if (device) void backend.deleteBackup(device.id, at).catch(refused).then(() => { if (get().open?.at === at) set({ open: null }); return loadBackups() })
    } }, { label: say('backup.keep') }],
  })
}

export async function saveFromBackup(at: number, paths: string[]) {
  const device = here()
  try {
    const to = await backend.chooseFolder()
    if (!to || !device) return
    const title = paths.length === 1 ? fileName(paths[0]!) : say('backup.items', { n: paths.length })
    const { left_out } = await addWork({ kind: 'download', title, folder: to, as: null, shown: true }, () => backend.saveFromBackup(device.id, at, paths, to), (r) => r.paths)
    if (left_out.length) tell({ bad: true, text: say('actions.savedButWithout', { n: left_out.length, name: fileName(left_out[0]!), why: say('word.cantKeep') }) })
  } catch (e) {
    refused(e, say('backup.nothingWasSaved'))
  }
}

/** Your own files go back in your name, all others with root, who alone can give them their owner back. */
export function putBack(at: number, path: string, item: BackupItem, when: string) {
  const { info } = useApp.getState()
  const as = item.owner === info?.user ? null : admin()
  const folder = path.slice(0, path.lastIndexOf('/')) || '/'
  const system = !path.startsWith('/home/') && !path.startsWith('/root/')
  ask({
    title: say('backup.putBack', { name: item.name }),
    text: say(system ? 'backup.goesToSystem' : 'backup.goesTo', { folder, when }),
    answers: [{ label: say('backup.cancel') }, { label: say('backup.putBack2'), wait: system ? 10 : undefined, run: () => void (async () => {
      try {
        const aside = await addWork({ kind: 'restore', title: item.name, folder, as, shown: true }, (id, progress) => onDevice(as, (on) => backend.putBackFromBackup(on, at, path, id, progress)))
        if (aside) tell({ text: say('backup.trashAnotherDiskSo', { aside }) })
      } catch (e) {
        refused(e, say('backup.wasNotPutBack', { name: item.name }))
      }
      filesChanged()
    })() }],
  })
}
