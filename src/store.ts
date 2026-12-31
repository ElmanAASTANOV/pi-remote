import { keepLanguage, LANGUAGE, type LanguageChoice, languageFor, say } from './language'
import { pinsRenamed } from './pins'
import type { IconName } from './ui/icons'
import { create } from 'zustand'
import { backend, toSshError, type Device, type HostKey, type Snapshot, type SshError, type Target } from './backend'
import { joinPath, TRASH } from './files'
import { forgetFolders, keepEmpty, listingsAreOld, readFolder, readTrash } from './folders'
import { readDevice, type DeviceInfo } from './probe/read'
import { appFilesRenamed } from './appFiles'
import { isBuiltIn, sizeOfApp, titleOfApp, type AppName } from './apps'
import { menuBar, useTextSize } from './textSize'
import { forgetAnswers } from './waiting'

export type { AppName } from './apps'
export type SettingsPage = 'about' | 'network' | 'bluetooth' | 'vpn' | 'firewall' | 'ssh' | 'hardware' | 'storage' | 'backup' | 'users' | 'time' | 'look' | 'updates'

export interface Win {
  id: number
  app: AppName
  /** The file an editor shows, or the folder a Files window shows. */
  path: string | null
  /** The user this window acts as on the device. Null for the one who signed in. */
  as: string | null
  /** True while the window holds text that is not saved. */
  unsaved: boolean
  x: number
  y: number
  width: number
  height: number
  minimized: boolean
  zoomed: boolean
  /** Fills this half of the screen. Its own place and size stay for later. */
  half: Side | null
}
export type Side = 'left' | 'right'

export interface Upload {
  id: number
  /** A copy or a move goes from one place on the device to another, a download to the Mac. */
  kind: 'upload' | 'download' | 'copy' | 'move' | 'backup' | 'restore'
  title: string
  folder: string
  as: string | null
  sent: number
  total: number
  state: 'waiting' | 'running' | 'done' | 'failed'
  /** False for a copy that may well be over in a moment, and for what another window shows. */
  shown: boolean
  message: string | null
  /** Set once it failed. */
  retry: (() => void) | null
  /** Once a download is here: its files on this Mac. */
  paths?: string[]
}

export interface Question {
  title: string
  text: string
  /** The last one is the suggested answer. */
  answers: Answer[]
}
export interface Answer {
  label: string
  run?: () => void
  /** Seconds before it can be clicked, for what is hard to undo. */
  wait?: number | undefined
  /** What it does, since the label is in the language of the user. `safe` changes nothing, although it runs something. */
  is?: 'safe' | 'harm' | 'quit' | 'forget' | 'stay'
}
export const isHarmless = (a: Answer) => !a.run || a.is === 'safe'

export interface Notice {
  text: string
  bad?: boolean
  action?: { label: string; run: () => void }
}

/** One line of a right-click menu, or a gap between groups. */
export type MenuItem = {
  label: string
  run: () => void
  disabled?: boolean
  /** The keys that do the same, such as ⌘C. */
  keys?: string
  /** For a choice: a tick if it is on. */
  on?: boolean
  icon?: IconName
} | { head: string } | null

interface State {
  devices: Device[] | null
  listError: string | null
  /** The device being opened or already open. */
  device: Device | null
  info: DeviceInfo | null
  takenAt: number
  /** True once the values on screen came from the device itself, not from the saved copy. */
  live: boolean
  reading: boolean
  error: SshError | null
  hostKey: HostKey | null
  /** Set while the device wants a password to sign in. `refused` once it did not take one. */
  login: { user: string | null; refused: boolean } | null
  /** Back to front. The last one is in front. */
  windows: Win[]
  /** Closed windows of apps from the Store that still save something. Nobody sees them. */
  leaving: Win[]
  /** The user the desktop belongs to right now. Null for the one who signed in. */
  as: string | null
  /** Who we are switching to, while the device has not answered. */
  switching: string | null
  /** This user's home folder on the device, once we know it. */
  home: string | null
  uploads: Upload[]
  settingsPage: SettingsPage
  /** Goes up when files may have changed, so open file lists read again. */
  filesVersion: number
  question: Question | null
  notice: Notice | null
  menu: { x: number; y: number; items: MenuItem[] } | null
  /** Set while the device restarts. `gone` once it stopped answering. */
  away: { since: number; gone: boolean; /** It starts with a new speed, just this once. */ trial?: boolean } | null
  /** Set while the device waits for the user's password. */
  password: { as: string; answer: (given: boolean) => void } | null
}

