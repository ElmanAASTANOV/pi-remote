/** The live side of the Service Manager: Stoker on the device, the list it sends and all you can do with a service. */
import { create } from 'zustand'
import { list, say, sentences } from './language'
import { newUpload } from './actions'
import { runsOnce, useThere } from './apps'
import { backend, newWatch, toSshError, type SshError, type StokerState } from './backend'
import { chooseHere } from './choose'
import { joinPath } from './files'
import { openFor, useFirewall } from './firewall'
import { forgetApp, hasFlue, knowsFlue, loadFlue, saveFlue, useFlue } from './flue'
import { askToRemoveApp, guard } from './guard'
import { useMonitor } from './monitor'
import { balanceOf, FLUE, holderIn, moveApp, portsOf, setPorts, setSite, addressOf, type Balance, type FlueSettings } from './probe/flue'
import { addReading, copyPorts, sameRun, APPS_FOLDER, folderOf, titleOf, type History, type Parcel, type PortUse, type Service, type ServiceConfig, type ServiceList } from './probe/services'
import { bring, entryOf, knowApp, neededBy, programGone, versionThere } from './shop'
import { ask, onDevice, openApp, tell, useApp, type Upload } from './store'

const TRY_AGAIN = 4000

export type Place = { at: 'list' } | { at: 'new'; host?: string } | { at: 'service'; name: string; /** Its settings, at how often it runs. */ show?: 'copies' }

interface State {
  /** Null until the device told. */
  stoker: StokerState | null
  doing: 'install' | 'remove' | null
  list: ServiceList | null
  readAt: number
  /** What each running service used lately. */
  history: History
  problem: string | null
  place: Place
  /** Names of services with a change on its way. */
  busy: ReadonlySet<string>
  /** Files to make a service of, or to give to the one that is open. */
  parcel: Parcel | null
  /** True while this Mac looks through chosen files. */
  looking: boolean
}

const NOTHING: State = { stoker: null, doing: null, list: null, readAt: 0, history: {}, problem: null, place: { at: 'list' }, busy: new Set(), parcel: null, looking: false }
export const useServices = create<State>(() => NOTHING)
const { getState: get, setState: set } = useServices
const here = () => useApp.getState().device
const me = () => useApp.getState().info!.user
const admin = () => (me() === 'root' ? null : 'root')
/** Who to act as to be this user. */
const asUser = (user: string) => (user === me() ? null : user)

useApp.subscribe((now, before) => {
  if (now.device !== before.device) {
    leaveServices()
    made = null
    set(NOTHING)
  }
})

export function goTo(place: Place) {
  set({ place, parcel: null })
}
/** For the part of a page that `show` names, once it is there. Brings it into view, one time. */
export function showPart(part: HTMLElement | null) {
  const { place } = get()
  if (!part || place.at !== 'service' || !place.show) return
  set({ place: { at: 'service', name: place.name } })
  part.scrollIntoView({ block: 'center' })
}

// ---- Stoker itself ----

let watching: number | null = null
let retry: ReturnType<typeof setTimeout> | undefined

/** Asks the device about Stoker and then follows the list, until leaveServices. */
export async function openServices() {
  leaveServices()
  const device = here()
  if (!device) return
  const mine = (watching = newWatch())
  const later = () => void (retry = setTimeout(() => watching === mine && void openServices(), TRY_AGAIN))
  try {
    const stoker = await backend.stokerState(device.id)
    if (watching !== mine) return
    set({ stoker, problem: null })
    if (!stoker.version || !stoker.running || stoker.problem) return
    await backend.stokerWatch(device.id, mine, useMonitor.getState().every, (list) => {
      if (watching !== mine) return
      const at = Date.now()
      set((s) => ({ list, readAt: at, problem: null, history: addReading(s.history, s.list && { services: s.list.services, at: s.readAt }, list.services, at) }))
    })
  } catch (e) {
    if (watching !== mine) return
    set({ problem: toSshError(e).message })
    later()
  }
}

