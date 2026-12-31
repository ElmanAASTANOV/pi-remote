/** The live side of Flue, the small web server in front of the apps: its settings, what it does right now, adding and removing it. */
import { create } from 'zustand'
import { list, LOCALE, say, sentences } from './language'
import { newUpload } from './actions'
import { backend, newWatch, toSshError, type FlueState, type HomeTrust } from './backend'
import { chooseHere } from './choose'
import { askToRemoveApp, guard, refused } from './guard'
import { hasFirewall, loadFirewall, setPorts as setDoors, useFirewall } from './firewall'
import { goToPage } from './manager'
import { useMonitor } from './monitor'
import { addPaces, addReading, addressOf, alone, countsFor, isHomeName, opensNothing, balanceOf, dropSite, leadTo, setSite, dropApp, FLUE, portsOf, setPorts, urlOf, WEBSITES, waysTo, type FlueCertificate, type FlueKey, type FlueLook, type FlueSettings, type FlueSite, type FlueStatus, type FlueWay, type Pages, type Paces, type Reading } from './probe/flue'
import { doorsIn, placesOf, type Firewall } from './probe/firewall'
import { daysLeft } from './probe/https'
import { copyPorts, idFor, titleOf, type Service, type ServiceConfig } from './probe/services'
import { callStoker, configFor, goTo, installStoker, useServices, webHost } from './services'
import { bring, hold, knowApp, programGone, updateOf } from './shop'
import { ask, askForAdmin, onDevice, tell, useApp, type Upload } from './store'

const TRY_AGAIN = 4000

interface State {
  /** Null until the device told. */
  flue: FlueState | null
  /** Null while nobody read them. */
  settings: FlueSettings | null
  /** Tells Flue which settings a change was made to. */
  was: string
  /** Only root may read the settings, and the device wants the password for that. */
  locked: boolean
  status: FlueStatus | null
  readAt: number
  paces: Paces
  /** The copies in the last few readings. */
  readings: Reading[]
  certificates: FlueCertificate[]
  /** Whether this computer trusts the certificates Flue makes. Null while nobody knows. */
  trust: HomeTrust | null
  /** Folders of websites on the device, with or without an address. */
  websites: string[]
  /** Of those, the ones whose files stayed in another folder of the device, and which. */
  links: Record<string, string>
  keys: FlueKey[]
  doing: { what: 'install' | 'remove'; step: string } | null
  problem: string | null
  /** A change of the settings is on its way. */
  saving: boolean
  /** The address whose settings are open, over whatever page is there. */
  sheet: SiteAsk | null
}
/** An address to change, or a new one with what is known of it already. */
export interface SiteAsk {
  host: string | null
  app?: string
  /** It shall show a website, maybe with these files of this computer. */
  website?: boolean
  paths?: string[]
  name?: string
  /** Or one that is on the device already. */
  folder?: string
}
const NOTHING: State = { flue: null, settings: null, was: '', locked: false, status: null, readAt: 0, paces: {}, readings: [], certificates: [], trust: null, websites: [], links: {}, keys: [], doing: null, problem: null, saving: false, sheet: null }
export const useFlue = create<State>(() => NOTHING)
const { getState: get, setState: set } = useFlue
const here = () => useApp.getState().device
const admin = () => (useApp.getState().info?.user === 'root' ? null : 'root')

export const knowsFlue = () => !!backend.flueState
export const hasFlue = () => !!get().flue?.version

useApp.subscribe((now, before) => {
  if (now.device?.id === before.device?.id) return
  leaveFlue()
  home = null
  set(NOTHING)
})

const reason = (e: unknown) => `${toSshError(e).message.replace(/\.$/, '')}.`
const flue = (args: string[], input = '') => onDevice(admin(), (on) => backend.flueCall!(on, args, input))

/** Settings younger than this do not need to be read again. A change notices by itself if somebody else made one. */
const FRESH = 5 * 60_000
let lookedAt = 0
function takeIn({ now, certificates, keys }: FlueLook) {
  lookedAt = Date.now()
  set({ settings: now.settings, was: now.was, certificates, keys, locked: false })
}
/** Changes something as root, and reads all anew with the same request. Gives back what Flue said. */
async function tellFlue(args: string[], input = ''): Promise<string> {
  const device = here()
  const text = (await flue(['and-look', ...args], input)).trimEnd()
  const end = text.lastIndexOf('\n')
  if (here() === device) takeIn(JSON.parse(text.slice(end + 1)) as FlueLook)
  return text.slice(0, end).trim()
}

/** Reads the settings, certificates and keys. Without `asking` it stays quiet if that takes a password, and content with what it read a short while ago. Says if they are there. */
export async function loadFlue(asking = false): Promise<boolean> {
  const device = here()
  if (!device || !knowsFlue()) return false
  if (!asking && get().settings && Date.now() - lookedAt < FRESH) return true
  try {
    const state = await backend.flueState!(device.id)
    if (here() !== device) return false
    set({ flue: state, problem: null })
    if (!state.version) {
      set({ settings: null, status: null, locked: false })
      return false
    }
    const look = JSON.parse(await (asking ? flue(['look']) : backend.flueCall!({ id: device.id, as: admin() }, ['look'], ''))) as FlueLook
    if (here() !== device) return false
    takeIn(look)
    return true
  } catch (e) {
    if (here() !== device) return false
    couldNot(e)
    return false
  }
}
function couldNot(e: unknown) {
  const { kind, message } = toSshError(e)
  if (kind === 'needsPassword' || kind === 'wrongPassword' || kind === 'noAdmin') set({ locked: true })
  else if (kind !== 'stopped') set({ problem: message })
}

