/** The Store: which apps there are, which of them the device has, and getting, updating and deleting them. */
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { create } from 'zustand'
import { LANGUAGE, list, say } from './language'
import { newUpload } from './actions'
import { forgetFiles } from './appFiles'
import { appOf, hasProgram, hasWindow, isNewer, isThere, NOTHING_THERE, titleOfApp, useThere, type Coming, type StoreApp, type There } from './apps'
import { backend, toSshError, type StoreRequest } from './backend'
import { forgetKept } from './box'
import { bytes, whole } from './format'
import { addFlue, askToRemoveFlue, forgetApp, loadFlue, updateFlue, useFlue } from './flue'
import { askToRemoveApp, refused } from './guard'
import { goToPage } from './manager'
import { readThere } from './probe/there'
import { askToRemoveStoker, callStoker, installStoker, useServices } from './services'
import { copyPorts, type ServiceList } from './probe/services'
import { ask, closeWindow, onDevice, openApp, openFromDock, tell, useApp } from './store'

interface State {
  /** Null until GitHub answered once. */
  list: StoreApp[] | null
  looking: boolean
  /** Why the list is an old one, or why there is none. */
  problem: string | null
  lookedAt: number
  /** The version of Pi Remote. */
  version: string
  /** The app whose page the Store shows. A phone has pages of its own for that. */
  page: string | null
}
export const useShop = create<State>(() => ({ list: null, looking: false, problem: null, lookedAt: 0, version: '', page: null }))
const { getState: get, setState: set } = useShop
const here = () => useApp.getState().device
const admin = () => (useApp.getState().info?.user === 'root' ? null : 'root')

/** The list is one small file, and only this computer reads it, not the device. So once in half a day is enough. */
const AGAIN = 12 * 60 * 60_000
/** Whoever has the Store open wants to see what is new, so there it is old after a minute. */
const AGAIN_OPEN = 60_000

/** Whoever asks while it looks waits for the same answer. */
let looks: Promise<void> | null = null
export function lookAtStore(byHand = false, again = AGAIN): Promise<void> {
  if (!looks && !byHand && Date.now() - get().lookedAt < again) return Promise.resolve()
  return (looks ??= look(byHand).finally(() => { looks = null }))
}
/** For the button. It also says so if there is nothing new. */
export async function checkForUpdates() {
  await lookAtStore(true)
  if (get().list && !get().problem && !updatesOf(useThere.getState()).length) tell({ text: say('store.allUpToDate') })
}
/** Waits only if this app is not on the list yet. */
export const knowApp = async (id: string) => { if (!entryOf(id)) await lookAtStore() }
/** An app in the language of the user, or in English if it has no texts in that one. */
export const inWordsOf = (app: StoreApp, language: string): StoreApp => ({ ...app, ...app.texts?.[language] })
async function look(byHand: boolean) {
  set({ looking: true, problem: null })
  try {
    const version = get().version || (await backend.appVersion())
    const read = async (fresh: boolean) => { const all = await backend.storeList(fresh); return { ...all, apps: all.apps.map((a) => inWordsOf(a, LANGUAGE)) } }
    let now = await read(byHand)
    // The one from the last time shows until a newer one is here.
    if (!byHand && !now.newest) {
      set({ list: now.apps, version })
      now = await read(true)
    }
    set({ list: now.apps, problem: now.problem, version, lookedAt: now.newest ? Date.now() : 0 })
  } catch (e) {
    set({ problem: toSshError(e).message })
  } finally {
    set({ looking: false })
  }
}

// ---- what the device has

// It comes with the reading of the device, so it takes no request of its own.
useApp.subscribe((now, before) => {
  if (now.device !== before.device) {
    stops.clear()
    useThere.setState({ ...NOTHING_THERE, known: false, coming: {} })
  }
  if (now.info !== before.info && now.info?.there) learn(now.info.there, now.live)
  if (now.live && !before.live) {
    void lookAtStore()
    void tasksFromNowOn()
  }
})
function learn({ programs, ...there }: There, known: boolean) {
  // What is left of Flue without Stoker does nothing.
  const { flue, ...others } = programs
  useThere.setState({ ...there, programs: flue && programs.stoker ? programs : others, known })
}
async function lookAgain(device: string) {
  const there = readThere(await backend.storeThere(device))
  if (here()?.id === device) learn(there, true)
}

