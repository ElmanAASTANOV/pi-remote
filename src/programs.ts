/** Apps from the Store that bring a program: asking it, running it as a service, and opening files with it. */
import { addWork } from './actions'
import { give } from './appFiles'
import { hasProgram, opensFile, useThere, type StoreApp } from './apps'
import { backend, toSshError, type Asked, type Entry } from './backend'
import { opensAs } from './files'
import { hasFirewall, loadFirewall, setPorts, useFirewall } from './firewall'
import { addressesOf, hasFlue, loadFlue, openSite, useFlue } from './flue'
import { doorsIn, placesOf } from './probe/firewall'
import { waysTo } from './probe/flue'
import { copyPorts, type Service, type ServiceList } from './probe/services'
import { callStoker, useServices, webAddress } from './services'
import { showInStore, useShop, versionThere, whyNot } from './shop'
import { ask, focusWindow, onDevice, openApp, useApp } from './store'
import { COMPUTER, localName } from './system'

type As = string | null

// ---- files

/** Windows that take another file while they are open, by the number of the window. A phone has one for each app. */
export const takesFile = new Map<number | string, (path: string) => void>()
/** What `data-takes` on a window says: which endings it opens. */
export const fits = (takes: string | undefined, name: string) => !!takes && opensFile({ opens: takes.split(' ') }, name)

/** The app on the device that opens such a file, or the one in the Store that would. */
export function openerOf(name: string): { app: StoreApp; there: boolean } | null {
  const own = useThere.getState().apps.find((a) => opensFile(a, name))
  if (own) return { app: own, there: true }
  const other = useShop.getState().list?.find((a) => opensFile(a, name) && !whyNot(a))
  return other ? { app: other, there: false } : null
}
export const openAsText = (path: string, as: As) => openApp('editor', false, path, as)
/** Opens a file in the app that knows its kind. Says false if there is none, so that the Text Editor gets it. */
export function openInApp(path: string, e: Pick<Entry, 'name' | 'kind' | 'targetKind'>, as: As): boolean {
  const opener = opensAs(e) === 'file' ? openerOf(e.name) : null
  if (!opener) return false
  const { app, there } = opener
  if (there) openWith(app.id, path, as)
  else ask({
    title: `Get ${app.name} to open ${e.name}?`,
    text: `The Text Editor can't show this kind of file. ${app.name} from the Store can.`,
    answers: [{ label: 'Open as text', run: () => openAsText(path, as) }, { label: 'Cancel' }, { label: 'Show it in the Store', run: () => showInStore(app.id) }],
  })
  return true
}
export function openWith(app: string, path: string, as: As) {
  // Whoever opens a file with an app lets it use the file.
  give(useApp.getState().device!.id, as, app, path)
  const open = useApp.getState().windows.findLast((w) => w.app === app && w.path === path && w.as === as)
  if (!open) return openApp(app, true, path, as)
  focusWindow(open.id)
  takesFile.get(open.id)?.(path)
}
/** Lets a window have a file that somebody dropped on it. */
export function handOver(app: string, window: number, path: string, as: As) {
  give(useApp.getState().device!.id, as, app, path)
  takesFile.get(window)?.(path)
}
/** The same for a file of this computer. The app works on the device, so the file has to go there first. */
export function handOverFromHere(app: string, name: string, window: number, from: string, as: As) {
  const { home, device } = useApp.getState()
  const file = localName(from)
  if (!home || !device) return
  const go = async () => {
    try {
      const [got] = await addWork({ kind: 'upload', title: file, folder: home, as, shown: true }, (upload, progress) => onDevice(as, (on) => backend.upload(on, { upload, paths: [from], folder: home, create: false, replace: false }, progress)))
      if (got && useApp.getState().device === device) handOver(app, window, `${home}/${got}`, as)
    } catch (e) {
      const { kind, message } = toSshError(e)
      if (kind !== 'stopped') ask({ title: `${file} did not get to ${device.name}`, text: message, answers: [{ label: 'OK' }] })
    }
  }
  ask({
    title: `Copy ${file} to ${device.name}?`,
    text: `${name} opens files that are on the device. The copy goes to ${home}, and the file on this ${COMPUTER} stays as it is.`,
    answers: [{ label: 'Cancel' }, { label: 'Copy and open', run: () => void go() }],
  })
}

// ---- what the program writes, as a file