export function leaveServices() {
  clearTimeout(retry)
  if (watching !== null) backend.stopWatch(watching)
  watching = null
}

/** Installs Stoker, brings it up to date or starts it again. Says if that worked. */
export async function installStoker(): Promise<boolean> {
  const before = get().stoker
  const update = !!before?.version && before.running
  const followed = watching !== null // not if the Store asks for it
  leaveServices() // an update breaks the running list off
  set({ doing: 'install', problem: null })
  try {
    const { id } = here()!
    await knowApp('stoker')
    await bring('stoker')
    const stoker = await backend.stokerState(id)
    set({ stoker, doing: null })
    if (update) tell({ text: say('services.stokerUpDate', { version: stoker.version }) })
  } catch (e) {
    set({ doing: null })
    if (update) {
      refused(e, say('services.couldNotUpdateStoker'))
      if (followed) void openServices()
    } else if (toSshError(e).kind !== 'stopped') set({ problem: toSshError(e).message })
    return false
  }
  if (followed) void openServices()
  return true
}

/** True once Stoker is up to date. */
const askToUpdate = (why = '', onYes?: () => void) =>
  new Promise<boolean>((done) => {
    const { version } = get().stoker!
    const newest = entryOf('stoker')?.version
    if (!newest) return done(false)
    ask({
      title: say('services.updateStokerFrom', { version, newest }),
      text: sentences(why, say('services.appSendsNewVersion')),
      answers: [{ label: say('services.notNow'), is: 'safe', run: () => done(false) }, { label: say('services.update'), run: () => { onYes?.(); void installStoker().then(done) } }],
    })
  })

export async function askToRemoveStoker() {
  // From the Store, the list may not be here yet. If the device does not tell, there may be some.
  const all = get().list?.services ?? (await callStoker<{ services: Service[] }>({ do: 'list' }).then((l) => l.services, () => null))
  const count = all && all.filter((s) => s.name !== FLUE).length
  const flue = versionThere('flue') !== null
  const go = async (everything: boolean) => {
    const followed = watching !== null
    leaveServices()
    set({ doing: 'remove' })
    try {
      await onDevice(admin(), async (on) => {
        // Stoker has to be there to let go of it.
        if (flue) await backend.flueUninstall!(on, everything)
        await backend.stokerUninstall(on, everything)
      })
      set({ ...NOTHING })
      programGone('stoker', 'flue')
      tell({ text: flue ? say('services.stokerFlueAreGone') : say('services.stokerGoneFromDevice') })
    } catch (e) {
      refused(e)
    }
    set({ doing: null })
    if (followed) void openServices()
  }
  const others = neededBy('stoker').filter((a) => a.id !== 'flue' && versionThere(a.id)).map((a) => a.name)
  const stops = [
    count === 0 ? say('services.keepsNoAppYours') : count === null ? say('services.servicesStop') : say('services.stopsRuns', { n: count }),
    ...(flue ? [say('services.webAddressesFlueGives')] : []),
    ...(others.length ? [say('services.needsItToo', { n: others.length, names: list(others) })] : []),
  ]
  askToRemoveApp('Stoker', sentences(...stops, say('services.allSettingsLogsFiles')), go, [...stops, say(flue ? 'services.allGoneFlue' : 'services.allGone')], flue ? 'Flue' : undefined)
}

// ---- services ----

const refused = (e: unknown, about = '') => {
  const { kind, message } = toSshError(e)
  if (kind !== 'stopped') tell({ bad: true, text: `${about}${message.replace(/\.$/, '')}.` })
}

/** Asks as the signed-in user, and as root if Stoker says that this takes root. */
export async function callStoker<T>(request: object, asRoot = false): Promise<T> {
  try {
    return (await onDevice(asRoot ? admin() : null, (on) => backend.stokerCall(on, request))) as T
  } catch (e) {
    if (asRoot || !admin() || toSshError(e).kind !== 'denied') throw e
    return callStoker(request, true)
  }
}