const closed = {
  device: null, info: null, takenAt: 0, live: false, reading: false, error: null, hostKey: null, login: null,
  windows: [], leaving: [], as: null, switching: null, home: null, uploads: [], notice: null, menu: null, password: null, away: null,
}
export const useApp = create<State>(() => ({ devices: null, listError: null, filesVersion: 0, question: null, settingsPage: 'about', ...closed }))
const { getState: get, setState: set } = useApp

/** Goes up whenever a device is opened or left, so late answers for another device are dropped. */
let visit = 0

export async function loadDevices() {
  try {
    set({ devices: await backend.listDevices(), listError: null })
  } catch (e) {
    set({ devices: [], listError: toSshError(e).message })
  }
}

export async function openDevice(device: Device, windows: Win[] = []) {
  const mine = ++visit
  const before = get().device
  if (before && before.id !== device.id) void backend.disconnect(before.id).catch(() => {}) // forgets its password too
  const clicked = performance.now()
  const painted = (what: string) =>
    requestAnimationFrame(() => setTimeout(() => backend.report(`${what} on screen after ${Math.round(performance.now() - clicked)} ms`)))
  nextWindow = Math.max(nextWindow, ...windows.map((w) => w.id + 1))
  forgetFolders()
  forgetAnswers()
  set({ ...closed, device, windows })
  const fresh = read(mine).then(() => get().live && painted('live values'))
  const saved = await backend.savedSnapshot(device.id).catch(() => null)
  if (saved && mine === visit && !get().live) {
    show(saved, false)
    painted('saved copy')
  }
  await fresh
}

function show(snapshot: Snapshot, live: boolean) {
  let info: DeviceInfo
  try {
    info = readDevice(snapshot.text)
  } catch (e) {
    if (live) set({ error: toSshError(e) }) // a saved copy we can't read is simply not used
    return
  }
  set((s) => ({ info, takenAt: snapshot.takenAt, live, home: s.home ?? (s.as === null ? info.home : null) }))
}

async function read(mine: number) {
  const device = get().device
  if (!device || get().reading) return
  set({ reading: true, error: null })
  try {
    const snapshot = await backend.readDevice(device.id)
    if (mine !== visit) return
    show(snapshot, true)
    if (snapshot.trouble) tell({ bad: true, text: snapshot.trouble })
    void loadDesktop()
    loadTrash()
  } catch (e) {
    if (mine !== visit) return
    const error = toSshError(e)
    set({ error })
    if (error.kind === 'hostKeyUnknown') await askForTrust(mine, device)
    if (error.kind === 'needsLogin' || error.kind === 'wrongPassword') {
      // ssh names the user it tried, also when that one comes from the SSH config or the Mac.
      const user = /^(\S+)@\S+: Permission denied/m.exec(error.message)?.[1] ?? device.user
      set({ login: { user, refused: error.kind === 'wrongPassword' } })
    }
  } finally {
    if (mine === visit) set({ reading: false })
  }
}

/** For a key that went missing while the device was open. */
export const trustAgain = () => {
  const { device, hostKey } = get()
  if (device && !hostKey) void askForTrust(visit, device)
}

async function askForTrust(mine: number, device: Device) {
  try {
    const hostKey = await backend.scanHostKey(device.id)
    if (mine === visit) set({ hostKey })
  } catch (e) {
    if (mine === visit) set({ error: toSshError(e) })
  }
}

export async function trustDevice() {
  const { device } = get()
  if (!device) return
  const mine = visit
  set({ hostKey: null })
  try {
    await backend.trustHostKey(device.id)
  } catch (e) {
    if (mine === visit) set({ error: toSshError(e) })
    return
  }
  if (mine === visit) await read(mine)
}

export async function signIn(password: string, remember: boolean) {
  const { device } = get()
  if (!device) return
  const mine = visit
  set({ login: null, error: null })
  try {
    await backend.signInWith(device.id, password, remember)
  } catch (e) {
    if (mine === visit) set({ error: toSshError(e) })
    return
  }
  if (mine === visit) await read(mine)
}

export function refresh() {
  if (get().away) return Promise.resolve() // it can't answer now
  filesChanged()
  return read(visit)
}

/** After this long the whole device is worth reading again. */
const OLD = 10 * 60_000
let cameBack = 0

/**
 * Somebody looks at the app again. Files may have changed, and a list costs little. The full reading, with the VPNs after
 * it, keeps the only core of a Zero busy for seconds, so it waits until the last one is old.
 */