export const entryOf = (id: string) => get().list?.find((a) => a.id === id)
export const versionThere = (id: string, there: There = useThere.getState()) => there.apps.find((a) => a.id === id)?.version ?? there.programs[id] ?? null

/** What an app needs and the device does not have, and all apps that need this one. */
export const missingFor = (app: StoreApp, there: There = useThere.getState()) => app.needs.filter((n) => !versionThere(n, there))
export const neededBy = (id: string) => get().list?.filter((a) => a.needs.includes(id)) ?? []
/** What an update means for the user, if there is one. */
export const heedOf = (app: StoreApp, there: There) => (!updateOf(app.id, there) ? null : app.id === 'stoker' ? say('shop.servicesStartAgainOne') : app.id === 'flue' ? say('shop.addressesKeepWorkingSettings') : app.type === 'service' ? say('shop.ifRunsNowStarts') : say('shop.whatMadeWithStays'))
/** What the page of an app says about those it needs and those that need it. */
export function tiesOf(app: StoreApp, list: StoreApp[], there: There) {
  const has = (a: StoreApp) => versionThere(a.id, there) !== null
  return [
    ...list.filter((a) => app.needs.includes(a.id)).map((a) => ({ a, title: say('shop.needs', { name: a.name }), says: has(a) ? say('shop.deviceAlready') : say('shop.notDeviceComesAlong', { name: app.name }) })),
    ...neededBy(app.id).map((a) => ({ a, title: say('shop.needsIt', { name: a.name }), says: !has(a) ? say('shop.notDevice', { name: a.name }) : app.id === 'stoker' && a.id === 'flue' ? say('shop.ifRemoveGoesToo', { name: app.name, name2: a.name }) : say('shop.ifRemoveStopsWorking', { name: app.name, name2: a.name }) })),
  ]
}
const nameOf = (id: string) => entryOf(id)?.name ?? titleOfApp(id)

const chip = (machine: string) => (machine === 'aarch64' ? 'arm64' : /^armv[678]l$/.test(machine) ? 'arm' : machine === 'x86_64' ? 'amd64' : null)
/** Why an app can't run here, or null. */
export function whyNot(app: StoreApp, machine = useThere.getState().machine, version = get().version): string | null {
  if (version && isNewer(app['pi-remote'], version)) return say('shop.needsPiRemote', { app: app['pi-remote'] })
  if (!hasWindow(app) && app.type !== 'system') return say('shop.needsNewerPiRemote')
  if (machine && !app.files?.all && !app.files?.[chip(machine) ?? '']) return say('shop.doesNotRunDevice')
  return null
}
/** The newer version of an app that the device has, if there is one that runs. */
export function updateOf(id: string, there: There = useThere.getState()): StoreApp | null {
  const [has, app] = [versionThere(id, there), entryOf(id)]
  return has && app && isNewer(app.version, has) && !whyNot(app, there.machine) ? app : null
}
/** All that have a newer version, by their ids. */
const updatesOf = (there: There) => [...there.apps.map((a) => a.id), ...Object.keys(there.programs)].filter((id) => updateOf(id, there))
export function useUpdates(): string[] {
  const there = useThere()
  useShop((s) => s.list)
  return updatesOf(there)
}
/** The same for one of them. */
export function useUpdateOf(id: string): StoreApp | null {
  const there = useThere()
  useShop((s) => s.list)
  return updateOf(id, there)
}
/** Stoker and Flue leave in their own ways. */
export const programGone = (...ids: string[]) => useThere.setState((s) => ({ programs: Object.fromEntries(Object.entries(s.programs).filter(([id]) => !ids.includes(id))) }))
/** Reads the list while the Store shows. */
export const useStoreList = () => useEffect(() => {
  // Also once the internet is back, and when somebody comes back to a Store that was open all along.
  const look = () => void lookAtStore(false, AGAIN_OPEN)
  look()
  for (const when of ['online', 'focus']) addEventListener(when, look)
  return () => { for (const when of ['online', 'focus']) removeEventListener(when, look) }
}, [])

