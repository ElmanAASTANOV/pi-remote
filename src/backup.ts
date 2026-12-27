/** Backups of the open device on this computer. The device lists and sends, and all the rest happens here. */
import { create } from 'zustand'
import { addWork } from './actions'
import { backend, toSshError, type BackupItem, type BackupPlan, type Backups } from './backend'
import { refused } from './guard'
import { admin } from './manager'
import { ask, fileName, filesChanged, isActive, onDevice, tell, useApp } from './store'
import { CANT_KEEP, COMPUTER } from './system'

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
  { id: 'home', name: 'Home folders', text: 'Everything in /home and /root', icon: 'home', folders: ['/home', '/root'] },
  { id: 'system', name: 'System settings', text: 'Users, network, SSH and all of /etc', icon: 'gear', folders: ['/etc'] },
  { id: 'services', name: 'Services and their data', text: '/opt, /srv, /usr/local and Stoker', icon: 'program', folders: ['/opt', '/srv', '/usr/local', '/var/lib/stoker'] },
  { id: 'jobs', name: 'Scheduled jobs', text: 'The timetables of all users', icon: 'clock', folders: ['/var/spool/cron'] },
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
  if (!path.startsWith('/')) return 'Write the whole path, beginning with /'
  if (path === '/' || /^\/(proc|sys|dev|run|tmp)(\/|$)/.test(path)) return 'The system makes this up or can’t give it back. Choose a folder with your own files.'
  if (path.split('/').some((p) => p === '..' || p === '.')) return 'Write the path without dots'
  return taken.includes(path) ? 'This one is in the list' : null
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
    if (all.runs.length) tell({ text: 'New backups go there from now on. The old ones stay where they are.' })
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
    const run = await addWork({ kind: 'backup', title: `Backup of ${useApp.getState().info?.host ?? device.name}`, folder: plan?.to ?? `this ${COMPUTER}`, as, shown: true }, (id, progress) => onDevice(as, (on) => backend.backUp(on, id, progress)))
    if (here() === device && run.missed && as === null) tell({ text: `${run.missed.toLocaleString('en')} items are not in the backup, because your user may not read them.` })
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (here() !== device) return
    if (as !== null && (kind === 'noAdmin' || kind === 'denied')) {
      ask({ title: 'Root is not open to your user', text: 'The app can still save what your user may read. That leaves out some settings and the files of others.', answers: [{ label: 'Cancel' }, { label: 'Back up what I may read', run: () => void backUp(null) }] })
    } else if (kind !== 'stopped') tell({ bad: true, text: `There is no new backup. ${message}` })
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
    await addWork({ kind: 'backup', title: 'Daily backup', folder: all.plan.to ?? `this ${COMPUTER}`, as, shown: false }, (id, progress) => backend.backUp({ id: device.id, as }, id, progress))
    if (here() === device) set({ waits: null })
    await loadBackups()
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (here() === device && kind !== 'stopped') set({ waits: kind === 'needsPassword' ? 'It needs your password, so begin it yourself today.' : message })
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
    title: `Delete the backup of ${when}?`,
    text: 'What only this backup holds is gone for good. The other backups stay whole.',
    answers: [{ label: 'Delete', run: () => {
      const device = here()
      if (device) void backend.deleteBackup(device.id, at).catch(refused).then(() => { if (get().open?.at === at) set({ open: null }); return loadBackups() })
    } }, { label: 'Keep' }],
  })
}

export async function saveFromBackup(at: number, paths: string[]) {
  const device = here()
  try {
    const to = await backend.chooseFolder()
    if (!to || !device) return
    const title = paths.length === 1 ? fileName(paths[0]!) : `${paths.length} items`
    const { left_out } = await addWork({ kind: 'download', title, folder: to, as: null, shown: true }, () => backend.saveFromBackup(device.id, at, paths, to), (r) => r.paths)
    if (left_out.length) tell({ bad: true, text: `Saved, but without ${left_out.length === 1 ? fileName(left_out[0]!) : `${left_out.length} items`}. ${CANT_KEEP}` })
  } catch (e) {
    refused(e, 'Nothing was saved. ')
  }
}

/** Your own files go back in your name, all others with root, who alone can give them their owner back. */
export function putBack(at: number, path: string, item: BackupItem, when: string) {
  const { info } = useApp.getState()
  const as = item.owner === info?.user ? null : admin()
  const folder = path.slice(0, path.lastIndexOf('/')) || '/'
  const system = !path.startsWith('/home/') && !path.startsWith('/root/')
  ask({
    title: `Put back ${item.name}?`,
    text: `It goes to ${folder} as it was ${when}. If there is one now, it goes to the Trash.${system ? ' Programs that use it may need a restart.' : ''}`,
    answers: [{ label: 'Cancel' }, { label: 'Put back', wait: system ? 10 : undefined, run: () => void (async () => {
      try {
        const aside = await addWork({ kind: 'restore', title: item.name, folder, as, shown: true }, (id, progress) => onDevice(as, (on) => backend.putBackFromBackup(on, at, path, id, progress)))
        if (aside) tell({ text: `The Trash is on another disk, so the old one is now called “${aside}”, in the same folder.` })
      } catch (e) {
        refused(e, `${item.name} was not put back. `)
      }
      filesChanged()
    })() }],
  })
}
