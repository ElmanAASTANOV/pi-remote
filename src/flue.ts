/** The live side of Flue, the small web server in front of the apps: its settings, what it does right now, adding and removing it. */
import { create } from 'zustand'
import { newUpload } from './actions'
import { backend, newWatch, toSshError, type FlueState, type HomeTrust } from './backend'
import { chooseHere } from './choose'
import { guard, refused } from './guard'
import { hasFirewall, loadFirewall, setPorts as setDoors, useFirewall } from './firewall'
import { goToPage } from './manager'
import { useMonitor } from './monitor'
import { addPaces, addReading, addressOf, alone, countsFor, isHomeName, opensNothing, balanceOf, dropSite, leadTo, listed, setSite, dropApp, FLUE, portsOf, setPorts, urlOf, WEBSITES, waysTo, type FlueCertificate, type FlueKey, type FlueLook, type FlueSettings, type FlueSite, type FlueStatus, type FlueWay, type Pages, type Paces, type Reading } from './probe/flue'
import { doorsIn, placesOf, type Firewall } from './probe/firewall'
import { daysLeft } from './probe/https'
import { copyPorts, idFor, titleOf, type Service, type ServiceConfig } from './probe/services'
import { callStoker, configFor, goTo, installStoker, useServices, webHost } from './services'
import { COMPUTER } from './system'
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
  offered = false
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
    offerUpdate(state)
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
let offered = false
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
    offerUpdate(state)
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
  if (!get().settings && !(await loadFlue(true))) return get().locked ? 'Flue changes its settings only with your password.' : (get().problem ?? 'Flue does not answer.')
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
  const ports = `${shut.length === 1 ? 'port' : 'ports'} ${listed(shut.map(String))}`
  const open = placesOf(wall).filter((p) => p !== 'internet')
  ask({
    title: `Open ${ports} in the firewall?`,
    text: `${shut.includes(f.https) ? 'That is the port for https. ' : ''}The firewall blocks it now, so browsers wait and never get an answer. This lets in ${wall.tailscale ? 'your home network and Tailscale' : 'your home network'}, and not the internet.`,
    answers: [{ label: 'Not now' }, { label: 'Open for home', run: () => void setDoors(shut.map((port) => ({ port, open }))) }],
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
    return { name: last(site.files), text: kept ? `The website ${last(site.files)} keeps its other address.` : `The website ${last(site.files)} goes offline, as it has no other address. Its files stay on the Pi, and you can put it online again at any time.` }
  }
  const to = site.route?.find((r) => r.path === '/')?.to ?? []
  const app = apps.find((s) => copyPorts(s).some((p) => to.includes(addressOf(p))))
  if (!app) return null
  const kept = waysTo(f, copyPorts(app)).some((w) => w.at === 'port' || w.site.host !== site.host)
  return { name: titleOf(app), text: `${titleOf(app)} keeps running. ${kept ? 'It keeps its other address.' : 'It has no other address, so people need to know its port.'}` }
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
    title: `Let ${name} open ${goal}?`, text,
    answers: [{ label: 'Cancel' }, { label: 'Move it', run: () => void changeFlue(change).then((done) => done && tell({ text: `${name} opens ${goal} now.`, action: { label: 'Undo', run: () => void changeFlue(back) } })) }],
  })
  const site = f.site?.find((s) => s.host === at)
  if (site) {
    const free = opensNothing(site)
    const keyed = !!folder && site.route?.some((r) => r.path === '/' && r.api_key)
    const single = !!f.site?.some((s) => s.files === folder && s.single_page)
    const next = (s: FlueSite) => leadTo(s, lead ? { app: lead.s.name, ports: lead.ports, balance: balanceOf(f, lead.ports) } : { folder: folder!, single })
    const text = [leftBehind(f, site, apps)?.text, keyed && 'A website asks for no key, so everybody who opens the address sees it.'].filter(Boolean).join(' ')
    const change = (now: FlueSettings) => {
      const s = now.site?.find((x) => x.host === at)
      return s ? setSite(now, at, next(s)) : 'Somebody took this address away.'
    }
    const back = (now: FlueSettings) => setSite(now, at, site)
    // Nothing loses this address, so there is nothing to ask.
    if (free) return void changeFlue(change).then((done) => done && tell({ text: `${nameOf(at)} opens ${goal} now.`, action: { label: 'Undo', run: () => void changeFlue(back) } }))
    return move(text || 'Visitors see it from the next page on.', nameOf(at), change, back)
  }
  const forward = f.forward?.find((x) => `:${x.port}` === at)
  if (!forward || !lead) return
  const swap = (x: typeof forward) => (now: FlueSettings) => ({ ...now, forward: now.forward?.map((o) => (o.port === forward.port ? x : o)) })
  const balance = balanceOf(f, lead.ports)
  move(`${apps.find((s) => s.name === forward.app)?.title ?? forward.app ?? 'The app'} keeps running, but nobody reaches it at port ${forward.port} any more.`, `port ${forward.port}`,
    swap({ port: forward.port, app: lead.s.name, to: lead.ports.map(addressOf), ...(lead.ports.length > 1 && balance !== 'turns' && { balance }) }), swap(forward))
}