/** The folders with websites, which nobody needs a password to see. */
export async function loadExtras() {
  const device = here()
  if (!get().settings) return
  try {
    const websites = await backend.flueWebsites!(device!.id)
    if (here() === device) set({ websites: websites.map((w) => w.folder), links: Object.fromEntries(websites.flatMap((w) => (w.from ? [[w.folder, w.from]] : []))) })
  } catch (e) {
    if (here() === device && toSshError(e).kind !== 'stopped') set({ problem: toSshError(e).message })
  }
}

let watching: number | null = null
/** The app offers an update once per visit. After that, the buttons do. */
let retry: ReturnType<typeof setTimeout> | undefined

/** Follows what Flue does, until leaveFlue. The same request brings the settings first. */
export async function openFlue() {
  leaveFlue()
  const device = here()
  if (!device || !knowsFlue()) return
  const mine = (watching = newWatch())
  try {
    const state = await backend.flueState!(device.id)
    if (watching !== mine) return
    set({ flue: state, problem: null })
    if (!state.version) return set({ settings: null, status: null, locked: false })
    await backend.flueWatch!({ id: device.id, as: admin() }, mine, useMonitor.getState().every, (status) => {
      if (watching !== mine) return
      if ('now' in status) {
        takeIn(status)
        return void loadExtras()
      }
      const at = Date.now()
      set((s) => ({ status, readAt: at, problem: null, paces: addPaces(s.paces, s.status && { status: s.status, at: s.readAt }, status, at), readings: addReading(s.readings, status.targets, at) }))
    })
  } catch (e) {
    if (watching !== mine) return
    set({ status: null })
    couldNot(e)
    if (!get().locked) retry = setTimeout(() => watching === mine && void openFlue(), TRY_AGAIN)
  }
}

export function leaveFlue() {
  clearTimeout(retry)
  if (watching !== null) backend.stopWatch(watching)
  watching = null
}

/** Changes the settings and lets Flue use them at once. `change` gives a text if it can't be. Gives back what went wrong, or null. */
export async function saveFlue(change: (f: FlueSettings) => FlueSettings | string): Promise<string | null> {
  const device = here()
  if (!get().settings && !(await loadFlue(true))) return get().locked ? say('flue.flueChangesSettingsOnly') : (get().problem ?? say('flue.flueDoesNotAnswer'))
  set({ saving: true })
  try {
    // Somebody may have changed the file by hand meanwhile. Then the change goes on top of that.
    for (let once = true; ; once = false) {
      const { settings, was } = get()
      const next = change(settings!)
      if (typeof next === 'string') return next
      if (JSON.stringify(next) === JSON.stringify(settings)) return null
      try {
        const saved = JSON.parse(await tellFlue(['save'], JSON.stringify({ settings: next, was }))) as { restart: boolean }
        if (here() !== device) return null
        if (saved.restart) await callStoker({ do: 'restart', name: FLUE }, true)
        void loadExtras()
        return null
      } catch (e) {
        if (!once || !toSshError(e).message.startsWith('Somebody else')) throw e
        await loadFlue(true)
      }
    }
  } catch (e) {
    return reason(e)
  } finally {
    set({ saving: false })
  }
}

/** The same for a click. Says what went wrong at the bottom of the window. */
export async function changeFlue(change: (f: FlueSettings) => FlueSettings | string, done?: string): Promise<boolean> {
  const before = get().settings
  const wrong = await saveFlue(change)
  if (wrong) tell({ bad: true, text: wrong })
  else {
    if (done) tell({ text: done })
    void offerDoors(before)
  }
  return !wrong
}

/** Asks to open ports that Flue needs since a change. The firewall drops visitors without a word, so their browsers wait and nobody knows why. */
export async function offerDoors(before: FlueSettings | null) {
  const device = here()
  const f = get().settings
  if (!f || !hasFirewall()) return
  const had = before ? frontOf(before) : []
  const fresh = frontOf(f).filter((p) => !had.includes(p))
  if (!fresh.length) return
  await loadFirewall()
  const wall = useFirewall.getState().firewall
  const { shut } = gapsIn(wall, f, [], fresh)
  if (!wall || !shut.length || here() !== device || useApp.getState().question) return
  const open = placesOf(wall).filter((p) => p !== 'internet')
  ask({
    title: say('flue.openFirewall', { n: shut.length, ports: list(shut) }),
    text: sentences(shut.includes(f.https) && say('flue.portForHttps'), say(wall.tailscale ? 'flue.firewallBlocksTailscale' : 'flue.firewallBlocksHome')),
    answers: [{ label: say('flue.notNow') }, { label: say('flue.openHome'), run: () => void setDoors(shut.map((port) => ({ port, open }))) }],
  })
}

// ---- addresses and websites ----