/** Shows at once what Stoker answered, before the next list comes. */
// Its numbers stay as they are until then, since they belong to the time of the last list.
const learn = (now: Service) => set((s) => ({ list: s.list && { ...s.list, services: s.list.services.map((o) => (o.name === now.name ? { ...now, mine: o.mine, ...(now.pid === o.pid && { cpu_ms: o.cpu_ms, disk_read: o.disk_read, disk_write: o.disk_write, net_in: o.net_in, net_out: o.net_out }) } : o)) } }))
const setBusy = (name: string, busy: boolean) => set((s) => ({ busy: new Set(busy ? [...s.busy, name] : [...s.busy].filter((n) => n !== name)) }))

/** Runs something about one service and shows meanwhile that it is on its way. */
async function during(name: string, work: () => Promise<void>) {
  setBusy(name, true)
  try {
    await work()
  } catch (e) {
    const service = get().list?.services.find((s) => s.name === name)
    refused(e, `${service ? titleOf(service) : name}: `)
  } finally {
    setBusy(name, false)
  }
}

/** All visitors come through Flue, so the app asks before it goes away, even for a moment. */
const mayChange = async (s: Service, what: 'start' | 'stop' | 'restart') => s.name !== FLUE || what === 'start' || guard(what === 'stop'
  ? { title: say('services.stopFlue'), button: say('services.stopFlue2'), points: [say('services.nobodyReachesWebAddresses'), say('services.appsKeepRunning')] }
  : { title: say('services.restartFlue'), button: say('services.restartFlue2'), points: [say('services.webAddressesWebsitesAre'), say('services.appsKeepRunning')] })

export const change = async (s: Service, what: 'start' | 'stop' | 'restart') =>
  (await mayChange(s, what)) ? during(s.name, async () => {
    const now = await callStoker<Service>({ do: what, name: s.name }, !s.mine)
    learn(now)
    if (what === 'stop' || now.phase === 'running') return
    tell({ bad: true, text: say('services.didNotStart', { titleOf: titleOf(s), message: now.message ?? '' }), action: { label: say('services.showLog'), run: () => { goTo({ at: 'service', name: s.name }); openApp('services') } } })
  }) : undefined

/** Stoker never deletes a folder that somebody chose. */
const ownFolder = (s: Service) => s.dir === `${APPS_FOLDER}/${s.name}`

export function askToDelete(s: Service) {
  const go = (files: boolean) =>
    during(s.name, async () => {
      await callStoker({ do: 'remove', name: s.name, files }, !s.mine)
      await forgetApp(copyPorts(s))
      const { place } = get()
      if (place.at === 'service' && place.name === s.name) goTo({ at: 'list' })
      set((now) => ({ list: now.list && { ...now.list, services: now.list.services.filter((o) => o.name !== s.name) } }))
    })
  const running = s.phase === 'stopped' || s.phase === 'failed' ? '' : say('services.stopsFirst')
  ask({
    title: say('services.deleteService', { titleOf: titleOf(s) }),
    text: sentences(running, say(ownFolder(s) ? 'services.settingsLogGoCan' : 'services.settingsLogGoFiles', { dir: s.dir })),
    answers: ownFolder(s)
      ? [{ label: say('services.deleteServiceFiles'), is: 'harm', run: () => void go(true) }, { label: say('services.deleteServiceKeepFiles'), is: 'harm', run: () => void go(false) }, { label: say('services.cancel') }]
      : [{ label: say('services.deleteService2'), is: 'harm', run: () => void go(false) }, { label: say('services.cancel') }],
  })
}