/** The address stays, and what it opened does too. Only the arrow between them goes. */
export function askToDisconnect(site: FlueSite) {
  const f = get().settings
  if (!f) return
  const root = site.route?.find((r) => r.path === '/')
  const left = leftBehind(f, site, services())
  ask({
    title: `Disconnect ${nameOf(site.host)}${left ? ` from ${left.name}` : ''}?`,
    text: [left?.text, root && (root.api_key || root.requests_per_minute || root.max_body_mb) && 'The key and the limits of this address go too.', 'The address stays, ready for something else.'].filter(Boolean).join(' '),
    answers: [{ label: 'Cancel' }, { label: 'Disconnect', run: () => void changeFlue((now) => setSite(now, site.host, alone(site))).then((done) => done && tell({ text: `${nameOf(site.host)} opens nothing now.`, action: { label: 'Undo', run: () => void changeFlue((now) => setSite(now, site.host, site)) } })) }],
  })
}

export const askToDropSite = (site: FlueSite, done?: () => void) => ask({
  title: `Take ${nameOf(site.host)} away?`,
  text: opensNothing(site) ? 'Nothing is connected to it. You can make it again at any time.' : site.files ? 'Nobody sees the website there any more. Its files stay on the Pi, and you can put it online again at any time.' : 'Nobody reaches the app there any more. The app itself keeps running.',
  answers: [{ label: 'Cancel' }, { label: 'Take it away', run: () => void changeFlue((f) => dropSite(f, site.host)).then((gone) => gone && done?.()) }],
})

export const askToDropPort = (port: number) => ask({
  title: `Take port ${port} away?`, text: 'Nobody reaches the app there any more. The app itself keeps running.',
  answers: [{ label: 'Cancel' }, { label: 'Take it away', run: () => void changeFlue((f) => ({ ...f, forward: f.forward?.filter((x) => x.port !== port) })) }],
})

/** A website that is offline goes to the Trash of root. */
export const askToTrashWebsite = (folder: string) => ask({
  title: `Move the website ${folder.slice(folder.lastIndexOf('/') + 1)} to the Trash?`,
  text: get().links[folder] ? `Its files stay in ${get().links[folder]}.` : 'It is offline already. You can put it back from the Trash of root.',
  answers: [{ label: 'Cancel' }, { label: 'Move to Trash', run: () => void onDevice(admin(), (on) => backend.trash(on, WEBSITES, [folder.slice(WEBSITES.length + 1)])).then(({ failed }) => { if (failed[0]) tell({ bad: true, text: 'The website could not go to the Trash.' }); return loadExtras() }, (e) => refused(e)) }],
})