/** Opens the settings of an address wherever you are. Without Flue, its page tells what it is good for. */
export async function openSite(asked: SiteAsk) {
  if (!hasFlue()) return goToPage('web')
  if (!get().settings && !(await loadFlue(true))) return
  if (asked.host !== null && !get().settings!.site?.some((s) => s.host === asked.host)) return
  void loadExtras()
  set({ sheet: asked })
}
export const closeSite = () => set({ sheet: null })
/** Sets a new app up in My apps. It gets the address there. A form that is open already stays as it is. */
export function newApp(host?: string) {
  closeSite()
  goToPage('apps')
  if (useServices.getState().place.at !== 'new') goTo({ at: 'new', host })
}

/** What an address can open: each app, with the port visitors get to. Copies count as one. */
export const leadsOf = (apps: Service[]) => apps.flatMap((s) => ((s.copies?.length ?? 0) > 1 ? [{ id: `${s.name}:${s.ports[0]}`, s, port: s.ports[0]!, ports: copyPorts(s) }] : s.ports.map((port) => ({ id: `${s.name}:${port}`, s, port, ports: [port] }))))
export type AppLead = ReturnType<typeof leadsOf>[number]

/** How people call an address. The one for all names has the name of the device. */
export const nameOf = (host: string) => (host === '*' ? webHost() : host)

const last = (folder: string) => folder.slice(folder.lastIndexOf('/') + 1)

/** What an address opens now, and what becomes of it once the address leads somewhere else. */
export function leftBehind(f: FlueSettings, site: FlueSite, apps: Service[]): { name: string; text: string } | null {
  if (site.files) {
    const kept = f.site?.some((s) => s.host !== site.host && s.files === site.files)
    return { name: last(site.files), text: kept ? say('flue.websiteKeepsOtherAddress', { files: last(site.files) }) : say('flue.websiteGoesOfflineAs', { files: last(site.files) }) }
  }
  const to = site.route?.find((r) => r.path === '/')?.to ?? []
  const app = apps.find((s) => copyPorts(s).some((p) => to.includes(addressOf(p))))
  if (!app) return null
  const kept = waysTo(f, copyPorts(app)).some((w) => w.at === 'port' || w.site.host !== site.host)
  return { name: titleOf(app), text: say(kept ? 'flue.keepsRunningOther' : 'flue.keepsRunningNone', { name: titleOf(app) }) }
}

/** An arrow was pulled to something else: "app:" and a name, or "web:" and a folder. `at` is a host, or ":" and a port. */
export function askToMove(at: string, target: string) {
  const f = get().settings
  if (!f) return
  const apps = services().filter((s) => s.name !== FLUE)
  const lead = leadsOf(apps).find((x) => target === `app:${x.s.name}`)
  const folder = target.startsWith('web:') ? target.slice(4) : null
  if (!lead && !folder) return
  const goal = lead ? titleOf(lead.s) : last(folder!)
  const move = (text: string, name: string, change: (now: FlueSettings) => FlueSettings | string, back: (now: FlueSettings) => FlueSettings | string) => ask({
    title: say('flue.letOpen', { name, goal }), text,
    answers: [{ label: say('flue.cancel') }, { label: say('flue.moveIt'), run: () => void changeFlue(change).then((done) => done && tell({ text: say('flue.opensNow', { name, goal }), action: { label: say('flue.undo'), run: () => void changeFlue(back) } })) }],
  })
  const site = f.site?.find((s) => s.host === at)
  if (site) {
    const free = opensNothing(site)
    const keyed = !!folder && site.route?.some((r) => r.path === '/' && r.api_key)
    const single = !!f.site?.some((s) => s.files === folder && s.single_page)
    const next = (s: FlueSite) => leadTo(s, lead ? { app: lead.s.name, ports: lead.ports, balance: balanceOf(f, lead.ports) } : { folder: folder!, single })
    const text = [leftBehind(f, site, apps)?.text, keyed && say('flue.websiteAsksNoKey')].filter(Boolean).join(' ')
    const change = (now: FlueSettings) => {
      const s = now.site?.find((x) => x.host === at)
      return s ? setSite(now, at, next(s)) : say('flue.somebodyTookAddressAway')
    }
    const back = (now: FlueSettings) => setSite(now, at, site)
    // Nothing loses this address, so there is nothing to ask.
    if (free) return void changeFlue(change).then((done) => done && tell({ text: say('flue.opensNow2', { at: nameOf(at), goal }), action: { label: say('flue.undo'), run: () => void changeFlue(back) } }))
    return move(text || say('flue.visitorsSeeFromNext'), nameOf(at), change, back)
  }
  const forward = f.forward?.find((x) => `:${x.port}` === at)
  if (!forward || !lead) return
  const swap = (x: typeof forward) => (now: FlueSettings) => ({ ...now, forward: now.forward?.map((o) => (o.port === forward.port ? x : o)) })
  const balance = balanceOf(f, lead.ports)
  const { port } = forward
  const now = apps.find((s) => s.name === forward.app)?.title ?? forward.app
  move(now ? say('flue.keepsRunningPort', { name: now, port }) : say('flue.appKeepsRunningPort', { port }), say('flue.port', { port }),
    swap({ port: forward.port, app: lead.s.name, to: lead.ports.map(addressOf), ...(lead.ports.length > 1 && balance !== 'turns' && { balance }) }), swap(forward))
}