export function comeBack(now = Date.now()) {
  const { live, takenAt, away } = get()
  if (!live || away) return
  if (now - takenAt > OLD) return void refresh()
  if (now - Math.max(takenAt, cameBack) <= 30_000) return
  cameBack = now
  filesChanged()
}

/** Always asks, because every window closes. */
export function leaveDevice() {
  const { info, device, windows } = get()
  if (isBusy(get())) return whenSafe('disconnect', leaveNow)
  const inTerminal = windows.some((w) => w.app === 'terminal')
  ask({
    title: say('store.disconnectFrom', { host: info?.host ?? device?.name }),
    text: inTerminal ? say('store.allWindowsClosePrograms') : windows.length ? say('store.allWindowsClose') : say('store.canConnectAgainFrom'),
    answers: [{ label: say('store.cancel') }, { label: say('store.disconnect'), run: leaveNow }],
  })
}

export function leaveNow() {
  const { device, uploads, password } = get()
  visit++
  password?.answer(false)
  uploads.filter(isActive).forEach((u) => backend.stopUpload(u.id))
  set(closed)
  if (device) void backend.disconnect(device.id).catch(() => {})
  void loadDevices()
}

export const quit = () => whenSafe('quit', () => backend.quit())
export const restartApp = () => whenSafe('restart', () => void backend.restartApp().catch((e) => tell({ bad: true, text: toSshError(e).message })))

// ---- the desktop folder ----

export const desktopFolder = () => {
  const { home } = get()
  return home && joinPath(home, say('store.desktop'))
}

export async function loadDesktop() {
  const { device, home, as } = get()
  if (!device) return
  const mine = visit
  const current = () => mine === visit && get().as === as
  try {
    if (!home) {
      const found = await readFolder(as, '')
      if (current()) set({ home: found.path })
    }
    if (current()) await readFolder(as, desktopFolder()!)
  } catch (e) {
    // Most systems without a screen have no Desktop folder. We make it when something is put there.
    if (current() && desktopFolder() && toSshError(e).kind === 'missing') keepEmpty(as, desktopFolder()!)
  }
}

/** So the Dock can show if the Trash holds anything. */
const loadTrash = () => void (get().device && readTrash(get().as).catch(() => {}))

// ---- acting as another user on the device ----

let asking: Promise<boolean> | null = null

/** Asks for the password even if the device has it already, before something that needs a second thought. */
export const askForAdmin = () => (get().info?.user === 'root' ? Promise.resolve(true) : askPassword('root'))

/** Shows the password sheet. Windows that need it at the same time share one. */
function askPassword(as: string): Promise<boolean> {
  asking ??= new Promise<boolean>((done) => set({ password: { as, answer: done } })).finally(() => {
    asking = null
    set({ password: null })
  })
  return asking
}

/** Runs a file action as `as`. If the device wants the user's password for that, asks for it and tries again. */
export async function onDevice<T>(as: string | null, run: (on: Target) => Promise<T>): Promise<T> {
  const on = { id: get().device!.id, as }
  const mine = visit
  try {
    return await run(on)
  } catch (e) {
    const { kind } = toSshError(e)
    if (as === null || mine !== visit || (kind !== 'needsPassword' && kind !== 'wrongPassword')) throw e
    if (!(await askPassword(as))) throw { kind: 'stopped', message: say('store.didNotGivePassword') } satisfies SshError
    return run(on)
  }
}

/** Turns the whole desktop over to another user: its Desktop folder, Trash, and all windows opened from now on. */
export async function switchUser(name: string | null) {
  const { info, as: before, switching } = get()
  const as = name === info?.user ? null : name
  if (!info || as === before || switching) return
  const mine = visit
  set({ switching: as ?? info.user })
  try {
    // This also asks for the password, if the device wants one.
    const home = as === null ? (info.home ?? (await readFolder(null, '')).path) : (await readFolder(as, '')).path
    if (mine !== visit) return
    set({ as, home, menu: null })
    void loadDesktop()
    loadTrash()
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (mine === visit && kind !== 'stopped') tell({ bad: true, text: say('store.still', { before: before ?? info.user, message }) })
  } finally {
    if (mine === visit) set({ switching: null })
  }
}

export const showMenu = (e: { clientX: number; clientY: number; preventDefault(): void; stopPropagation(): void }, items: MenuItem[]) => {
  e.preventDefault()
  e.stopPropagation()
  set({ menu: { x: e.clientX, y: e.clientY, items } })
}