/** Which of these ports are in use on the device, or why it could not tell. `name` is the service that wants them. */
export async function portsInUse(ports: number[], name: string): Promise<PortUse[] | string> {
  if (ports.length === 0) return []
  const stoker = get().stoker
  if (stoker?.version === '0.1.0') return say('services.stokerCantCheckPorts', { version: stoker.version })
  try {
    const uses = await callStoker<PortUse[]>({ do: 'ports', ports, name })
    const f = useFlue.getState().settings
    // Flue has its ports on behalf of the apps. One that this app has already, or that is still free there, is fine.
    return uses.flatMap((u) => {
      const holder = f && u.by === FLUE ? holderIn(f, u.port, name) : u.by
      return holder === null ? [] : [{ ...u, by: holder ?? u.by, service: get().list?.services.some((s) => s.name === holder) ?? u.service }]
    })
  } catch (e) {
    return say('services.couldNotCheckPorts', { reason: reason(e) })
  }
}

/** Who holds a port, in words. */
export function holderOf(use: PortUse): string {
  const service = use.service ? get().list?.services.find((s) => s.name === use.by) : undefined
  return service ? say('services.yourService', { service: titleOf(service) }) : use.by
}

/** What is wrong with the ports of a config, or null. */
export async function portTrouble(config: ServiceConfig): Promise<string | null> {
  const uses = await portsInUse([...config.ports, ...(config.copies ?? []), ...(config.forward ?? []).map((f) => f.from)], config.name)
  if (typeof uses === 'string') return null // Stoker looks again at the start
  const [taken] = uses
  return taken ? taken.free ? say('services.portUsedByFree', { port: taken.port, holder: holderOf(taken), free: taken.free }) : say('services.portUsedBy', { port: taken.port, holder: holderOf(taken) }) : null
}

/** Offers an update if Stoker is too old for this config. Gives back why it can't be used, or null. */
async function tooOld(config: ServiceConfig, more: More, onYes?: () => void): Promise<string | null> {
  const { stoker } = get()
  const version = stoker?.version ?? ''
  if (more.times > 1 && /^0\.[01]\./.test(version)) {
    if (await askToUpdate(say('services.onlyNewVersionRuns'), onYes)) return null
    return say('services.severalCopiesNeedNewer')
  }
  if (!config.title || version !== '0.1.0') return null
  if (await askToUpdate(say('services.onlyNewVersionTakes'), onYes)) return null
  return say('services.nameNeedsNewerStoker')
}

export const configFor = (s: Service) => callStoker<ServiceConfig>({ do: 'get', name: s.name }, !s.mine)

/** What the form sets beside the config: how often the app runs, how its visitors are shared, and a name for it at home. */
export interface More { times: number; balance: Balance; host?: string }
export const ONCE: More = { times: 1, balance: 'turns' }

/** The config as the form shows it, with the ports that Flue passes on. */
export async function setupOf(s: Service): Promise<{ config: ServiceConfig; balance: Balance }> {
  const [config] = await Promise.all([configFor(s), loadFlue()])
  const f = useFlue.getState().settings
  const ports = [...config.ports, ...(config.copies ?? [])]
  return f ? { config: { ...config, forward: [...(config.forward ?? []), ...portsOf(f, ports)] }, balance: balanceOf(f, ports) } : { config, balance: 'turns' }
}

const portsIn = (c: ServiceConfig) => [...c.ports, ...(c.copies ?? [])]

/** Finds a free port for each further copy, right after the one of the app. */
async function withCopies(config: ServiceConfig, times: number): Promise<ServiceConfig> {
  const have = config.copies ?? []
  if (have.length >= times - 1) return config
  const own = [...have, ...(config.forward ?? []).map((f) => f.from)]
  const first = config.ports[0]!
  const near = Array.from({ length: 40 }, (_, i) => first + 1 + i).filter((p) => p < 65_536 && !own.includes(p))
  const copies = [...have]
  while (copies.length < times - 1) {
    // Only as many as are still missing. If one is taken, the next number gets its turn.
    const ports = near.splice(0, times - 1 - copies.length)
    if (!ports.length) throw { kind: 'other', message: say('services.thereAreNotEnough', { first }) } satisfies SshError
    const uses = await callStoker<PortUse[]>({ do: 'ports', ports, name: config.name })
    copies.push(...ports.filter((p) => !uses.some((u) => u.port === p)))
  }
  return { ...config, copies }
}