/** The address stays, and what it opened does too. Only the arrow between them goes. */
export function askToDisconnect(site: FlueSite) {
  const f = get().settings
  if (!f) return
  const root = site.route?.find((r) => r.path === '/')
  const left = leftBehind(f, site, services())
  ask({
    title: left ? say('flue.disconnectSiteFrom', { host: nameOf(site.host), name: left.name }) : say('flue.disconnectSite', { host: nameOf(site.host) }),
    text: [left?.text, root && (root.api_key || root.requests_per_minute || root.max_body_mb) && say('flue.keyLimitsAddressGo'), say('flue.addressStaysReadySomething')].filter(Boolean).join(' '),
    answers: [{ label: say('flue.cancel') }, { label: say('flue.disconnect'), run: () => void changeFlue((now) => setSite(now, site.host, alone(site))).then((done) => done && tell({ text: say('flue.opensNothingNow', { host: nameOf(site.host) }), action: { label: say('flue.undo'), run: () => void changeFlue((now) => setSite(now, site.host, site)) } })) }],
  })
}

export const askToDropSite = (site: FlueSite, done?: () => void) => ask({
  title: say('flue.takeAway', { host: nameOf(site.host) }),
  text: opensNothing(site) ? say('flue.nothingConnectedCanMake') : site.files ? say('flue.nobodySeesWebsiteThere') : say('flue.nobodyReachesAppThere'),
  answers: [{ label: say('flue.cancel') }, { label: say('flue.takeAway2'), run: () => void changeFlue((f) => dropSite(f, site.host)).then((gone) => gone && done?.()) }],
})

export const askToDropPort = (port: number) => ask({
  title: say('flue.takePortAway', { port }), text: say('flue.nobodyReachesAppThere'),
  answers: [{ label: say('flue.cancel') }, { label: say('flue.takeAway2'), run: () => void changeFlue((f) => ({ ...f, forward: f.forward?.filter((x) => x.port !== port) })) }],
})

/** A website that is offline goes to the Trash of root. */
export const askToTrashWebsite = (folder: string) => ask({
  title: say('flue.moveWebsiteTrash', { value: folder.slice(folder.lastIndexOf('/') + 1) }),
  text: get().links[folder] ? say('flue.filesStay', { links: get().links[folder] }) : say('flue.offlineAlreadyCanPut'),
  answers: [{ label: say('flue.cancel') }, { label: say('flue.moveTrash'), run: () => void onDevice(admin(), (on) => backend.trash(on, WEBSITES, [folder.slice(WEBSITES.length + 1)])).then(({ failed }) => { if (failed[0]) tell({ bad: true, text: say('flue.websiteCouldNotGo') }); return loadExtras() }, (e) => refused(e)) }],
})

/** Lets the user choose a website on this computer, and then opens its address. */
export const chooseWebsite = (use: (paths: string[]) => void) =>
  chooseHere(say('flue.websiteFolderWithIndex'), async (paths) => { if (paths.length) use(paths) })

/** Sends a website. Gives back its folder on the device, or null if somebody stopped it. */
export async function publish(pages: Pages, name: string, fresh: boolean, onPart: (part: number) => void): Promise<string | null> {
  const id = newUpload()
  const as = admin()
  // It shows on the sheet, so it is not `shown`. Being in this list keeps the app from quitting in the middle.
  const upload: Upload = { id, kind: 'upload', title: name, folder: WEBSITES, as, sent: 0, total: 0, state: 'running', shown: false, message: null, retry: null }
  useApp.setState((s) => ({ uploads: [...s.uploads, upload] }))
  try {
    return await onDevice(as, (on) => backend.fluePublish!(on, { upload: id, paths: pages.paths, name, fresh }, (sent, total) => onPart(total ? sent / total : 0)))
  } catch (e) {
    if (toSshError(e).kind === 'stopped') return null
    throw e
  } finally {
    useApp.setState((s) => ({ uploads: s.uploads.filter((u) => u.id !== id) }))
  }
}

/** What Flue can do with a folder of the device. */
export const lookOnPi = (path: string) => onDevice(admin(), (on) => backend.flueFolder!(on, path))
/** Makes a website of it, and gives back its place among the websites. */
export const adopt = (path: string, copy: boolean) => onDevice(admin(), (on) => backend.flueAdopt!(on, path, copy))

/** Why Flue can't show a folder of the device, or null. */
export async function folderTrouble(path: string): Promise<string | null> {
  if (!path.startsWith('/')) return say('flue.fillWholePathFolder')
  const is = await lookOnPi(path)
  if (is === 'missing') return say('flue.thereNoFolderDevice', { path })
  if (is === 'bare') return say('flue.thereNoIndexHtml', { path })
  return is === 'closed' ? say('flue.flueMayNotLook', { path }) : null
}

// ---- adding and removing ----

const services = () => useServices.getState().list?.services ?? []
const step = (what: 'install' | 'remove', text: string) => set({ doing: { what, step: text }, problem: null })