// ---- questions, notices and work that is not finished ----

export const ask = (question: Question) => set({ question })

/** Long enough to read, in ms. */
export const BAD_NEWS_STAYS = 20_000

let noticeTimer: ReturnType<typeof setTimeout> | undefined

export function tell(notice: Notice | null) {
  clearTimeout(noticeTimer)
  set({ notice })
  if (notice) noticeTimer = setTimeout(() => set({ notice: null }), notice.bad ? BAD_NEWS_STAYS : 8000)
}

export function filesChanged() {
  listingsAreOld()
  set((s) => ({ filesVersion: s.filesVersion + 1 }))
  if (!get().live) return
  void loadDesktop()
  loadTrash()
}

export const isActive = (u: Upload) => u.state === 'waiting' || u.state === 'running'
const unsavedNames = (s: State) => [...new Set([...s.windows, ...s.leaving].filter((w) => w.unsaved).map((w) => (w.path ? fileName(w.path) : titleOfApp(w.app))))]
const isBusy = (s: State) => [...s.windows, ...s.leaving].some((w) => w.unsaved) || s.uploads.some(isActive)

/** What is gone for good if the user leaves the device now. */
export const losses = (s: State): { files: string; copies: boolean } => ({ files: unsavedNames(s).join(', '), copies: s.uploads.some(isActive) })

/** What an answer does, with the words for each case. */
const LEAVES = {
  disconnect: { files: 'store.disconnectFiles', copies: 'store.disconnectCopies', both: 'store.disconnectBoth', discard: 'store.discardDisconnect', stop: 'store.stopDisconnect' },
  quit: { files: 'store.quitFiles', copies: 'store.quitCopies', both: 'store.quitBoth', discard: 'store.discardQuit', stop: 'store.stopQuit' },
  restart: { files: 'store.restartFiles', copies: 'store.restartCopies', both: 'store.restartBoth', discard: 'store.discardRestart', stop: 'store.stopRestart' },
  update: { files: 'store.updateFiles', copies: 'store.updateCopies', both: 'store.updateBoth', discard: 'store.discardUpdate', stop: 'store.stopUpdate' },
  language: { files: 'store.languageFiles', copies: 'store.languageCopies', both: 'store.languageBoth', discard: 'store.discardLanguage', stop: 'store.stopLanguage' },
} as const

/** Runs `go` at once, or asks first if that would lose text or stop an upload. */
export function whenSafe(what: keyof typeof LEAVES, go: () => void) {
  if (!isBusy(get())) return go()
  const names = unsavedNames(get())
  const { files, copies } = losses(get())
  const words = LEAVES[what]
  ask({
    title: files ? say('store.notSaved', { n: names.length, name: names[0] }) : say('store.uploadStillRunning'),
    text: files ? say(copies ? words.both : words.files, { files }) : say(words.copies),
    answers: [{ label: say(files ? words.discard : words.stop), is: 'harm', run: go }, { label: say('store.goBack') }],
  })
}

/** Shows the app in this language. For that the page loads again, and the open windows come back. */
export function chooseLanguage(to: LanguageChoice, changed: () => void, inTerminal = get().windows.some((w) => w.app === 'terminal')) {
  const go = () => {
    if (keepLanguage(to)) location.reload()
    changed()
  }
  if (languageFor(to) === LANGUAGE) return go()
  if (isBusy(get()) || !inTerminal) return whenSafe('language', go)
  ask({ title: say('store.changeLanguage'), text: say('store.languageTerminal'), answers: [{ label: say('store.cancel') }, { label: say('store.change'), run: go }] })
}

export const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

// ---- coming back after a reload ----

const SESSION = 'open-device'

/** The device and windows that were open before the page was loaded again. Gone once the app quits. */
export function lastSession(): { device: string; windows: Win[]; as: string | null; settingsPage: SettingsPage } | null {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION) ?? 'null')
  } catch {
    return null
  }
}

useApp.subscribe((now, before) => {
  if (isBusy(now) !== isBusy(before)) backend.setUnsaved(isBusy(now))
  if (now.device === before.device && now.windows === before.windows && now.as === before.as && now.settingsPage === before.settingsPage) return
  if (now.device) sessionStorage.setItem(SESSION, JSON.stringify({ device: now.device.id, as: now.as, settingsPage: now.settingsPage, windows: now.windows.map((w) => ({ ...w, unsaved: false })) }))
  else if (before.device) sessionStorage.removeItem(SESSION)
})