/** Asks for a folder on this computer and saves it there. False if the user did not want it after all. */
export async function saveAnswer(asked: Asked, name: string, as: As): Promise<boolean> {
  const { device } = useApp.getState()
  const to = await backend.chooseFolder()
  // Whoever went to another device meanwhile does not want it from there.
  if (!to || useApp.getState().device !== device) return false
  try {
    await addWork({ kind: 'download', title: name, folder: localName(to) || to, as, shown: true }, (upload, progress) => onDevice(as, (on) => backend.appSave(on, { upload, asked, to, name }, (got) => progress(got, 0))), (path) => [path])
    return true
  } catch (e) {
    if (toSshError(e).kind === 'stopped') return false
    throw e
  }
}

// ---- services

export interface ServiceState { running: boolean; problem: string | null; addresses: string[] }

async function serviceOf(app: StoreApp): Promise<Service> {
  const { services } = await callStoker<ServiceList>({ do: 'list' })
  const mine = services.find((s) => s.name === app.id)
  if (!mine) throw { kind: 'missing', message: `Stoker does not know ${app.name} any more. Remove the app and get it from the Store again.` }
  return mine
}
/** What Flue says of its addresses. Everybody may know that, so it takes no password. */
async function known() {
  const { settings, flue } = useFlue.getState()
  if (settings) return settings
  if (!versionThere('flue')) return null
  if (flue) return flue.addresses ?? null
  const now = await backend.flueState?.(useApp.getState().device!.id).catch(() => null)
  if (now) useFlue.setState({ flue: now })
  return now?.addresses ?? null
}
async function stateOf(s: Service): Promise<ServiceState> {
  const running = s.phase === 'running'
  return { running, problem: running || s.phase === 'stopped' ? null : (s.message ?? 'It ended and will be tried again'), addresses: addressesOf(s, await known(), webAddress).map((a) => a.url) }
}

/** Long enough for a program that can't start to say so. */
const SETTLES = 500
export const service = {
  state: async (app: StoreApp) => stateOf(await serviceOf(app)),
  async start(app: StoreApp) {
    await callStoker({ do: 'start', name: app.id }, true)
    await new Promise((done) => setTimeout(done, SETTLES))
    const now = await serviceOf(app)
    if (now.phase === 'running') void offerDoor(app, now)
    return stateOf(now)
  },
  async stop(app: StoreApp) {
    return stateOf(await callStoker<Service>({ do: 'stop', name: app.id }, true))
  },
  /** Opens the form for a web address that leads to it. Without Flue, its page in the Store tells what it is good for. */
  async address(app: StoreApp, phone: boolean) {
    if (!versionThere('flue')) return showInStore('flue')
    const list = await callStoker<ServiceList>({ do: 'list' })
    useServices.setState((s) => ({ list: s.list ?? list }))
    if (!phone) openApp('services')
    if (!hasFlue()) await loadFlue(true)
    await openSite({ host: null, app: app.id })
  },
}

/** The firewall drops visitors without a word, so whoever sends to a new service would never know why. */
async function offerDoor(app: StoreApp, s: Service) {
  if (!hasFirewall()) return
  const device = useApp.getState().device
  await loadFirewall()
  const wall = useFirewall.getState().firewall
  const f = await known()
  const shut = !wall?.on ? [] : copyPorts(s).filter((port) => doorsIn(wall).some((d) => d.port === port && !d.open.length) && !(f && waysTo(f, [port]).length))
  if (!wall || !shut.length || useApp.getState().device !== device || useApp.getState().question) return
  ask({
    title: `Open port ${shut.join(' and ')} in the firewall?`,
    text: `${app.name} waits for visitors there, and the firewall keeps them away. This lets in ${wall.tailscale ? 'your home network and Tailscale' : 'your home network'}, and not the internet.`,
    answers: [{ label: 'Not now' }, { label: 'Open for home', run: () => void setPorts(shut.map((port) => ({ port, open: placesOf(wall).filter((p) => p !== 'internet') }))) }],
  })
}

/** What to run for a question of the window. */
export const askedOf = (app: StoreApp, name: string, data: unknown, file: string | null): Asked => {
  if (!hasProgram(app)) throw { kind: 'invalid', message: `${app.name} has no program` }
  return { app: app.id, kind: app.type, file, question: JSON.stringify({ ...(data && typeof data === 'object' ? data : {}), do: name }) }
}