/** Puts Flue on the device, together with Stoker if that is missing, and moves the ports over that Stoker passes on. */
export async function addFlue(http = 80, https = 443, show = true): Promise<void> {
  if (get().doing) return
  step('install', say('flue.lookingDevice'))
  const wait = hold('flue', say('flue.waitsStoker'), 'stoker')
  try {
    // Nobody may have opened the services yet. Setting Stoker up once more would start all apps again.
    const stoker = useServices.getState().stoker ?? (await backend.stokerState(here()!.id))
    if (!stoker?.version || !stoker.running || updateOf('stoker')) {
      step('install', stoker?.version ? say('flue.updatingStoker') : say('flue.addingStoker'))
      if (!(await installStoker())) return set({ doing: null, problem: wait.stopped ? null : (useServices.getState().problem ?? say('flue.flueNeedsStokerWhich')) })
    }
    const before = ((await callStoker<{ services: Service[] }>({ do: 'list' })).services).filter((s) => s.forward.length > 0)
    // An app that has port 443 as a whole keeps it.
    const safe = before.some((s) => s.forward.some((f) => f.from === https)) ? 8443 : https
    const moves: ServiceConfig[] = []
    for (const s of before) moves.push(await callStoker<ServiceConfig>({ do: 'get', name: s.name }, !s.mine))
    step('install', say('flue.sendingFlue'))
    const { id } = here()!
    await knowApp('flue')
    if (wait.stopped) throw { kind: 'stopped', message: say('flue.youStoppedIt') }
    await bring('flue', { http, https: safe, moves })
    set({ flue: await backend.flueState!(id) })
    const answers = await loadFlue(true)
    const lost: string[] = []
    for (const [i, s] of before.entries()) {
      step('install', say('flue.movingPorts', { titleOf: titleOf(s) }))
      if (!answers || !(await takeOver(s, moves[i]!))) lost.push(titleOf(s))
    }
    if (!answers) throw { kind: 'other', message: get().problem ?? say('flue.flueDoesNotAnswer') }
    set({ doing: null })
    if (watching !== null) void openFlue() // a page that waited for Flue
    if (show) goToPage('web')
    tell(lost.length ? { bad: true, text: say('flue.flueDeviceStokerStill', { names: list(lost) }) } : { text: show ? say('flue.flueDeviceGiveApp') : say('flue.flueDevice') })
  } catch (e) {
    const { kind, message } = toSshError(e)
    set({ doing: null })
    const port = kind === 'exists' && Number(/\bport (\d+)/i.exec(message)?.[1])
    if (port) {
      const by = await holderOf(port)
      const other = http === 80 ? { label: say('flue.use80808443'), run: () => void addFlue(8080, 8443, show) } : null
      ask({
        title: by ? say('flue.usesPort', { title: by.title, port }) : `${message}.`,
        text: [
          port === 80 ? say('flue.usualPortWebPages') : say('flue.onlyOneProgramCan'),
          by && say('flue.ifStopFlueTakes', { title: by.title }),
          other && (by ? say('flue.canTakeOther', { title: by.title }) : say('flue.canTakeInstead')),
        ].filter(Boolean).join(' '),
        answers: [{ label: say('flue.cancel') }, ...(by ? [{ label: say('flue.stop', { title: by.title }), is: 'harm' as const, run: () => void makeRoom(by, port, () => addFlue(http, https, show)) }] : []), ...(other ? [other] : [])],
      })
    } else if (kind !== 'stopped') set({ problem: message })
  } finally {
    wait.end()
  }
}

/** Who has a port that Flue needs. Null if it is nothing that the app may stop, such as SSH. */
interface Holder { title: string; /** How the device names it. */ says: string; app: Service | null; unit: boolean }

async function holderOf(port: number): Promise<Holder | null> {
  try {
    const says = (await onDevice(admin(), (on) => backend.tool(on, 'port-holder', ['who', String(port), '']))).trim()
    const [kind, ...rest] = says.split(' ')
    if (kind === 'app') {
      const { services } = await callStoker<{ services: Service[] }>({ do: 'list' })
      const app = services.find((s) => [s.pid, ...(s.copies ?? []).map((c) => c.pid)].some((p) => p && rest.includes(String(p))))
      return app ? { title: titleOf(app), says, app, unit: false } : null
    }
    return kind === 'unit' || kind === 'program' ? { title: rest.join(' ').replace(/\.service$/, ''), says, app: null, unit: kind === 'unit' } : null
  } catch {
    return null
  }
}

/** Stops what has the port, and keeps it from taking the port again with the next start of the device. */
async function makeRoom({ title, says, app, unit }: Holder, port: number, then: () => Promise<void>) {
  if (!(await guard({
    title: say('flue.stop2', { title }),
    button: say('flue.stopIt'),
    points: [
      say('flue.nobodyReachesUntilStart', { title }),
      app ? say('flue.alsoNoLongerStarts') : unit ? say('flue.alsoNoLongerStartsWith') : say('flue.getsTimeSaveWork'),
      app ? say('flue.useTogetherWithFlue', { port }) : say('flue.flueThenTakesPort', { port }),
    ],
  }))) return
  step('install', say('flue.stopping', { title }))
  try {
    if (app) {
      const config = await callStoker<ServiceConfig>({ do: 'get', name: app.name }, !app.mine)
      await callStoker({ do: 'stop', name: app.name }, !app.mine)
      if (config.autostart) await callStoker({ do: 'save', config: { ...config, autostart: false } }, !app.mine)
    } else await onDevice(admin(), (on) => backend.tool(on, 'port-holder', ['stop', String(port), says]))
  } catch (e) {
    const { kind, message } = toSshError(e)
    return set({ doing: null, problem: kind === 'stopped' ? null : message })
  }
  set({ doing: null })
  await then()
}