// ---- windows ----

let nextWindow = 1

// A higher menu bar must not cover the top of a window, the only part to drag it by.
useTextSize.subscribe(() => set(({ windows }) => ({ windows: windows.map((w) => (w.y < menuBar() ? { ...w, y: menuBar() } : w)) })))

/** The windows that belong to an app's sign in the Dock. The Trash has its own sign. */
export const ownWindows = (windows: Win[], app: AppName) => windows.filter((w) => w.app === app && w.path !== TRASH)

/** What a click in the dock does: open the app, bring it to the front, or step through its windows. */
export function openFromDock(app: AppName) {
  const { windows, as } = get()
  const own = ownWindows(windows, app).filter((w) => isBuiltIn(app) || w.as === as)
  if (own.length === 0) return openApp(app, true)
  const inFront = own.includes(frontWindow(windows)!)
  focusWindow((inFront ? (own.find((w) => w.minimized) ?? own[0]!) : own.at(-1)!).id)
}

/** A new window belongs to the user the desktop belongs to, unless told otherwise. */
export function openApp(app: AppName, another = false, path: string | null = null, as: string | null = get().as) {
  const { windows } = get()
  const open = windows.findLast((w) => w.app === app && ((w.path === path && w.as === as) || (path === null && isBuiltIn(app))))
  if (open && !another) return focusWindow(open.id)
  const larger = Math.max(1, useTextSize.getState().scale)
  const [w, h] = sizeOfApp(app).map((side) => Math.round(side * larger)) as [number, number]
  const width = Math.min(w, innerWidth - 40)
  const height = Math.min(h, innerHeight - menuBar() - 118)
  const step = (windows.length % 6) * 28
  const x = Math.max(20, Math.min((innerWidth - width) / 2 - 60 + step, innerWidth - width - 20))
  const y = menuBar() + 26 + step
  set({ windows: [...windows, { id: nextWindow++, app, path, as, unsaved: false, x, y, width, height, minimized: false, zoomed: false, half: null }] })
}

export function openSettings(settingsPage: SettingsPage) {
  set({ settingsPage })
  openApp('settings')
}

export function focusWindow(id: number) {
  const { windows } = get()
  const win = windows.find((w) => w.id === id)
  if (!win || (windows.at(-1) === win && !win.minimized)) return
  set({ windows: [...windows.filter((w) => w !== win), { ...win, minimized: false }] })
}

export const changeWindow = (id: number, change: Partial<Win>) => {
  const all = (some: Win[]) => (some.some((w) => w.id === id) ? some.map((w) => (w.id === id ? { ...w, ...change } : w)) : some)
  set((s) => ({ windows: all(s.windows), leaving: all(s.leaving) }))
}
export const closeWindow = (id: number) => set((s) => ({ windows: s.windows.filter((w) => w.id !== id), leaving: s.leaving.filter((w) => w.id !== id) }))

/** Editors with a way to save, so a question can offer it. */
export const savers = new Map<number, () => Promise<boolean>>()

/** Closes a window, but asks first if it holds unsaved text. */
export function requestClose(id: number) {
  const win = get().windows.find((w) => w.id === id)
  if (!win?.unsaved) return closeWindow(id)
  // An app from the Store saves by itself. Its window goes, and what is inside stays until that is done. See box.ts.
  if (!isBuiltIn(win.app)) return set((s) => ({ windows: s.windows.filter((w) => w !== win), leaving: [...s.leaving, win] }))
  focusWindow(id)
  ask({
    title: say('store.saveChanges', { path: fileName(win.path!) }),
    text: say('store.ifCloseWithoutSaving'),
    answers: [
      { label: say('store.dontSave'), is: 'harm', run: () => closeWindow(id) },
      { label: say('store.cancel') },
      { label: say('store.save'), run: () => void savers.get(id)?.().then((saved) => saved && closeWindow(id)) },
    ],
  })
}

/** Keeps open editors on their file after it, or a folder above it, gets a new name. */
export function pathRenamed(from: string, to: string) {
  const { device, as, home } = get()
  if (device) {
    pinsRenamed(device.id, from, to)
    appFilesRenamed(device.id, as, home, from, to)
  }
  set({
    windows: get().windows.map((w) =>
      w.path === from || w.path?.startsWith(`${from}/`) ? { ...w, path: to + w.path.slice(from.length) } : w,
    ),
  })
}

export const frontWindow = (windows: Win[]) => windows.findLast((w) => !w.minimized)