/** The settings of Flue once an app has these ports, copies and visitors. */
const throughFlue = (before: ServiceConfig | null, now: ServiceConfig, more: More) => (f: FlueSettings): FlueSettings | string => {
  const single = now.ports.length === 1
  const old = before ? portsIn(before) : []
  const ports = portsIn(now)
  let next = f
  if (before && single && before.ports.length === 1) next = moveApp(f, old, ports, more.balance)
  else before?.ports.forEach((p, i) => { if (now.ports[i]) next = moveApp(next, [p], [now.ports[i]!], more.balance) })
  const set = setPorts(next, now.name, [...new Set([...old, ...ports])], now.forward ?? [], (to) => (single ? ports : [to]), more.balance)
  if (typeof set === 'string' || !more.host) return set
  const own = set.site?.find((s) => s.host === more.host && s.app === now.name)
  return setSite(set, own ? more.host : null, { host: more.host, app: now.name, route: [{ path: '/', to: (single ? ports : [ports[0]!]).map(addressOf), ...(more.balance !== 'turns' && { balance: more.balance }) }] })
}

/** Why the form can't go to the device as it is: Flue is missing or closed. */
async function flueTrouble(config: ServiceConfig, before: ServiceConfig | null, more: More): Promise<string | null> {
  const fresh = (config.forward ?? []).filter((f) => !before?.forward?.some((o) => o.from === f.from && o.to === f.to))
  if (knowsFlue() && !hasFlue()) return fresh.length || more.host || (more.times > 1 && !(before?.copies?.length)) ? say('services.addFlueFirstLeads') : null
  if (hasFlue() && !useFlue.getState().settings && !(await loadFlue(true))) return say('services.flueChangesSettingsOnly')
  return null
}

/** New copies are for Flue alone. This also tells the firewall of the device about them. */
async function closeCopies(config: ServiceConfig, before: ServiceConfig | null) {
  const fresh = (config.copies ?? []).filter((p) => !before?.copies?.includes(p))
  if (fresh.length && useFirewall.getState().firewall?.on) await openFor(config.name, fresh.map((port) => ({ port, open: [] })), null)
}

/** Gives back what went wrong, or null. */
export async function saveChanges(s: Service, config: ServiceConfig, restart: boolean, more: More = ONCE): Promise<string | null> {
  const old = await tooOld(config, more)
  if (old) return old
  try {
    const before = await configFor(s)
    // Fewer are fine, for an app that got them before somebody looked after this.
    if (more.times > 1 + (before.copies?.length ?? 0) && runsOnce(s.dir, useThere.getState().apps)) return say('serviceCopies.appRunsOnce')
    const wrong = await flueTrouble(config, before, more)
    if (wrong) return wrong
    const full = await withCopies(config, more.times)
    const [there, through] = [hasFlue(), throughFlue(before, full, more)]
    if (there) {
      const next = through(useFlue.getState().settings!)
      if (typeof next === 'string') return next
    }
    const toStoker = () => callStoker({ do: 'save', config: there ? { ...full, forward: [] } : full }, !s.mine)
    // Nobody should be sent to a copy that is gone already, or not there yet.
    const fewer = portsIn(full).length < portsIn(before).length
    if (!fewer) await toStoker()
    const refusal = there ? await saveFlue(through) : null
    if (refusal) {
      if (!fewer) await callStoker({ do: 'save', config: before }, !s.mine)
      return refusal
    }
    if (fewer) await toStoker()
    await closeCopies(full, before)
    if (restart) await change(s, s.pid === null ? 'start' : 'restart')
    else tell({ text: s.pid === null || sameRun(before, full) ? say('services.saved') : say('services.savedTakesChangesNext', { titleOf: titleOf(s) }) })
    return null
  } catch (e) {
    return reason(e)
  }
}