/** Stoker has let go of the ports of an app, and Flue takes them. If Flue can't, Stoker gets them back. */
async function takeOver(s: Service, config: ServiceConfig): Promise<boolean> {
  const own = copyPorts(s)
  const wrong = await saveFlue((f) => setPorts(f, s.name, own, config.forward ?? [], (to) => (s.ports.length === 1 ? own : [to]), 'turns'))
  if (wrong) await callStoker({ do: 'save', config }, true).catch(() => {}) // the other apps still need their ports
  return !wrong
}

export async function updateFlue() {
  if (get().doing) return
  const followed = watching !== null
  step('install', say('flue.updatingFlue'))
  try {
    const { id } = here()!
    await bring('flue', { http: 80, https: 443, moves: [] })
    const state = await backend.flueState!(id)
    set({ flue: state, doing: null })
    tell({ text: say('flue.flueUpDate', { version: state.version }) })
  } catch (e) {
    set({ doing: null })
    refused(e, say('flue.couldNotUpdateFlue'))
  }
  void (followed ? openFlue() : loadFlue())
}

/** The ports where visitors come to Flue. */
function frontOf(f: FlueSettings): number[] {
  const sites = f.site ?? []
  return [...(sites.length ? [f.http] : []), ...(sites.some((s) => s.certificate) ? [f.https] : []), ...(f.forward ?? []).map((x) => x.port)].filter(Boolean)
}

/** What the firewall should do about Flue: let visitors in at the front, and nobody past it. With `only`, it looks just at those ports. */
export function gapsIn(wall: Firewall | null, f: FlueSettings, apps: Service[], only?: number[]): { shut: number[]; past: number[] } {
  if (!wall?.on) return { shut: [], past: [] }
  const front = frontOf(f).filter((p) => !only || only.includes(p))
  const doors = doorsIn(wall)
  return {
    shut: front.filter((p) => doors.some((d) => d.port === p && d.open.length === 0)),
    past: only ? [] : apps.flatMap(copyPorts).filter((p) => !front.includes(p) && waysTo(f, [p]).length > 0 && doors.some((d) => d.port === p && d.open.length > 0)),
  }
}

/** Apps that visitors reach only through Flue, as the firewall keeps them away from the port behind it. */
async function closedBehind(f: FlueSettings) {
  await loadFirewall()
  const wall = useFirewall.getState().firewall
  if (!wall?.on) return []
  const doors = doorsIn(wall)
  return services().flatMap((s) => {
    const ports = copyPorts(s)
    const door = doors.find((d) => d.port === ports[0])
    return door?.open.length === 0 && waysTo(f, ports).length > 0 && portsOf(f, ports).length === 0 ? [{ port: door.port, title: titleOf(s), open: doors.find((d) => d.port === f.http)?.open ?? wall.fresh.in }] : []
  })
}

function offerToOpen(closed: Awaited<ReturnType<typeof closedBehind>>) {
  ask({
    title: say('flue.openAgain', { n: closed.length, ports: closed.length === 1 ? closed[0]!.port : list(closed.map((c) => say('flue.port', { port: c.port }))) }),
    text: say('flue.hadOnlyAddresses', { n: closed.length, names: list(closed.map((c) => c.title)) }),
    answers: [{ label: say('flue.leaveClosed') }, { label: say('flue.open'), run: () => void setDoors(closed.map(({ port, open }) => ({ port, open }))) }],
  })
}

export async function askToRemoveFlue() {
  if (!get().settings && !(await loadFlue(true))) return
  const f = get().settings!
  const host = webHost()
  const back = services().map((s) => ({ s, forward: portsOf(f, copyPorts(s)) })).filter((x) => x.forward.length > 0)
  const fronts = back.flatMap((x) => x.forward.map((p) => String(p.from)))
  const gone = (f.site ?? []).filter((s) => s.host !== '*').map((s) => urlOf(f, s, host))
  const many = services().filter((s) => (s.copies?.length ?? 0) > 1)
  const points = [
    ...(gone.length ? [say('flue.stopWorking', { n: gone.length, names: list(gone.length > 3 ? [...gone.slice(0, 2), say('flue.more', { n: gone.length - 2 })] : gone) })] : []),
    ...(back.length ? [say('flue.portStillLeads', { n: fronts.length, ports: list(fronts), names: list(back.map((x) => titleOf(x.s))) })] : []),
    ...(many.length ? [say('flue.onlyFirstCopyGets', { names: list(many.map(titleOf)) })] : []),
    say('flue.appsKeepRunning'),
  ]
  const go = async (everything: boolean) => {
    leaveFlue()
    step('remove', say('flue.removingFlue'))
    try {
      const closed = await closedBehind(f)
      await onDevice(admin(), (on) => backend.flueUninstall!(on, everything))
      const lost: string[] = []
      for (const { s, forward } of back) {
        const config = await configFor(s)
        await callStoker({ do: 'save', config: { ...config, forward } }, true).catch(() => lost.push(titleOf(s)))
      }
      const old = get().flue!
      home = null
      programGone('flue')
      set({ ...NOTHING, flue: { ...old, version: null, kept: !everything } })
      tell(lost.length ? { bad: true, text: say('flue.flueGoneButStoker', { names: list(lost) }) } : { text: say('flue.flueGoneFromDevice') })
      if (closed.length) offerToOpen(closed)
    } catch (e) {
      set({ doing: null })
      refused(e, say('flue.couldNotRemoveFlue'))
    }
    void openFlue()
  }
  askToRemoveApp('Flue', sentences(...points, say('flue.settingsCertificatesStaySo')), go, [...points, say('flue.settingsCertificatesApiKeys')])
}

