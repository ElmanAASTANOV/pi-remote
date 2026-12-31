/** What the app knows about the device's Bluetooth: searching, pairing and connecting. */
import { create } from 'zustand'
import { list, say } from './language'
import { backend, newWatch, toSshError, type BluetoothChange, type PairStep, type Target } from './backend'
import { readBluetooth, type Bluetooth, type BtDevice } from './probe/bluetooth'
import { ask, onDevice, tell, useApp } from './store'

export interface Pairing {
  device: BtDevice
  step: PairStep
  /** Why the last try failed, in words. */
  problem: string | null
  /** The other device began. */
  guest?: boolean
}

interface State {
  bluetooth: Bluetooth | null
  reading: boolean
  searching: boolean
  /** The last search is over. Until then, an empty list means nothing. */
  searched: boolean
  problem: string | null
  /** What the device does right now, by address. "" is the radio itself. */
  busy: Record<string, BluetoothChange>
  pairing: Pairing | null
  /** Until when others see the device. "starting" before it answers, null if it hides. */
  visible: number | 'starting' | null
  /** The address of the device whose details are open. */
  details: string | null
}

const NOTHING: State = { bluetooth: null, reading: false, searching: false, searched: false, problem: null, busy: {}, pairing: null, visible: null, details: null }
export const useBluetooth = create<State>(() => NOTHING)
const { getState: get, setState: set } = useBluetooth
const here = () => useApp.getState().device
const admin = () => (useApp.getState().info?.user === 'root' ? null : 'root')

/** On most systems every user may use Bluetooth. Where not, root does it. */
let asRoot = false
let search = 0
let pair = 0
let open = 0

useApp.subscribe((now, before) => {
  if (now.device === before.device) return
  stopSearch()
  hide()
  cancelPairing()
  asRoot = false
  set(NOTHING)
})

async function allowed<T>(run: (on: Target) => Promise<T>): Promise<T> {
  if (asRoot) return onDevice(admin(), run)
  try {
    return await onDevice(null, run)
  } catch (e) {
    if (toSshError(e).kind !== 'denied' || admin() === null) throw e
    asRoot = true
    return onDevice(admin(), run)
  }
}

/** Keeps what the last search found: the device itself forgets it after half a minute. */
function take(next: Bluetooth) {
  // One missing answer does not mean that the radio is gone.
  if (next.lack === 'silent' && get().bluetooth?.adapter) return set({ problem: say('bluetooth.deviceDidNotAnswer') })
  const known = new Set(next.devices.map((d) => d.address))
  const heard = next.adapter?.on ? (get().bluetooth?.devices ?? []).filter((d) => !d.paired && !known.has(d.address)) : []
  set({ bluetooth: { ...next, devices: [...next.devices, ...heard] } })
}

export async function loadBluetooth() {
  const device = here()
  if (!device || get().reading) return
  set({ reading: true })
  try {
    const text = await allowed((on) => backend.bluetooth(on))
    if (here() === device) { set({ problem: null }); take(readBluetooth(text)) }
  } catch (e) {
    if (here() === device) set({ problem: toSshError(e).message })
  } finally {
    if (here() === device) set({ reading: false })
  }
}

/** Shows what the device hears, as it hears it, for about 20 seconds. */
export async function startSearch() {
  const device = here()
  if (!device || get().searching) return
  const mine = (search = newWatch())
  // The old finds go, so that the list shows what is there now.
  set(({ bluetooth: b }) => ({ searching: true, searched: false, problem: null, bluetooth: b && { ...b, devices: b.devices.filter((d) => d.paired) } }))
  try {
    await allowed((on) => backend.searchBluetooth(on, mine, (text) => { if (search === mine) take(readBluetooth(text)) }))
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (search === mine && kind !== 'stopped') set({ problem: message })
  } finally {
    if (search === mine) { search = 0; set({ searching: false, searched: true }) }
  }
}

export function stopSearch() {
  if (search) backend.stopWatch(search)
}

const DONE: Partial<Record<BluetoothChange, (name: string) => string>> = {
  connect: (name) => say('bluetooth.isConnected', { name }),
  forget: (name) => say('bluetooth.deviceForgot', { name }),
}

export async function change(what: BluetoothChange, d: BtDevice | null, name = '') {
  const device = here()
  const at = d?.address ?? ''
  if (get().busy[at]) return
  if (search && what !== 'trust' && what !== 'distrust') stopSearch() // both at once make each other slow
  set((s) => ({ busy: { ...s.busy, [at]: what } }))
  try {
    // Only root may switch the radio.
    const run = (on: Target) => backend.changeBluetooth(on, what, at, name)
    await (what === 'on' || what === 'off' ? onDevice(admin(), run) : allowed(run))
    if (here() !== device) return
    if (what === 'forget') set((s) => ({ details: null, bluetooth: s.bluetooth && { ...s.bluetooth, devices: s.bluetooth.devices.filter((x) => x.address !== at) } }))
    const text = d ? DONE[what]?.(d.name) : what === 'rename' && say('bluetooth.othersSeeAsFrom', { name: name || get().bluetooth?.adapter?.ownName })
    if (text) tell({ text })
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (here() === device && kind !== 'stopped') tell({ bad: true, text: d ? `${d.name}: ${lower(message)}` : message })
  }
  if (here() !== device) return
  await loadBluetooth()
  set(({ busy: { [at]: _, ...busy } }) => ({ busy }))
}
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s)