/** Lets the user choose a website on this computer, and then opens its address. */
export const chooseWebsite = (use: (paths: string[]) => void) =>
  chooseHere('A website is a folder with an index.html. A single page can be one file.', async (paths) => { if (paths.length) use(paths) })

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
  if (!path.startsWith('/')) return 'Fill in the whole path of the folder, such as /srv/flue/my-site.'
  const is = await lookOnPi(path)
  if (is === 'missing') return `There is no folder ${path} on the Pi.`
  if (is === 'bare') return `There is no index.html in ${path}. That is the page visitors see first.`
  return is === 'closed' ? `Flue may not look into ${path}. Choose the files on this ${COMPUTER} instead, or let everybody read that folder.` : null
}

// ---- adding and removing ----

const services = () => useServices.getState().list?.services ?? []
const step = (what: 'install' | 'remove', text: string) => set({ doing: { what, step: text }, problem: null })

/** Puts Flue on the device, together with Stoker if that is missing, and moves the ports over that Stoker passes on. */
export async function addFlue(http = 80, https = 443, show = true): Promise<void> {
  if (get().doing) return
  step('install', 'Looking at the device')
  try {
    const { stoker } = useServices.getState()
    if (!stoker?.version || !stoker.running || stoker.old) {
      step('install', stoker?.version ? 'Updating Stoker' : 'Adding Stoker')
      if (!(await installStoker())) return set({ doing: null, problem: useServices.getState().problem ?? 'Flue needs Stoker, which could not be set up.' })
    }
    const before = ((await callStoker<{ services: Service[] }>({ do: 'list' })).services).filter((s) => s.forward.length > 0)
    // An app that has port 443 as a whole keeps it.
    const safe = before.some((s) => s.forward.some((f) => f.from === https)) ? 8443 : https
    const moves: ServiceConfig[] = []
    for (const s of before) moves.push(await callStoker<ServiceConfig>({ do: 'get', name: s.name }, !s.mine))
    step('install', 'Sending Flue')
    const state = await onDevice(admin(), (on) => backend.flueInstall!(on, http, safe, moves))
    set({ flue: state })
    const answers = await loadFlue(true)
    const lost: string[] = []
    for (const [i, s] of before.entries()) {
      step('install', `Moving the ports of ${titleOf(s)}`)
      if (!answers || !(await takeOver(s, moves[i]!))) lost.push(titleOf(s))
    }
    if (!answers) throw { kind: 'other', message: get().problem ?? 'Flue does not answer.' }
    set({ doing: null })
    if (watching !== null) void openFlue() // a page that waited for Flue
    if (show) goToPage('web')
    tell(lost.length ? { bad: true, text: `Flue is on the device. Stoker still passes on the ports of ${lost.join(' and ')}.` } : { text: show ? 'Flue is on the device. Give an app a web address next.' : 'Flue is on the device.' })
  } catch (e) {
    const { kind, message } = toSshError(e)
    set({ doing: null })
    const port = kind === 'exists' && Number(/\bport (\d+)/i.exec(message)?.[1])
    if (port) {
      const by = await holderOf(port)
      const other = http === 80 ? { label: 'Use 8080 and 8443', run: () => void addFlue(8080, 8443, show) } : null
      ask({
        title: by ? `${by.title} uses port ${port}.` : `${message}.`,
        text: [
          port === 80 ? 'That is the usual port for web pages, and only one program can have it.' : 'Only one program can have a port.',
          by && `If you stop ${by.title}, Flue takes the port.`,
          other && `${by ? 'Or ' : ''}Flue can take 8080 and 8443${by ? '' : ' instead'}. Addresses then end with that number, such as weather.local:8080, and ${by ? by.title : 'the other program'} stays as it is.`,
        ].filter(Boolean).join(' '),
        answers: [{ label: 'Cancel' }, ...(by ? [{ label: `Stop ${by.title}…`, run: () => void makeRoom(by, port, () => addFlue(http, https, show)) }] : []), ...(other ? [other] : [])],
      })
    } else if (kind !== 'stopped') set({ problem: message })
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
    title: `Stop ${title}?`,
    button: 'Stop it',
    points: [
      `Nobody reaches ${title} until you start it again.`,
      app ? 'It also no longer starts with the Pi. Its files and settings stay.' : unit ? 'It also no longer starts with the Pi. You can change both under System services.' : 'It gets time to save its work. Whoever started it has to start it again.',
      app ? `To use it together with Flue, let it listen on another port than ${port}. Then give it an address.` : `Flue then takes port ${port}.`,
    ],
  }))) return
  step('install', `Stopping ${title}`)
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