// ---- for the pages of the apps ----

/** One address where visitors reach an app. */
export interface Address {
  key: string
  url: string
  /** The port of the app itself, if visitors use another one. */
  inside: number | null
  /** The port that visitors use on the device. */
  port: number
  way: FlueWay | null
}

/** The settings, or while they are locked what everybody may know of them. */
export const useKnown = () => useFlue((s) => s.settings ?? s.flue?.addresses ?? null)

/** All addresses of an app: those Flue gives it, and its own ports where nothing stands in front. */
export function addressesOf(s: Service, f: FlueSettings | null, plain: (port: number) => string): Address[] {
  const ports = copyPorts(s)
  const ways = f ? waysTo(f, ports) : []
  const inner = (to: string[]) => Number(to[0]!.slice(to[0]!.lastIndexOf(':') + 1))
  const through = ways.map((way): Address => {
    if (way.at === 'port') return { key: `port-${way.forward.port}`, url: plain(way.forward.port), inside: inner(way.forward.to), port: way.forward.port, way }
    const port = way.site.certificate && f!.https ? f!.https : f!.http
    return { key: `site-${way.site.host}${way.route.path}`, url: urlOf(f!, way.site, webHost(), way.route.path), inside: inner(way.route.to), port, way }
  })
  const behind = new Set([...through.map((a) => a.inside), ...s.forward.map((x) => x.to)])
  return [
    ...through,
    ...s.forward.map((x) => ({ key: `forward-${x.from}`, url: plain(x.from), inside: x.to, port: x.from, way: null })),
    ...s.ports.filter((p) => !behind.has(p)).map((port) => ({ key: `own-${port}`, url: plain(port), inside: null, port, way: null })),
  ]
}

/** After an app is gone, nothing should lead to it any more. */
export async function forgetApp(ports: number[]) {
  if (!hasFlue() || ports.length === 0) return
  if (get().settings && waysTo(get().settings!, ports).length === 0) return
  await changeFlue((f) => dropApp(f, ports))
}

// ---- keys and certificates ----

/** Makes a key and gives it back. Nobody can read it a second time. */
export async function addKey(name: string): Promise<{ key: string } | { wrong: string }> {
  try {
    const key = await tellFlue(['key', 'add', name])
    return { key }
  } catch (e) {
    return { wrong: reason(e) }
  }
}

export function askToRemoveKey(name: string) {
  ask({
    title: say('flue.takeKeyAway', { name }),
    text: say('flue.whoeverUsesGetsNo'),
    answers: [{ label: say('flue.cancel') }, { label: say('flue.takeAway2'), run: () => void tellFlue(['key', 'remove', name]).catch((e) => refused(e)) }],
  })
}

/** The certificate that vouches for all others Flue makes. It stays the same for as long as Flue has its folder. */
let home: { of: string; text: string } | null = null
async function homeCertificate(): Promise<string> {
  const of = here()!.id
  if (home?.of !== of) home = { of, text: await flue(['home-certificate']) }
  return home.text
}

export async function loadTrust() {
  const device = here()
  try {
    const trust = await backend.homeTrust!(await homeCertificate())
    if (here() === device) set({ trust })
  } catch (e) {
    if (here() === device && toSshError(e).kind !== 'stopped') set({ problem: toSshError(e).message })
  }
}

/** The system asks for a yes or a password itself, and somebody may say no there. */
export async function trustHere(on: boolean) {
  const device = here()
  try {
    const trust = await backend.setHomeTrust!(await homeCertificate(), on)
    if (here() !== device) return
    set({ trust })
    if (trust === (on ? 'yes' : 'no')) tell({ text: on ? say('flue.trustsNowRestartBrowser', { host: useApp.getState().info!.host }) : say('flue.doesNotTrustAny') })
  } catch (e) {
    refused(e)
  }
}

export const askToStopTrust = () => ask({
  title: say('flue.stopTrusting', { host: useApp.getState().info!.host }),
  text: say('flue.thenBrowserWarnsAgain'),
  answers: [{ label: say('flue.cancel') }, { label: say('flue.stopTrusting2'), is: 'harm', run: () => void trustHere(false) }],
})

export const SOON = 30
export const dayOf = (at: number) => new Date(at).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' })

