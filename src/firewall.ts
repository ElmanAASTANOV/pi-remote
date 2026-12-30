/** What the app knows about the device's firewall, and its changes. */
import { create } from 'zustand'
import { backend, toSshError } from './backend'
import { guard } from './guard'
import { doorsIn, PLACES, rulesOf, toggled, type Firewall, type NetApp, type Place, type Rule, type Way } from './probe/firewall'
import { ask, askForAdmin, onDevice, tell, useApp } from './store'

/** How long the device tries new rules before it takes the old ones back, in ms. */
const TRIAL = 30_000

interface State {
  firewall: Firewall | null
  problem: string | null
  /** Why the last change did not hold. */
  refused: string | null
  /** While the device tries new rules: when it goes back by itself. */
  until: number | null
  /** The questions before it is turned on are open. */
  starting: boolean
}

const NOTHING: State = { firewall: null, problem: null, refused: null, until: null, starting: false }
export const useFirewall = create<State>(() => NOTHING)
const { getState: get, setState: set } = useFirewall
const here = () => useApp.getState().device
const admin = () => (useApp.getState().info?.user === 'root' ? null : 'root')
export const hasFirewall = () => !!backend.firewall

/** The rules the device has for sure. */
let kept: Firewall | null = null
/** Each count leaves a line in the log of the device, on its memory card. So the app asks for it once a minute, and not at all if it takes a password. */
const COUNT_EVERY = 60_000
let countedAt = 0
let mayCount = true

useApp.subscribe((now, before) => {
  if (now.device === before.device) return
  kept = null
  countedAt = 0
  mayCount = true
  set(NOTHING)
})

export async function loadFirewall() {
  const device = here()
  if (!device || !backend.firewall || get().until) return
  const count = mayCount && !!kept?.on && Date.now() - countedAt > COUNT_EVERY
  if (count) countedAt = Date.now()
  try {
    const now = await backend.firewall(device.id, count)
    if (here() !== device || get().until) return
    if (count && now.on && now.sentAway === null) mayCount = false
    const firewall = { ...now, sentAway: now.on ? (now.sentAway ?? kept?.sentAway ?? null) : null }
    const first = firewall.on && !kept?.on
    kept = firewall
    set({ firewall, problem: null })
    if (first && mayCount) void loadFirewall()
  } catch (e) {
    if (here() === device) set({ problem: toSshError(e).message })
  }
}

/** Shows the change at once and lets the device try it. More changes in the meantime go after it. Says if they hold. */
async function apply(next: Firewall): Promise<boolean> {
  const device = here()
  set({ firewall: next, refused: null })
  if (get().until) return true
  try {
    for (let sent: Firewall | null = null; sent !== get().firewall;) {
      sent = get().firewall!
      await onDevice(admin(), (on) => {
        set({ until: Date.now() + TRIAL }) // anew after the question for a password
        return backend.setFirewall!(on, rulesOf(sent!))
      })
      if (here() !== device) return false
      kept = sent
    }
    return true
  } catch (e) {
    if (here() !== device) return false
    const error = toSshError(e)
    set({ firewall: kept, refused: error.kind === 'stopped' ? null : error.message })
    // Only the page in Settings has a place for it.
    const { windows, settingsPage } = useApp.getState()
    const seen = settingsPage === 'firewall' && windows.some((w) => w.app === 'settings' && !w.minimized)
    if (error.kind !== 'stopped' && !seen) tell({ bad: true, text: error.message })
    return false
  } finally {
    if (here() === device) { set({ until: null }); void loadFirewall() }
  }
}

const withApps = (f: Firewall, change: (a: NetApp) => NetApp): Firewall => ({ ...f, apps: f.apps.map(change) })
const withPorts = (f: Firewall, ports: Map<number, Place[]>) => withApps(f, (a) => ({ ...a, doors: a.doors.map((d) => ({ ...d, open: ports.get(d.port) ?? d.open })) }))

/** Runs a change, but asks before the internet gets in, since anybody may come from there. */
export function careful(what: string, name: string, run: () => void) {
  ask({
    title: `Let the internet in at ${what}?`,
    text: `Then anybody in the world can try to use ${name}, if your router lets them through. Make sure it asks for a password.`,
    answers: [{ label: 'Let it in', run }, { label: 'Cancel' }],
  })
}