/** Stoker comes first if both are old, as only one question fits on the screen. */
function offerUpdate({ old, version, newest }: FlueState) {
  if (!old || offered || get().doing || useApp.getState().question || useServices.getState().stoker?.old) return
  offered = true
  ask({
    title: `Update Flue from ${version} to ${newest}?`,
    text: 'The app sends the new version to the device, and it takes over from the old one. Your addresses, websites and keys stay. If it does not start, the old one comes back.',
    answers: [{ label: 'Not now' }, { label: 'Update', run: () => void updateFlue() }],
  })
}

export async function updateFlue() {
  if (get().doing) return
  const followed = watching !== null
  step('install', 'Updating Flue')
  try {
    const state = await onDevice(admin(), (on) => backend.flueInstall!(on, 80, 443, []))
    set({ flue: state, doing: null })
    tell({ text: `Flue is up to date (${state.version}).` })
  } catch (e) {
    set({ doing: null })
    refused(e, 'Could not update Flue. ')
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
    title: `Open ${listed(closed.map((c) => `port ${c.port}`))} again?`,
    text: `${listed(closed.map((c) => c.title))} had only the addresses of Flue. The firewall keeps everybody away from ${closed.length === 1 ? 'its own port' : 'their own ports'}, so nobody reaches ${closed.length === 1 ? 'it' : 'them'} now.`,
    answers: [{ label: 'Leave closed' }, { label: 'Open', run: () => void setDoors(closed.map(({ port, open }) => ({ port, open }))) }],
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
    ...(gone.length ? [`${listed(gone.length > 3 ? [...gone.slice(0, 2), `${gone.length - 2} more`] : gone)} ${gone.length === 1 ? 'stops' : 'stop'} working.`] : []),
    ...(back.length ? [`${fronts.length === 1 ? 'Port' : 'Ports'} ${listed(fronts)} still ${fronts.length === 1 ? 'leads' : 'lead'} to ${listed(back.map((x) => titleOf(x.s)))}. Stoker passes visitors on again.`] : []),
    ...(many.length ? [`Of ${listed(many.map(titleOf))}, only the first copy gets visitors.`] : []),
    'Your apps keep running.',
  ]
  const go = async (everything: boolean) => {
    const sure = await guard({
      title: everything ? 'Remove Flue and all it knows?' : 'Remove Flue?', button: everything ? 'Delete all of it' : 'Remove Flue', ...(everything && { type: 'delete' }),
      points: [...points, everything ? 'Settings, certificates and API keys are gone for good.' : 'Settings and certificates stay on the device for the next time.'],
    })
    if (!sure) return
    leaveFlue()
    step('remove', 'Removing Flue')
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
      set({ ...NOTHING, flue: { ...old, version: null, old: false, kept: !everything } })
      tell(lost.length ? { bad: true, text: `Flue is gone, but Stoker could not take the ports of ${lost.join(' and ')} back.` } : { text: 'Flue is gone from the device.' })
      if (closed.length) offerToOpen(closed)
    } catch (e) {
      set({ doing: null })
      refused(e, 'Could not remove Flue. ')
    }
    void openFlue()
  }
  ask({
    title: 'Remove Flue from the device?',
    text: 'You can keep its settings and certificates for later. Websites in folders and your apps stay in any case.',
    answers: [{ label: 'Delete all of it', run: () => void go(true) }, { label: 'Remove, keep settings', run: () => void go(false) }, { label: 'Cancel' }],
  })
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
    title: `Take the key of ${name} away?`,
    text: 'Whoever uses it gets no answers any more. You can make a new one at any time.',
    answers: [{ label: 'Cancel' }, { label: 'Take it away', run: () => void tellFlue(['key', 'remove', name]).catch((e) => refused(e)) }],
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
    if (trust === (on ? 'yes' : 'no')) tell({ text: on ? `This ${COMPUTER} trusts ${useApp.getState().info!.host} now. Restart the browser if it still warns.` : `This ${COMPUTER} does not trust it any more.` })
  } catch (e) {
    refused(e)
  }
}