// ---- what they are for

/** An app says in its app.toml to which of these it belongs. */
const CATEGORIES = [{ value: 'services', name: say('store.services') }, { value: 'productivity', name: say('store.productivity') }, { value: 'developer', name: say('store.developerTools') }, { value: 'games', name: say('store.games') }]
/** Null for an app that has none, or one that only a newer Pi Remote knows. */
export const categoryOf = (app: Pick<StoreApp, 'category'>) => CATEGORIES.find((c) => c.value === app.category) ?? null
/** What the Store offers to choose from, and the apps to show. There is no choice if all apps are of one kind. */
export function choiceOf(list: StoreApp[], chosen: string) {
  const some = CATEGORIES.filter((c) => list.some((a) => a.category === c.value))
  const choices = some.length > 1 ? [{ value: '', name: say('store.allApps') }, ...some] : []
  const value = choices.some((c) => c.value === chosen) ? chosen : ''
  return { choices, value, apps: value ? list.filter((a) => a.category === value) : list }
}

// ---- how they look

/** Where the pages of this app take its colour from. */
export const colorOf = (app: StoreApp) => ({ '--c': /^#[0-9a-f]{6}$/.test(app.color ?? '') ? app.color : '#3f6f7c' }) as CSSProperties
export const sizeOf = (app: StoreApp) => (app.files?.all ?? app.files?.[chip(useThere.getState().machine) ?? ''] ?? Object.values(app.files ?? {})[0])?.size

const seen = new Map<string, Promise<string | null>>()
/** What an app looks like. It is asked for only where it shows, and the device has no part in it. */
export function usePicture(app: StoreApp | undefined, dark: boolean): string | null {
  const [is, setIs] = useState<{ of: string; at: string | null } | null>(null)
  const look = dark ? 'dark' : 'light'
  const name = app && (app.pictures?.[look] ?? app.pictures?.light)?.name
  useEffect(() => {
    if (!app || !name) return
    let on = true
    if (!seen.has(name)) seen.set(name, backend.storePicture(app.id, look).catch(() => (seen.delete(name), null)))
    void seen.get(name)!.then((at) => { if (on) setIs({ of: name, at }) })
    return () => { on = false }
  }, [name, look])
  return is && is.of === name ? is.at : null
}
/** The one that gets the large place: something new, or else the first. */
export function starOf(list: StoreApp[], there: There = useThere.getState()): StoreApp | undefined {
  return list.find((a) => updateOf(a.id, there)) ?? list.find((a) => !versionThere(a.id, there) && !whyNot(a, there.machine)) ?? list.find(hasWindow) ?? list[0]
}

/** How far the step is, to be put behind its name. */
export const percent = (c: Coming) => (c.step !== undefined && c.step < 2 && c.at ? ` ${whole(c.at * 100)}` : '')
/** The way of an app onto the device, step by step, while it comes and for a moment after that. Null at all other times. */
export function useSteps(app: StoreApp): { title: string; says: string; is: 'done' | 'now' | 'next'; at: number }[] | null {
  const coming = useThere((s) => s.coming[app.id])
  const has = useThere((s) => versionThere(app.id, s))
  const name = useApp((s) => s.device?.name ?? '')
  const [came, setCame] = useState(false)
  const was = useRef(false)
  const now = !!coming && coming.state !== 'failed'
  useEffect(() => {
    const done = was.current && !now && !!has
    was.current = now
    setCame(done)
    if (!done) return
    const timer = setTimeout(() => setCame(false), 2500)
    return () => clearTimeout(timer)
  }, [now])
  if (!now && !came) return null
  const at = now ? (coming.step ?? -1) : 3
  const size = sizeOf(app)
  return [
    { title: say('shop.download'), says: say('shop.githubToThis') },
    { title: say('shop.send'), says: say('shop.thisTo', { name }) },
    { title: say('shop.setUp'), says: say('shop.on', { name }) },
  ].map((s, i) => {
    const is = i < at ? 'done' : i === at ? 'now' : 'next'
    const far = is === 'now' ? (coming?.at ?? 0) : 0
    return { ...s, is, at: far, says: is === 'now' && i < 2 && size ? say('shop.of', { size: bytes(Math.round(size * far)), size2: bytes(size) }) : s.says }
  })
}

// ---- getting them

const put = (id: string, change: Partial<Coming> | null) =>
  useThere.setState(({ coming: { [id]: now, ...rest } }) => ({ coming: change ? { ...rest, [id]: { ...now!, ...change } } : rest }))
/** Only one app goes over the connection at a time. */
let line: Promise<unknown> = Promise.resolve()
/** How to stop those on their way. */
const stops = new Map<string, () => void>()
export const stopApp = (id: string) => (stops.get(id) ?? (() => put(id, null)))()

/** Shows an app as on its way while something else has to be done first. It ends with `bring` or with `end`. */
export function hold(id: string, says: string, first: string) {
  const app = entryOf(id)
  const now = { stopped: false, end: () => { if (stops.get(id) === stop) { stops.delete(id); put(id, null) } } }
  const stop = () => { now.stopped = true; stops.get(first)?.(); now.end() }
  if (app) {
    stops.set(id, stop)
    put(id, { app, state: 'waiting', part: 0, says })
  }
  return now
}

/** The connection may come back soon. A download that is here already is not repeated. */
const PAUSES = [3, 10, 30, 60, 60, 60]
const isCut = (e: unknown) => ['dropped', 'unreachable'].includes(toSshError(e).kind)

/** Brings one app, and nothing else, to the device. `quiet` asks for no password, and fails if the device wants one. */
export function bring(id: string, flue: StoreRequest['flue'] = null, quiet = false): Promise<void> {
  const device = here()
  const app = entryOf(id)
  if (!device) return Promise.reject({ kind: 'stopped', message: say('shop.leftDevice') })
  if (!app) return Promise.reject({ kind: 'other', message: get().problem ?? say('shop.storeHasNoSuch') })
  let stopped = false
  let upload = 0
  let wake = () => {}
  const gone = () => stopped || here()?.id !== device.id
  stops.set(id, () => { stopped = true; if (upload) backend.stopUpload(upload); wake() })
  put(id, { app, state: 'waiting', part: 0, says: say('shop.waitsTurn') })
  const waits = (says: string) => { if (!gone()) put(id, { state: 'running', part: 0, says, step: undefined, at: 0 }) }
  const steps = [say('shop.downloading'), say('shop.sendingTo', { name: device.name }), say('shop.settingUp', { name: device.name })] as const
  const goes = (step: 0 | 1 | 2, at: number) => { if (!gone()) put(id, { state: 'running', part: Math.min(1, step * 0.45 + at * 0.45), says: steps[step], step, at }) }
  const once = () => {
    upload = newUpload()
    waits(say('shop.asking', { name: device.name }))
    const run = (on: { id: string; as: string | null }) => backend.storeGet(on, { upload, name: id, flue }, (s) => (s.step === 'setup' ? goes(2, 0) : goes(s.step === 'send' ? 1 : 0, s.part)))
    return quiet ? run({ id: device.id, as: admin() }) : onDevice(admin(), run)
  }
  const work = line.then(async () => {
    try {
      for (let n = 0; ; n++) {
        if (gone()) throw { kind: 'stopped', message: say('shop.youStoppedIt') }
        try {
          await once()
          break
        } catch (e) {
          if (gone() || !isCut(e) || n >= PAUSES.length) throw e
          waits(say('shop.waitsFor', { name: device.name }))
          await new Promise<void>((done) => { wake = done; setTimeout(done, PAUSES[n]! * 1000) })
        }
      }
      await lookAgain(device.id).catch(() => learn({ ...useThere.getState(), apps: [...useThere.getState().apps.filter((a) => a.id !== id), ...(hasWindow(app) ? [app] : [])] }, true))
    } finally {
      stops.delete(id)
      if (here()?.id === device.id) put(id, null)
    }
  })
  line = work.catch(() => {})
  return work
}

/** Gets an app, or brings it up to date. If that fails, its icon stays pale and says why. */
export async function getApp(id: string, quiet = false): Promise<boolean> {
  const app = entryOf(id)
  const update = versionThere(id) !== null
  try {
    if (id === 'stoker' || id === 'flue') {
      const ok = id === 'stoker' ? await installStoker() : await (update ? updateFlue() : addFlue()).then(() => versionThere(id) !== null)
      // Their own pages say what went wrong, and so does the Store.
      const problem = ok ? null : (id === 'stoker' ? useServices : useFlue).getState().problem
      if (problem) throw { kind: 'other', message: problem }
      return ok
    }
    await bring(id, null, quiet)
    if (!quiet) tell({ text: update ? say('shop.upDate', { name: app!.name, version: app!.version }) : say('shop.isReady', { name: app!.name }), action: { label: say('shop.open'), run: () => openApp(id) } })
    return true
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (app && kind !== 'stopped' && here()) put(id, { app, state: 'failed', part: 0, says: message })
    return false
  }
}
/** A click on "Get". If the app needs another one that is not there, both come, and the user knows it before. */
export function wantApp(id: string) {
  const app = entryOf(id)
  const missing = app ? missingFor(app) : []
  if (!app || !missing.length || versionThere(id)) return void getApp(id)
  const names = list(missing.map(nameOf))
  const go = async () => {
    // Flue brings Stoker itself.
    if (id !== 'flue') {
      const wait = hold(id, say('shop.waitsFor2', { names }), missing[0]!)
      for (const n of missing) if (!(await getApp(n)) || wait.stopped) return wait.end()
      wait.end()
    }
    void getApp(id)
  }
  ask({
    title: say('shop.getAnd', { name: app.name, names }),
    text: say('shop.needsFirst', { n: missing.length, app: app.name, names }),
    answers: [{ label: say('shop.cancel') }, { label: missing.length === 1 ? say('shop.getBoth') : say('shop.getAll'), run: () => void go() }],
  })
}
export async function updateAll(ids: string[]) {
  // Flue runs in Stoker, so that one goes first.
  for (const id of ids.toSorted((a, b) => Number(b === 'stoker') - Number(a === 'stoker'))) if (!(await getApp(id)) && !here()) return
}

/** Only the page of an app in the Store asks this. Everywhere else, `showInStore` leads there. */
export function askToRemove(id: string) {
  if (id === 'stoker') return askToRemoveStoker()
  if (id === 'flue') return askToRemoveFlue()
  const device = here()!.id
  const files = (appOf(id)?.may ?? []).filter((m) => m.startsWith('change:')).map((m) => m.slice(7))
  const isService = appOf(id)?.type === 'service'
  const go = async () => {
    const { windows, leaving } = useApp.getState()
    let ports: number[] = []
    try {
      if (isService && versionThere('stoker')) ports = await callStoker<ServiceList>({ do: 'list' }).then((l) => l.services.filter((s) => s.name === id).flatMap(copyPorts), () => [])
      await onDevice(admin(), (on) => backend.storeRemove(on, id))
    } catch (e) {
      return refused(e)
    }
    const name = titleOfApp(id)
    for (const w of [...windows, ...leaving]) if (w.app === id) closeWindow(w.id)
    forgetFiles(device, id)
    forgetKept(device, id)
    if (here()?.id === device) learn({ ...useThere.getState(), apps: useThere.getState().apps.filter((a) => a.id !== id) }, true)
    tell({ text: say('shop.goneFromDevice', { name }) })
    if (!isService) return
    useServices.setState((s) => ({ list: s.list && { ...s.list, services: s.list.services.filter((o) => o.name !== id) } }))
    // No web address may lead to where it was.
    if (ports.length && versionThere('flue') && (await loadFlue())) void forgetApp(ports)
  }
  askToRemoveApp(titleOfApp(id), files.length ? say('shop.whatMadeWithStays2', { files: list(files) }) : isService ? say('shop.stopsWhatKeepsDevice') : say('shop.keepsNothingDevice'), go)
}

// ---- Tasks was a part of Pi Remote until version 0.20

const MOVED = 'tasksMoved'
/** Whoever has tasks on this device gets the app from the Store, once. After that it can be deleted like any other. */
async function tasksFromNowOn() {
  const { device, info } = useApp.getState()
  const done: string[] = JSON.parse(localStorage.getItem(MOVED) ?? '[]')
  if (!device || !info?.home || done.includes(device.id)) return
  const settle = () => localStorage.setItem(MOVED, JSON.stringify([...done, device.id]))
  if (versionThere('tasks')) return settle()
  try {
    const places = JSON.parse(localStorage.getItem('appFiles') ?? '{}')
    const used = Object.keys(places).some((k) => k.startsWith(`${device.id}/`) && k.endsWith('/tasks')) || (await backend.listFolder({ id: device.id, as: null }, info.home)).entries.some((e) => e.name === 'Tasks.md')
    if (!used) return settle()
    await knowApp('tasks')
    if (here() !== device || !entryOf('tasks') || whyNot(entryOf('tasks')!)) return
    if (await getApp('tasks', true)) return settle()
    const failed = useThere.getState().coming.tasks
    if (failed) tell({ text: say('shop.tasksComesFromStore'), action: { label: say('shop.getTasks'), run: () => void getApp('tasks').then((ok) => { if (ok) settle() }) } })
  } catch { /* the next time, then */ }
}

/** Opens the Store with the page of one app. */
export function showInStore(id: string) {
  set({ page: id })
  openApp('store')
}
/** A click on the sign of an app: opens it, or gets it if it did not come through. */
export function launchApp(id: string) {
  if (isThere(id)) return openFromDock(id)
  if (useThere.getState().coming[id]?.state === 'failed') void getApp(id)
  openApp('store')
}
/** Opens an app from the Store. Stoker and Flue have their place in the Service Manager. */
export function openStoreApp(id: string) {
  if (id === 'stoker' || id === 'flue') {
    goToPage(id === 'flue' ? 'web' : 'apps')
    return openApp('services')
  }
  openApp(id)
}

/** How far the closed box reaches, or null for a program of the system. */
export const boxOf = (app: Pick<StoreApp, 'type'>) =>
  app.type === 'window' ? say('shop.hasNoNetworkOwn')
    : hasProgram(app) ? say(app.type === 'tool' ? 'shop.boxOfTool' : 'shop.boxOfService') : null
/** What `may` in app.toml means, in words. */
export function rightsOf(app: Pick<StoreApp, 'may' | 'type' | 'service'>): string[] {
  if (app.type === 'system') return [say('shop.programRunsDevice')]
  const places = (how: string) => app.may.filter((m) => m.startsWith(`${how}:`)).map((m) => m.slice(how.length + 1))
  const [change, read] = [places('change'), places('read')]
  return [
    ...(app.type === 'tool' ? [say('shop.runProgramDeviceWith')] : []),
    ...(app.type === 'service' ? [say('shop.runProgramDeviceAs')] : []),
    ...(app.service ? [say('shop.takeVisitorsPortOr', { port: app.service.port })] : []),
    ...(change.length ? [say('shop.readChange', { value: change.join(', ') })] : []),
    ...(read.length ? [say('shop.read', { value: read.join(', ') })] : []),
    say('shop.useFilesChoose'),
    ...(app.may.includes('people') ? [say('shop.seeWhoCanSign')] : []),
    ...(app.may.includes('status') ? [say('shop.seeHowBusyHow')] : []),
  ]
}