export const setPorts = (ports: { port: number; open: Place[] }[]) => apply(withPorts(get().firewall!, new Map(ports.map((p) => [p.port, p.open]))))

/** SSH is how Pi Remote and the Terminal get in, so a change there takes a pause and the password. */
function carefulWithSsh(place: Place, now: Place, to: boolean, run: () => void) {
  const name = PLACES[place].in
  ask({
    title: to ? `Let ${name} in at SSH?` : `Close SSH for ${name}?`,
    text: to ? 'Programs all over the internet try passwords on SSH day and night. Use an SSH key or a very long password.'
      : `Then Pi Remote and the Terminal can't reach this device over ${name} any more. You are connected over ${PLACES[now].in} right now, and that stays open.`,
    answers: [{ label: to ? 'Let it in' : 'Close it', wait: 10, run: () => void askForAdmin().then((given) => given && run()) }, { label: 'Cancel' }],
  })
}

/** Opens or closes a port for one place. */
export function flipPort(port: number, place: Place, to: boolean) {
  const app = get().firewall!.apps.find((a) => a.doors.some((d) => d.port === port))
  const run = () => void setPorts([{ port, open: toggled(doorsIn(get().firewall!).find((d) => d.port === port)?.open ?? [], place, to) }])
  const now = app?.doors.find((d) => d.port === port)?.fixed[0]
  if (now && (!to || place === 'internet')) carefulWithSsh(place, now, to, run)
  else if (place === 'internet' && to) careful(`port ${port}`, app?.title ?? 'it', run)
  else run()
}

export const setOut = (group: string, open: Place[]) => apply(withApps(get().firewall!, (a) => (a.group === group ? { ...a, out: open } : a)))

/** What new ports and new services start with. */
export function setFresh(way: Way, open: Place[]) {
  const run = () => void apply({ ...get().firewall!, fresh: { ...get().firewall!.fresh, [way]: open } })
  if (way === 'in' && open.includes('internet') && !get().firewall!.fresh.in.includes('internet')) careful('every new port', 'every app you start later', run)
  else run()
}

/** Adds a rule made by hand, or puts it in the place of the old one. */
export function saveRule(rule: Rule): Promise<boolean> {
  const f = get().firewall!
  return apply({ ...f, own: f.own.some((r) => r.id === rule.id) ? f.own.map((r) => (r.id === rule.id ? rule : r)) : [...f.own, rule] })
}

export const dropRule = (id: string) => apply({ ...get().firewall!, own: get().firewall!.own.filter((r) => r.id !== id) })

export function removeRule(rule: Rule) {
  ask({
    title: `Remove the rule "${rule.title}"?`,
    text: 'Then this port goes by what "New apps" says.',
    answers: [{ label: 'Cancel' }, { label: 'Remove', run: () => void dropRule(rule.id) }],
  })
}

/** For a service that has just started. Its ports may not be in the list yet. Without `out`, where it may go stays as it is. */
export async function openFor(service: string, ports: { port: number; open: Place[] }[], out: Place[] | null): Promise<boolean> {
  await loadFirewall()
  const f = get().firewall
  if (!f?.on) return true
  return apply(withApps(withPorts(f, new Map(ports.map((p) => [p.port, p.open]))), (a) => (out && a.service === service && a.out ? { ...a, out } : a)))
}

export const askToStart = () => set({ starting: true })
export const dontStart = () => set({ starting: false })

/** `shut` are ports to close at the same time. */
export async function start(shut: number[]) {
  const f = get().firewall!
  set({ starting: false })
  if (await apply({ ...withPorts(f, new Map(shut.map((p) => [p, []]))), on: true })) tell({ text: 'The firewall is on, and the device still answers.' })
}

export async function askToStop() {
  const f = get().firewall!
  const closed = doorsIn(f).filter((d) => d.open.length === 0).length
  if (await guard({
    title: 'Turn off the firewall?',
    button: 'Turn it off',
    points: [`${PLACES.home.in[0]!.toUpperCase()}${PLACES.home.in.slice(1)}${f.tailscale ? ', Tailscale' : ''} and whoever else gets as far as the device can then use every port${closed ? `, also the ${closed === 1 ? 'one' : closed} you closed` : ''}.`, 'Your choices stay for the next time.'],
  })) await stop()
}
export const stop = () => apply({ ...get().firewall!, on: false })