export const askToStopTrust = () => ask({
  title: `Stop trusting ${useApp.getState().info!.host}?`,
  text: `Then the browser on this ${COMPUTER} warns again before it opens your addresses at home. You can turn it back on at any time.`,
  answers: [{ label: 'Cancel' }, { label: 'Stop trusting', run: () => void trustHere(false) }],
})

export const SOON = 30
export const dayOf = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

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
    opens: site.files ? last(site.files) : app ? titleOf(app) : opensNothing(site) ? 'nothing yet' : to[0],
    late: on && !cert?.home && left !== undefined && left < SOON,
    /** One of yours that would do for it. */
    own: certificates.find((c) => !c.home && countsFor(c, site.host) && c.until * 1000 > now),
    says: every ? 'Opens by any name, and https needs one name'
      : !on ? 'Others in your network could read along'
        : site.certificate === 'home' ? 'Renews itself'
          : left === undefined ? 'With your certificate' : left < 0 ? `Your certificate ended on ${dayOf(cert!.until * 1000)}` : `Your certificate lasts until ${dayOf(cert!.until * 1000)}`,
  }
}

/** Turns https on or off for an address at home. `certificate` is one of yours, or "home" for one that Flue makes. */
export async function setLock(host: string, certificate: string | null) {
  const before = get().settings?.site?.find((s) => s.host === host)
  if (!before) return
  const put = (to: string | null | undefined) => (now: FlueSettings) => {
    const s = now.site?.find((x) => x.host === host)
    if (!s) return 'Somebody took this address away.'
    const { certificate: _, ...rest } = s
    return setSite(now, host, { ...rest, ...(to && { certificate: to }) })
  }
  if (!(await changeFlue(put(certificate)))) return
  await loadExtras()
  tell({ text: certificate ? `${host} opens with https now.` : `${host} opens without https now. Old links with https stop working.`, action: { label: 'Undo', run: () => void changeFlue(put(before.certificate)).then(loadExtras) } })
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
    tell({ text: `Saved as ${path.slice(path.lastIndexOf('/') + 1)} in Downloads.` })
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
  if (files.some((x) => x.size > 200_000)) return { names, name, pem: '', wrong: 'That is too large for a certificate.' }
  const pem = (await Promise.all(files.map((x) => x.text()))).join('\n')
  const wrong = !pem.includes('-----BEGIN CERTIFICATE') ? 'There is no certificate in it. Flue reads files that start with -----BEGIN CERTIFICATE.' : !pem.includes('PRIVATE KEY-----') ? 'The key is missing. Choose both files together.' : null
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
  if (uses.length) return tell({ bad: true, text: `${listed(uses)} still ${uses.length === 1 ? 'uses' : 'use'} it. Turn https off there first, or choose another certificate.` })
  ask({
    title: `Remove the certificate ${name}?`,
    text: 'Its key goes too. You need both files again to add it later.',
    answers: [{ label: 'Cancel' }, { label: 'Remove', run: () => void tellFlue(['certificate', 'remove', name]).catch((e) => refused(e)) }],
  })
}

/** Shows what root alone may see. */
/** From the click on, the pages say that they read. A small Pi takes seconds, and a button that stays would get more clicks. */
export const unlock = () => void askForAdmin().then((given) => {
  if (!given) return
  set({ locked: false, problem: null })
  void openFlue()
})
