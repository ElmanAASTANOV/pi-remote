/** The live side of the Service Manager: Stoker on the device, the list it sends and all you can do with a service. */
import { create } from 'zustand'
import { newUpload } from './actions'
import { backend, newWatch, toSshError, type SshError, type StokerState } from './backend'
import { chooseHere } from './choose'
import { joinPath } from './files'
import { guard } from './guard'
import { addReading, APPS_FOLDER, folderOf, titleOf, type History, type Parcel, type PortUse, type Service, type ServiceConfig, type ServiceList } from './probe/services'
import { ask, onDevice, openApp, tell, useApp, type Upload } from './store'

const EVERY = 2
const TRY_AGAIN = 4000

export type Place = { at: 'list' } | { at: 'new' } | { at: 'service'; name: string }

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
    offered = false
    set(NOTHING)
  }
})

export function goTo(place: Place) {
  set({ place, parcel: null })
}

// ---- Stoker itself ----

let watching: number | null = null
let retry: ReturnType<typeof setTimeout> | undefined
/** The app offers an update once per visit. After that, the button at the top of the list does. */
let offered = false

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
    if (stoker.old && stoker.running && !offered && !useApp.getState().question) {
      offered = true
      void askToUpdate()
    }
    if (!stoker.version || !stoker.running || stoker.problem) return
    await backend.stokerWatch(device.id, mine, EVERY, (list) => {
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
  leaveServices() // an update breaks the running list off
  set({ doing: 'install', problem: null })
  try {
    const stoker = await onDevice(admin(), (on) => backend.stokerInstall(on))
    set({ stoker, doing: null })
    if (update) tell({ text: `Stoker is up to date (${stoker.version}).` })
  } catch (e) {
    set({ doing: null })
    if (update) {
      refused(e, 'Could not update Stoker. ')
      void openServices()
    } else if (toSshError(e).kind !== 'stopped') set({ problem: toSshError(e).message })
    return false
  }
  void openServices()
  return true
}

/** True once Stoker is up to date. */
const askToUpdate = (why = '', onYes?: () => void) =>
  new Promise<boolean>((done) => {
    const { version, newest } = get().stoker!
    ask({
      title: `Update Stoker from ${version} to ${newest}?`,
      text: `${why}The app sends the new version to the device and starts it. Your services keep their settings, files and logs. Those that run now start again, one after the other.`,
      answers: [{ label: 'Not now', run: () => done(false) }, { label: 'Update', run: () => { onYes?.(); void installStoker().then(done) } }],
    })
  })

export function askToRemoveStoker() {
  const count = get().list?.services.length ?? 0
  const go = async (everything: boolean) => {
    leaveServices()
    set({ doing: 'remove' })
    try {
      await onDevice(admin(), (on) => backend.stokerUninstall(on, everything))
      set({ ...NOTHING })
      tell({ text: 'Stoker is gone from the device.' })
    } catch (e) {
      refused(e)
    }
    set({ doing: null })
    void openServices()
  }
  const sure = async (everything: boolean) => {
    if (await guard({
      title: everything ? 'Remove Stoker and all apps?' : 'Remove Stoker?',
      button: everything ? 'Delete all of it' : 'Remove Stoker',
      ...(everything && count > 0 && { type: 'delete' }),
      points: [
        ...(count ? [`${count === 1 ? 'Your app stops' : `All ${count} apps stop`}, and nothing starts them again.`] : []),
        everything ? 'Settings, logs and files of the apps are gone for good.' : 'Settings, logs and files stay on the device for later.',
      ],
    })) await go(everything)
  }
  ask({
    title: 'Remove Stoker from the device?',
    text: `${count ? `${count === 1 ? 'The service stops' : `All ${count} services stop`}. ` : ''}You can keep the settings, logs and files of the services for later. If you delete them, they are gone for good.`,
    answers: [{ label: 'Remove and delete all', run: () => void sure(true) }, { label: 'Remove, keep files', run: () => void sure(false) }, { label: 'Cancel' }],
  })
}

// ---- services ----

const refused = (e: unknown, about = '') => {
  const { kind, message } = toSshError(e)
  if (kind !== 'stopped') tell({ bad: true, text: `${about}${message.replace(/\.$/, '')}.` })
}

/** Asks as the signed-in user, and as root if Stoker says that this takes root. */
async function call<T>(request: object, asRoot = false): Promise<T> {
  try {
    return (await onDevice(asRoot ? admin() : null, (on) => backend.stokerCall(on, request))) as T
  } catch (e) {
    if (asRoot || !admin() || toSshError(e).kind !== 'denied') throw e
    return call(request, true)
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

export const change = (s: Service, what: 'start' | 'stop' | 'restart') =>
  during(s.name, async () => {
    const now = await call<Service>({ do: what, name: s.name }, !s.mine)
    learn(now)
    if (what === 'stop' || now.phase === 'running') return
    tell({ bad: true, text: `${titleOf(s)} did not start. ${now.message ?? ''}`, action: { label: 'Show its log', run: () => { goTo({ at: 'service', name: s.name }); openApp('services') } } })
  })

/** Stoker never deletes a folder that somebody chose. */
const ownFolder = (s: Service) => s.dir === `${APPS_FOLDER}/${s.name}`

export function askToDelete(s: Service) {
  const go = (files: boolean) =>
    during(s.name, async () => {
      await call({ do: 'remove', name: s.name, files }, !s.mine)
      const { place } = get()
      if (place.at === 'service' && place.name === s.name) goTo({ at: 'list' })
      set((now) => ({ list: now.list && { ...now.list, services: now.list.services.filter((o) => o.name !== s.name) } }))
    })
  const running = s.phase === 'stopped' || s.phase === 'failed' ? '' : 'It stops first. '
  ask({
    title: `Delete the service ${titleOf(s)}?`,
    text: ownFolder(s) ? `${running}Its settings and log go. You can keep the files in ${s.dir}. If you delete them too, they are gone for good.` : `${running}Its settings and log go. The files in ${s.dir} stay.`,
    answers: ownFolder(s)
      ? [{ label: 'Delete service and files', run: () => void go(true) }, { label: 'Delete service, keep files', run: () => void go(false) }, { label: 'Cancel' }]
      : [{ label: 'Delete service', run: () => void go(false) }, { label: 'Cancel' }],
  })
}

/** Which of these ports are in use on the device, or why it could not tell. `name` is the service that wants them. */
export async function portsInUse(ports: number[], name: string): Promise<PortUse[] | string> {
  if (ports.length === 0) return []
  const stoker = get().stoker
  if (stoker?.version === '0.1.0') return `Stoker ${stoker.version} can't check ports. Version ${stoker.newest} can.`
  try {
    return await call<PortUse[]>({ do: 'ports', ports, name })
  } catch (e) {
    return `Could not check the ports. ${reason(e)}`
  }
}

/** Who holds a port, in words. */
export function holderOf(use: PortUse): string {
  const service = use.service ? get().list?.services.find((s) => s.name === use.by) : undefined
  return service ? `your service ${titleOf(service)}` : use.by
}

/** What is wrong with the ports of a config, or null. */
export async function portTrouble(config: ServiceConfig): Promise<string | null> {
  const uses = await portsInUse([...config.ports, ...(config.forward ?? []).map((f) => f.from)], config.name)
  if (typeof uses === 'string') return null // Stoker looks again at the start
  const [taken] = uses
  return taken ? `Port ${taken.port} is used by ${holderOf(taken)}.${taken.free ? ` ${taken.free} is free.` : ''}` : null
}

/** Offers an update if Stoker is too old for this config. Gives back why it can't be used, or null. */
async function tooOld(config: ServiceConfig, onYes?: () => void): Promise<string | null> {
  const { stoker } = get()
  if (!config.title || stoker?.version !== '0.1.0') return null
  if (await askToUpdate('Only the new version takes any name you like. ', onYes)) return null
  return `This name needs Stoker ${stoker.newest}. The one on the device takes only small letters, digits and "-".`
}

export const configFor = (s: Service) => call<ServiceConfig>({ do: 'get', name: s.name }, !s.mine)

/** Gives back what went wrong, or null. */
export async function saveChanges(s: Service, config: ServiceConfig, restart: boolean): Promise<string | null> {
  const old = await tooOld(config)
  if (old) return old
  try {
    await call({ do: 'save', config }, !s.mine)
    if (restart) await change(s, s.pid === null ? 'start' : 'restart')
    else tell({ text: s.pid === null ? 'Saved.' : `Saved. ${titleOf(s)} takes the changes at its next start.` })
    return null
  } catch (e) {
    return reason(e)
  }
}

const reason = (e: unknown) => {
  const error: SshError = toSshError(e)
  return error.kind === 'stopped' ? 'Stopped.' : `${error.message.replace(/\.$/, '')}.`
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

/** The address of a port on the device, as other computers in the network reach it. */
export function webAddress(port: number) {
  const { device, info } = useApp.getState()
  const target = device!.address ?? device!.target
  const host = /[.:]/.test(target) ? target : `${info!.host}.local`
  return `http://${host.includes(':') ? `[${host}]` : host}${port === 80 ? '' : `:${port}`}`
}
export const openWeb = (port: number) => void backend.openWeb(webAddress(port)).catch((e) => refused(e))

export const sizeOf = (s: Service) => onDevice(s.mine ? null : admin(), (on) => backend.folderSize(on, s.dir))

// ---- files ----

/** Looks through files from this Mac. They then wait in `parcel`. */
export async function takeFiles(paths: string[]) {
  if (paths.length === 0) return
  if (get().place.at === 'list') goTo({ at: 'new' })
  set({ looking: true })
  try {
    set({ parcel: await backend.lookAtFiles(paths, get().stoker!.machine) })
  } catch (e) {
    refused(e)
  }
  set({ looking: false })
}

export const chooseFiles = () => chooseHere('A Node app is a whole folder. A finished program can be a single file.', takeFiles, refused)

export type Progress = (step: string, part: number | null) => void

/** Sends files into the folder of a service, in the name of its user. Old ones with the same name go to the Trash. */
async function send(parcel: Parcel, config: ServiceConfig, progress: Progress) {
  const id = newUpload()
  const [folder, as] = [folderOf(config), asUser(config.user)]
  // It has its own place on the screen, so it is not `shown`. Being in this list keeps the app from quitting in the middle.
  const upload: Upload = { id, kind: 'upload', title: titleOf(config), folder, as, sent: 0, total: 0, state: 'running', shown: false, message: null, retry: null }
  useApp.setState((s) => ({ uploads: [...s.uploads, upload] }))
  progress('Uploading', 0)
  try {
    await onDevice(as, (on) =>
      backend.upload(on, { upload: id, paths: parcel.paths, folder, create: !!config.dir, replace: true }, (sent, total) => progress('Uploading', total ? sent / total : 0)),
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
    progress('Starting', null)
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
  if (made) await call({ do: 'remove', name: made.config.name, files: made.emptyFolder })
  made = null
}

/** Sets a service up, sends its files and starts it. Can be called again after a failure. Gives back what went wrong, or null. */
export async function launch(config: ServiceConfig, parcel: Parcel | null, progress: Progress): Promise<string | null> {
  const old = await tooOld(config, () => progress('Updating Stoker', null))
  if (old) return old
  try {
    progress('Setting it up', null)
    if (config.runner === 'node' && !(await call<{ node: string | null }>({ do: 'node', user: config.user })).node) {
      return 'Node is not installed on this device. Install it first, for example with "sudo apt install nodejs" in the Terminal.'
    }
    // Stoker keeps the name, user and folder of a service as they are.
    if (made && (made.config.name !== config.name || made.config.user !== config.user || (made.config.dir ?? null) !== (config.dir ?? null))) await undo()
    const saved = await call<ServiceConfig>({ do: 'save', config, new: !made })
    if (made) made.config = saved
    else {
      made = { config: saved, parcel: null, emptyFolder: false }
      if (!config.dir) made.emptyFolder = (await onDevice(asUser(saved.user), (on) => backend.listFolder(on, folderOf(saved)))).entries.length === 0
    }
    if (parcel && made.parcel !== parcel) {
      await send(parcel, saved, progress)
      made.parcel = parcel
    }
    progress('Starting', null)
    const now = await call<Service>({ do: 'restart', name: config.name })
    if (now.phase !== 'running') return `${now.message ?? 'Its log may say why'}.`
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
    title: `Keep ${titleOf(made.config)}?`,
    text: 'It is on the device but does not run yet. If you keep it, you find it in the list.',
    answers: [
      { label: 'Delete it', run: () => { goTo({ at: 'list' }); void undo().catch((e) => refused(e)) } },
      { label: 'Go back' },
      { label: 'Keep it', run: () => { made = null; goTo({ at: 'list' }) } },
    ],
  })
}