/** What the pages about certificates tell of one address. `now` is the clock of the device. */
export function lockOf(f: FlueSettings, site: FlueSite, certificates: FlueCertificate[], apps: Service[], now: number) {
  const to = site.route?.find((r) => r.path === '/')?.to ?? []
  const app = apps.find((s) => s.name !== FLUE && copyPorts(s).some((p) => to.includes(addressOf(p))))
  const on = !!site.certificate && f.https > 0
  const cert = certificates.find((c) => (site.certificate === 'home' ? c.home && c.hosts.includes(site.host) : !c.home && c.name === site.certificate))
  const left = cert && daysLeft({ until: cert.until * 1000 }, now)
  // It takes any name, and a certificate is for one.
  const every = site.host === '*'
  return {
    app, on, cert, every, home: isHomeName(site.host),
    opens: site.files ? last(site.files) : app ? titleOf(app) : opensNothing(site) ? say('flue.nothingYet') : to[0],
    late: on && !cert?.home && left !== undefined && left < SOON,
    /** One of yours that would do for it. */
    own: certificates.find((c) => !c.home && countsFor(c, site.host) && c.until * 1000 > now),
    says: every ? say('flue.opensByAnyName')
      : !on ? say('flue.othersNetworkCouldRead')
        : site.certificate === 'home' ? say('flue.renewsItself')
          : left === undefined ? say('flue.withCertificate') : left < 0 ? say('flue.certificateEnded', { until: dayOf(cert!.until * 1000) }) : say('flue.certificateLastsUntil', { until: dayOf(cert!.until * 1000) }),
  }
}

/** Turns https on or off for an address at home. `certificate` is one of yours, or "home" for one that Flue makes. */
export async function setLock(host: string, certificate: string | null) {
  const before = get().settings?.site?.find((s) => s.host === host)
  if (!before) return
  const put = (to: string | null | undefined) => (now: FlueSettings) => {
    const s = now.site?.find((x) => x.host === host)
    if (!s) return say('flue.somebodyTookAddressAway')
    const { certificate: _, ...rest } = s
    return setSite(now, host, { ...rest, ...(to && { certificate: to }) })
  }
  if (!(await changeFlue(put(certificate)))) return
  await loadExtras()
  tell({ text: certificate ? say('flue.opensWithHttpsNow', { host }) : say('flue.opensWithoutHttpsNow', { host }), action: { label: say('flue.undo'), run: () => void changeFlue(put(before.certificate)).then(loadExtras) } })
}

/** Where a phone at home finds the guide of Flue. By number, as some phones do not know names that end in .local. */
export function guideAt(): { code: string; text: string } | null {
  const f = get().settings
  if (!f?.http) return null
  const at = (host: string) => `http://${host}${f.http === 80 ? '' : `:${f.http}`}/.flue/trust`
  const number = useApp.getState().info?.network?.cards.find((c) => c.up && c.kind !== 'other' && c.ipv4.length)?.ipv4[0]
  return { code: at(number ?? webHost()), text: at(webHost()) }
}

/** Puts the certificate that vouches for all sites at home into Downloads. */
export async function saveHomeCertificate(): Promise<boolean> {
  try {
    const path = await backend.saveText(`${useApp.getState().info!.host}-home.crt`, await homeCertificate())
    tell({ text: say('flue.savedAsDownloads', { value: path.slice(path.lastIndexOf('/') + 1) }) })
    return true
  } catch (e) {
    refused(e)
    return false
  }
}

/** A certificate and its key, from one file or two. `wrong` says what is missing. */
export interface GivenCertificate { names: string[]; name: string; pem: string; wrong: string | null }
export async function readCertificate(files: File[]): Promise<GivenCertificate> {
  const names = files.map((x) => x.name)
  const name = idFor((names[0] ?? '').replace(/\.[^.]*$/, ''))
  if (files.some((x) => x.size > 200_000)) return { names, name, pem: '', wrong: say('flue.tooLargeCertificate') }
  const pem = (await Promise.all(files.map((x) => x.text()))).join('\n')
  const wrong = !pem.includes('-----BEGIN CERTIFICATE') ? say('flue.thereNoCertificateFlue') : !pem.includes('PRIVATE KEY-----') ? say('flue.keyMissingChooseBoth') : null
  return { names, name, pem, wrong }
}

export async function addCertificate(name: string, pem: string): Promise<string | null> {
  try {
    await tellFlue(['certificate', 'add', name], pem)
    return null
  } catch (e) {
    return reason(e)
  }
}

export function askToRemoveCertificate(name: string) {
  const uses = get().settings?.site?.filter((s) => s.certificate === name).map((s) => s.host) ?? []
  if (uses.length) return tell({ bad: true, text: say('flue.stillUses', { n: uses.length, names: list(uses) }) })
  ask({
    title: say('flue.removeCertificate', { name }),
    text: say('flue.keyGoesTooNeed'),
    answers: [{ label: say('flue.cancel') }, { label: say('flue.remove'), is: 'harm', run: () => void tellFlue(['certificate', 'remove', name]).catch((e) => refused(e)) }],
  })
}

/** Shows what root alone may see. */
/** From the click on, the pages say that they read. A small Pi takes seconds, and a button that stays would get more clicks. */
export const unlock = () => void askForAdmin().then((given) => {
  if (!given) return
  set({ locked: false, problem: null })
  void openFlue()
})