export function askToTurnOff() {
  const used = get().bluetooth?.devices.filter((d) => d.connected) ?? []
  if (used.length === 0) return void change('off', null)
  ask({
    title: say('bluetooth.turnBluetoothOff'),
    text: say('bluetooth.deviceLosesBluetoothStays', { names: list(used.map((d) => d.name)) }),
    answers: [{ label: say('bluetooth.cancel') }, { label: say('bluetooth.turnOff'), run: () => void change('off', null) }],
  })
}

export function askToForget(d: BtDevice) {
  ask({
    title: say('bluetooth.forget', { name: d.name }),
    text: say(d.connected ? 'bluetooth.forgetConnected' : 'bluetooth.forgetApart'),
    answers: [{ label: say('bluetooth.cancel') }, { label: say('bluetooth.forget2'), run: () => void change('forget', d) }],
  })
}

/** Runs the whole talk with the new device. What it asks for shows up in `pairing.step`. */
export async function startPairing(d: BtDevice) {
  const device = here()
  stopSearch()
  const mine = (pair = newWatch())
  set({ pairing: { device: d, step: { step: 'looking' }, problem: null } })
  const show = (more: Partial<Pairing>) => set((s) => ({ pairing: pair === mine && s.pairing ? { ...s.pairing, ...more } : s.pairing }))
  try {
    await allowed((on) => backend.pairBluetooth(on, mine, d.address, (step) => show({ step })))
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (pair === mine && kind !== 'stopped') show({ problem: message })
  }
  if (here() === device) void loadBluetooth()
}

const VISIBLE_FOR = 180_000

/** Lets others see the device, so that a phone can begin. Asks before it pairs with one. */
export async function show() {
  const device = here()
  if (!device || get().visible) return
  stopSearch()
  const mine = (open = newWatch())
  let guest = { address: '', name: say('bluetooth.unknownDevice') }
  set({ visible: 'starting' })
  const onStep = (step: PairStep) => {
    if (open !== mine) return
    if (step.step === 'visible') {
      set((s) => ({ visible: typeof s.visible === 'number' ? s.visible : Date.now() + VISIBLE_FOR, pairing: s.pairing?.guest ? null : s.pairing }))
    } else if (step.step === 'guest') {
      const known = get().bluetooth?.devices.find((d) => d.address === step.address)
      guest = { address: step.address, name: step.name ?? known?.name ?? step.address }
    } else if (step.step === 'done' && !get().pairing) {
      tell({ text: say('bluetooth.isPaired', { name: guest.name }) })
    } else {
      const known = get().bluetooth?.devices.find((d) => d.address === guest.address)
      const device: BtDevice = known ?? { ...guest, ownName: null, kind: 'other', paired: false, trusted: false, connected: true, battery: null, signal: null, offers: [], lowEnergy: false }
      set({ pairing: { device, step, problem: null, guest: true }, details: null })
      // Its kind shows in a list read after it came.
      if (!known) void loadBluetooth().then(() => set((s) => {
        const found = s.bluetooth?.devices.find((d) => d.address === guest.address)
        return found && s.pairing?.guest ? { pairing: { ...s.pairing, device: found } } : {}
      }))
    }
  }
  try {
    await allowed((on) => backend.showBluetooth(on, mine, onStep))
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (open === mine && kind !== 'stopped') tell({ bad: true, text: message })
  }
  if (open !== mine) return
  open = 0
  set((s) => ({ visible: null, pairing: s.pairing?.guest && s.pairing.step.step !== 'done' ? null : s.pairing }))
  if (here() === device) void loadBluetooth()
}

export function hide() {
  if (open) backend.stopWatch(open)
  open = 0
  set((s) => ({ visible: null, pairing: s.pairing?.guest ? null : s.pairing }))
}

export function answerPairing(text: string) {
  const watch = get().pairing?.guest ? open : pair
  if (watch) void backend.tellWatch(watch, text)
  set((s) => ({ pairing: s.pairing && { ...s.pairing, step: { step: 'pairing' } } }))
}

export function cancelPairing() {
  const now = get().pairing
  if (now?.guest) {
    if (open && ['same', 'allow', 'pin'].includes(now.step.step)) void backend.tellWatch(open, 'no')
    return set({ pairing: null })
  }
  if (pair) backend.stopWatch(pair)
  pair = 0
  set({ pairing: null })
}