const reason = (e: unknown) => {
  const error: SshError = toSshError(e)
  return error.kind === 'stopped' ? say('services.stopped2') : `${error.message.replace(/\.$/, '')}.`
}

/** Sends new lines of a log until the function it gives back is called. `fresh` comes with the first lines after each start. */
export function followLog(s: Pick<Service, 'name' | 'mine'>, onText: (text: string, fresh: boolean) => void, onProblem: (text: string) => void): () => void {
  let watch: number
  let over = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const follow = () => {
    let fresh = true
    onDevice(s.mine ? null : admin(), (on) => {
      if (over) return Promise.resolve()
      return backend.stokerLogs(on, (watch = newWatch()), s.name, (text) => {
        if (!over) onText(text, fresh)
        fresh = false
      })
    }).catch((e) => {
      if (over) return
      onProblem(reason(e))
      if (toSshError(e).kind !== 'stopped') timer = setTimeout(follow, TRY_AGAIN)
    })
  }
  follow()
  return () => {
    over = true
    clearTimeout(timer)
    if (watch) backend.stopWatch(watch)
  }
}

/** What other computers in the network call the device. */
export function webHost() {
  const { device, info } = useApp.getState()
  const target = device!.address ?? device!.target
  const host = /[.:]/.test(target) ? target : `${info!.host}.local`
  return host.includes(':') ? `[${host}]` : host
}
/** The address of a port on the device, as other computers in the network reach it. */
export const webAddress = (port: number) => `http://${webHost()}${port === 80 ? '' : `:${port}`}`
export const openUrl = (url: string) => void backend.openWeb(url).catch((e) => refused(e))
export const openWeb = (port: number) => void backend.openWeb(webAddress(port)).catch((e) => refused(e))

export const sizeOf = (s: Service) => onDevice(s.mine ? null : admin(), (on) => backend.folderSize(on, s.dir))

// ---- files ----

/** Looks through files from this Mac. They then wait in `parcel`. */
export async function takeFiles(paths: string[]) {
  const { place } = get()
  // Flue gets its files from the app alone.
  if (paths.length === 0 || (place.at === 'service' && place.name === FLUE)) return
  if (place.at === 'list') goTo({ at: 'new' })
  set({ looking: true })
  try {
    set({ parcel: await backend.lookAtFiles(paths, get().stoker!.machine) })
  } catch (e) {
    refused(e)
  }
  set({ looking: false })
}

export const chooseFiles = () => chooseHere(say('services.nodeAppWholeFolder'), takeFiles, refused)

/** The step of a launch where Flue learns about the app. */
export const THROUGH = say('services.openingAddress')
export type Progress = (step: string, part: number | null) => void

/** Sends files into the folder of a service, in the name of its user. Old ones with the same name go to the Trash. */
async function send(parcel: Parcel, config: ServiceConfig, progress: Progress) {
  const id = newUpload()
  const [folder, as] = [folderOf(config), asUser(config.user)]
  // It has its own place on the screen, so it is not `shown`. Being in this list keeps the app from quitting in the middle.
  const upload: Upload = { id, kind: 'upload', title: titleOf(config), folder, as, sent: 0, total: 0, state: 'running', shown: false, message: null, retry: null }
  useApp.setState((s) => ({ uploads: [...s.uploads, upload] }))
  progress(say('services.uploading'), 0)
  try {
    await onDevice(as, (on) =>
      backend.upload(on, { upload: id, paths: parcel.paths, folder, create: !!config.dir, replace: true }, (sent, total) => progress(say('services.uploading'), total ? sent / total : 0)),
    )
    // Files from the web come without the right to run.
    if (config.runner === 'program') await onDevice(as, (on) => backend.setMode(on, joinPath(folder, config.entry), '755'))
  } finally {
    useApp.setState((s) => ({ uploads: s.uploads.filter((u) => u.id !== id) }))
  }
}

