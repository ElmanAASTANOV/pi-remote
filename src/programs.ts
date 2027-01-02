/** Apps from the Store that bring a program: asking it, running it as a service, and opening files with it. */
import { list, say } from './language'
import { addWork } from './actions'
import { give } from './appFiles'
import { hasProgram, opensFile, runsOnce, useThere, type StoreApp } from './apps'
import { backend, toSshError, type Asked, type Entry } from './backend'
import { opensAs } from './files'
import { hasFirewall, loadFirewall, setPorts, useFirewall } from './firewall'
import { addressesOf, loadFlue, openSite, useFlue } from './flue'
import { goToPage } from './manager'
import { doorsIn, placesOf } from './probe/firewall'
import { waysTo } from './probe/flue'
import { copyPorts, type Service, type ServiceList } from './probe/services'
import { callStoker, goTo, useServices, webAddress } from './services'
import { showInStore, useShop, versionThere, whyNot } from './shop'
import { ask, focusWindow, onDevice, openApp, useApp } from './store'
import { localName } from './system'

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
    title: say('programs.getOpen', { name: app.name, name2: e.name }),
    text: say('programs.textEditorCantShow', { name: app.name }),
    answers: [{ label: say('programs.openAsText'), run: () => openAsText(path, as) }, { label: say('programs.cancel') }, { label: say('programs.showStore'), run: () => showInStore(app.id) }],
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
      if (kind !== 'stopped') ask({ title: say('programs.didNotGet', { file, name: device.name }), text: message, answers: [{ label: say('word.ok') }] })
    }
  }
  ask({
    title: say('programs.copyTo', { file, name: device.name }),
    text: say('programs.opensFilesAreDevice', { name, home }),
    answers: [{ label: say('programs.cancel') }, { label: say('programs.copyOpen'), run: () => void go() }],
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

export interface ServiceState { running: boolean; problem: string | null; addresses: string[]; /** How often it runs and how often it should. Only for an app that can run several times. */ instances?: { up: number; all: number } }

async function serviceOf(app: StoreApp): Promise<Service> {
  const { services } = await callStoker<ServiceList>({ do: 'list' })
  const mine = services.find((s) => s.name === app.id)
  if (!mine) throw { kind: 'missing', message: say('programs.stokerDoesNotKnow', { name: app.name }) }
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
  const all = s.copies?.length ? s.copies : [s]
  const instances = runsOnce(s.dir, useThere.getState().apps) ? {} : { instances: { up: all.filter((c) => c.phase === 'running').length, all: all.length } }
  // While one of them starts again, the others go on.
  const running = all.some((c) => c.phase === 'running')
  return { running, problem: running || s.phase === 'stopped' ? null : (s.message ?? say('programs.endedWillBeTried')), addresses: addressesOf(s, await known(), webAddress).map((a) => a.url), ...instances }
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
  /** Opens its settings in Service Manager, at how often it runs. */
  instances(app: StoreApp) {
    goToPage('apps')
    goTo({ at: 'service', name: app.id, show: 'copies' })
    openApp('services')
  },
  /** Opens the page Web at its address, or at the form for a new one. Without Flue, its page in the Store tells what it is good for. */
  async address(app: StoreApp, phone: boolean) {
    if (!versionThere('flue')) return showInStore('flue')
    const list = await callStoker<ServiceList>({ do: 'list' })
    // The one that is there may be from before the app came.
    useServices.setState((s) => ({ list: s.list?.services.some((x) => x.name === app.id) ? s.list : list }))
    if (!phone) {
      goToPage('web')
      openApp('services')
    }
    if (!useFlue.getState().settings && !(await loadFlue(true))) return
    const [mine, f] = [list.services.find((s) => s.name === app.id), useFlue.getState().settings]
    // The one for all names is no address of its own.
    const sites = mine && f ? waysTo(f, copyPorts(mine)).flatMap((w) => (w.at === 'site' && w.site.host !== '*' ? [w.site.host] : [])) : []
    // With several, the page shows them all. A phone has only the form, and there the first one is the one that shows in the app.
    if (sites.length < 2 || phone) await openSite(sites.length ? { host: sites[0]! } : { host: null, app: app.id })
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
    title: say('programs.openPortFirewall', { ports: list(shut) }),
    text: say(wall.tailscale ? 'programs.keptAwayTailscale' : 'programs.keptAwayHome', { name: app.name }),
    answers: [{ label: say('programs.notNow') }, { label: say('programs.openHome'), run: () => void setPorts(shut.map((port) => ({ port, open: placesOf(wall).filter((p) => p !== 'internet') }))) }],
  })
}

/** What to run for a question of the window. */
export const askedOf = (app: StoreApp, name: string, data: unknown, file: string | null): Asked => {
  if (!hasProgram(app)) throw { kind: 'invalid', message: say('programs.hasNoProgram', { name: app.name }) }
  return { app: app.id, kind: app.type, file, question: JSON.stringify({ ...(data && typeof data === 'object' ? data : {}), do: name }) }
}