export const stopSending = () => useApp.getState().uploads.filter((u) => !u.shown && u.state === 'running').forEach((u) => backend.stopUpload(u.id))

export async function replaceFiles(s: Service, parcel: Parcel, progress: Progress): Promise<string | null> {
  try {
    await send(parcel, await configFor(s), progress)
    set({ parcel: null })
    progress(say('services.starting'), null)
    await change(s, s.pid === null ? 'start' : 'restart')
    return null
  } catch (e) {
    return reason(e)
  }
}

/** The service the form made on the device, while it does not run yet. */
let made: { config: ServiceConfig; parcel: Parcel | null; emptyFolder: boolean } | null = null
export const madeName = () => made?.config.name ?? null

/** Files that were in the folder before stay, whatever happens. */
const undo = async () => {
  if (made) {
    await callStoker({ do: 'remove', name: made.config.name, files: made.emptyFolder })
    await forgetApp(portsIn(made.config))
  }
  made = null
}

/** Sets a service up, sends its files and starts it. Can be called again after a failure. Gives back what went wrong, or null. */
export async function launch(config: ServiceConfig, parcel: Parcel | null, progress: Progress, more: More = ONCE): Promise<string | null> {
  const old = (await flueTrouble(config, made?.config ?? null, more)) ?? (await tooOld(config, more, () => progress(say('services.updatingStoker'), null)))
  if (old) return old
  try {
    const there = hasFlue()
    progress(say('services.settingUp'), null)
    if (config.runner === 'node' && !(await callStoker<{ node: string | null }>({ do: 'node', user: config.user })).node) {
      return say('services.nodeNotInstalledDevice')
    }
    // Stoker keeps the name, user and folder of a service as they are.
    if (made && (made.config.name !== config.name || made.config.user !== config.user || (made.config.dir ?? null) !== (config.dir ?? null))) await undo()
    const full = await withCopies({ ...config, copies: config.copies ?? made?.config.copies?.slice(0, more.times - 1) }, more.times)
    if (!full.copies?.length) delete full.copies
    const change = throughFlue(made?.config ?? null, full, more)
    if (there) {
      const next = change(useFlue.getState().settings!)
      if (typeof next === 'string') return next
    }
    const saved = await callStoker<ServiceConfig>({ do: 'save', config: there ? { ...full, forward: [] } : full, new: !made })
    if (made) made.config = saved
    else {
      made = { config: saved, parcel: null, emptyFolder: false }
      if (!config.dir) made.emptyFolder = (await onDevice(asUser(saved.user), (on) => backend.listFolder(on, folderOf(saved)))).entries.length === 0
    }
    if (parcel && made.parcel !== parcel) {
      await send(parcel, saved, progress)
      made.parcel = parcel
    }
    progress(say('services.starting'), null)
    const now = await callStoker<Service>({ do: 'restart', name: config.name })
    if (now.phase !== 'running') return `${now.message ?? say('services.logMaySayWhy')}.`
    if (there) {
      progress(THROUGH, null)
      const refusal = await saveFlue(change)
      if (refusal) return refusal
    }
    await closeCopies(full, null)
    made = null
    return null
  } catch (e) {
    return reason(e)
  }
}

/** Leaves the form. If its service is on the device already, asks what to do with it. */
export function leaveForm() {
  if (!made) return goTo({ at: 'list' })
  ask({
    title: say('services.keep', { config: titleOf(made.config) }),
    text: say('services.deviceButDoesNot'),
    answers: [
      { label: say('services.deleteIt'), is: 'harm', run: () => { goTo({ at: 'list' }); void undo().catch((e) => refused(e)) } },
      { label: say('services.goBack') },
      { label: say('services.keepIt'), run: () => { made = null; goTo({ at: 'list' }) } },
    ],
  })
}
