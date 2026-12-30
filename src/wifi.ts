/** What the app knows about the device's Wi-Fi, and joining networks. */
import { create } from 'zustand'
import { backend, toSshError, type JoinEnd, type NewNetwork, type WifiEdit } from './backend'
import { readDetails, readWifi, type SavedNetwork, type Wifi, type WifiDetails } from './probe/wifi'
import { ask, onDevice, refresh, tell, useApp } from './store'
import { COMPUTER } from './system'

/** What the sheet is open for. */
export type Asking =
  /** A new network. `known` is null when the user types the name as well. With `join`, joining is the main answer, else saving is. */
  | { what: 'new'; name: string; known: { open: boolean; onlyWpa3: boolean } | null; join: boolean }
  /** The device has this network, but its password is wrong. */
  | { what: 'password'; id: string; name: string; problem: string }
  | { what: 'details' | 'change'; id: string; name: string }

interface State {
  wifi: Wifi | null
  busy: 'reading' | 'scanning' | null
  problem: string | null
  /** How the last search ended. Null if nobody searched since the list was read. */
  search: 'done' | 'refused' | null
  /** Only root may search on this device. */
  rootSearches: boolean
  asking: Asking | null
  /** The network the device is joining right now. */
  joining: string | null
  /** All settings of saved networks that somebody looked at, by their id. */
  details: Record<string, WifiDetails>
}

const NOTHING: State = { wifi: null, busy: null, problem: null, search: null, rootSearches: false, asking: null, joining: null, details: {} }
export const useWifi = create<State>(() => NOTHING)
const { getState: get, setState: set } = useWifi
const here = () => useApp.getState().device
const admin = () => (useApp.getState().info?.user === 'root' ? null : 'root')

useApp.subscribe((now, before) => {
  if (now.device !== before.device) set(NOTHING)
})

export async function loadWifi(scan = false) {
  const device = here()
  if (!device || get().busy) return
  set({ busy: scan ? 'scanning' : 'reading', problem: null })
  const read = async (as: string | null) => {
    const wifi = readWifi(await onDevice(as, (on) => backend.wifi(on, scan)))
    if (here() !== device) return
    set((s) => ({ wifi, details: wifi.activeId && wifi.details ? { ...s.details, [wifi.activeId]: wifi.details } : s.details,
      search: !scan ? null : wifi.refused ? 'refused' : 'done', rootSearches: s.rootSearches || wifi.refused }))
  }
  try {
    if (scan && get().rootSearches) await read(admin())
    else {
      await read(null)
      // As root it may, and for that the device can want the password.
      if (scan && here() === device && get().search === 'refused') await read(admin())
    }
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (here() === device) set({ search: get().rootSearches ? 'refused' : null, problem: kind === 'stopped' ? null : message })
  } finally {
    if (here() === device) set({ busy: null })
  }
}

/** What to say where the list of networks is empty, or old because the device did not search. Null if the list says it all. */
export function aboutNearby({ wifi, search, busy }: Pick<State, 'wifi' | 'search' | 'busy'>): { title: string; note: string } | null {
  if (!wifi) return null
  if (!wifi.on) return { title: 'Wi-Fi is off', note: 'Turn it on to see networks.' }
  if (busy === 'scanning') return wifi.nearby.length ? null : { title: 'Looking for networks…', note: 'This takes a few seconds.' }
  if (search === 'refused') return { title: 'The device did not search', note: 'Only root may do that, so it needs your password.' }
  if (wifi.nearby.length) return null
  return search === 'done' ? { title: 'No other network in reach', note: 'The device just searched.' } : { title: 'No other network known yet', note: 'Let the device search for them.' }
}

export const savedAs = (name: string) => get().wifi?.saved.find((s) => s.name === name) ?? null

/** Opens the sheet with all settings of a saved network, or the one to change them. */
export function showNetwork(what: 'details' | 'change', { id, name }: Pick<SavedNetwork, 'id' | 'name'>) {
  set({ asking: { what, id, name } })
  void loadDetails(id)
}

async function loadDetails(id: string) {
  const device = here()
  if (!device) return
  try {
    const details = readDetails(await backend.wifiDetails(device.id, id))
    if (here() === device && details) set((s) => ({ details: { ...s.details, [id]: details } }))
  } catch (e) {
    if (here() !== device) return
    const { asking } = get()
    if (asking && 'id' in asking && asking.id === id && !get().details[id]) set({ asking: null })
    tell({ bad: true, text: `Can't show the settings. ${toSshError(e).message}` })
  }
}

/** The password is not kept. It lives only as long as the line that shows it. */
export const readPassword = (id: string) => onDevice(admin(), (on) => backend.wifiPassword(on, id))

/** What a click on a network does: join it if the device knows the password, or ask for it. Or only save it. */
export function chooseNetwork(name: string, security: string, toJoin = true) {
  if (get().joining) return
  if (/802\.1X/.test(security)) return tell({ bad: true, text: `${name} asks for a user name too, as in many companies. The app can't set that up. Run "sudo nmtui" in the Terminal.` })
  if (/WEP/.test(security)) return tell({ bad: true, text: `${name} uses WEP, which anyone can break. The app does not join such networks.` })
  const saved = savedAs(name)
  if (saved) return askToJoin(saved)
  const open = security === ''
  set({ asking: { what: 'new', name, known: { open, onlyWpa3: /WPA3/.test(security) && !/WPA[12]/.test(security) }, join: toJoin } })
}

export const otherNetwork = (toJoin: boolean) => set({ asking: { what: 'new', name: '', known: null, join: toJoin } })

function askToJoin({ id, name }: Pick<SavedNetwork, 'id' | 'name'>) {
  const from = get().wifi?.active?.name
  if (from === name) return
  ask({
    title: `Join ${name}?`,
    text: from
      ? `The device leaves ${from}. If this ${COMPUTER} can't reach it on ${name} within a minute, it goes back by itself.`
      : `If this ${COMPUTER} can't reach the device on ${name} within a minute, it leaves that network again.`,
    answers: [{ label: 'Cancel' }, { label: 'Join and stay in any case', run: () => void join(id, name, true) }, { label: 'Join', run: () => void join(id, name, false) }],
  })
}
export const joinSaved = askToJoin

/** Runs something the sheet asked for. Returns what went wrong in words, or null when the sheet can go. */
async function fromSheet<T>(run: () => Promise<T>, then: (result: T) => void): Promise<string | null> {
  const device = here()
  try {
    const result = await run()
    if (here() !== device) return null
    set({ asking: null })
    then(result)
    return null
  } catch (e) {
    const { kind, message } = toSshError(e)
    return kind === 'stopped' ? 'Not saved.' : message
  }
}

export function saveNetwork(network: NewNetwork, alsoJoin: boolean): Promise<string | null> {
  const { asking } = get()
  return fromSheet(() => onDevice(admin(), (on) => backend.saveWifi(on, network)), (id) => {
    void loadWifi()
    if (alsoJoin) void join(id, network.name, false)
    // The settings show the new one in their list. From the menu bar nothing would show it.
    else if (asking?.what === 'new' && asking.join) tell({ text: `Saved ${network.name}.` })
  })
}

export function saveOnlyPassword(id: string, name: string, password: string, alsoJoin: boolean): Promise<string | null> {
  return fromSheet(() => onDevice(admin(), (on) => backend.setWifiPassword(on, id, password)), () => {
    if (alsoJoin) void join(id, name, false)
  })
}

/** Settings that decide if the device can be reached. All others can wait for the next time it joins. */
export const needsTry = (before: WifiDetails, edit: WifiEdit) => before.live !== null && (edit.password !== null || JSON.stringify(before.byHand) !== JSON.stringify(edit.byHand))

/**
 * Changes a saved network. If the device is on it, new settings could lock everybody out. So it tries them on a copy,
 * and goes back to the old ones if this Mac can't reach it, unless `stay` is set.
 */
export function changeNetwork(id: string, before: WifiDetails, edit: WifiEdit, stay: boolean): Promise<string | null> {
  const { name } = before
  const tryIt = needsTry(before, edit)
  const copy = tryIt && !stay
  return fromSheet(() => onDevice(admin(), (on) => backend.editWifi(on, id, edit, copy)), async (changed) => {
    set(({ details: { [id]: _, ...rest } }) => ({ details: rest }))
    if (!tryIt) return void loadWifi()
    const end = await join(changed, name, stay, copy)
    if (!copy || end === null || end === 'gone') return
    try {
      if (end === 'joined') {
        await onDevice(admin(), (on) => backend.changeWifi(on, edit.auto ? 'auto' : 'manual', changed))
        await onDevice(admin(), (on) => backend.changeWifi(on, 'forget', id))
      } else await onDevice(admin(), (on) => backend.changeWifi(on, 'forget', changed))
    } catch (e) {
      tell({ bad: true, text: `${name} is now saved twice. ${toSshError(e).message}` })
    }
    void loadWifi()
  })
}

/** Joins a saved network and says how it ended. `changed` means that it is the network in use, with new settings. */
async function join(id: string, name: string, stay: boolean, changed = false): Promise<JoinEnd['end'] | null> {
  const device = here()
  const from = get().wifi?.active?.name
  if (get().joining) return null
  set({ joining: name })
  let end: JoinEnd | null = null
  try {
    end = await onDevice(admin(), (on) => backend.joinWifi(on, id, stay))
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (here() === device && kind !== 'stopped') tell({ bad: true, text: `Not joined. ${message}` })
  }
  if (here() !== device) return null
  set({ joining: null })
  const back = changed ? 'It uses the old settings again.' : from ? `The device is back on ${from}.` : 'The device left it again.'
  if (end?.end === 'wrongPassword' && changed) tell({ bad: true, text: `${name} did not take the new password. The device keeps the old one.` })
  else if (end?.end === 'wrongPassword') set({ asking: { what: 'password', id, name, problem: `${name} did not take this password.` } })
  else if (end?.end === 'joined') tell({ text: changed ? `The device uses the new settings for ${name}.` : `The device is on ${name} now.` })
  else if (end?.end === 'returned') tell({ bad: true, text: `This ${COMPUTER} could not reach the device ${changed ? 'with the new settings' : `on ${name}`}. ${back}` })
  else if (end?.end === 'outOfReach') tell({ bad: true, text: `${name} is out of reach.${changed ? ` ${back}` : from ? ` The device stays on ${from}.` : ''}` })
  else if (end?.end === 'failed') tell({ bad: true, text: `Not joined. ${end.why}` })
  else if (end?.end === 'gone') tell({ bad: true, text: `The device no longer answers. If it is on ${name} now, connect to it under its address there.` })
  void loadWifi()
  if (end?.end === 'joined') void refresh() // its address and router may be others now
  return end?.end ?? null
}

/** Shows the change at once and takes it back if the device refuses. */
export async function changeSaved(network: SavedNetwork, what: 'forget' | 'auto' | 'manual') {
  const before = get().wifi
  if (before) {
    const saved = what === 'forget' ? before.saved.filter((s) => s.id !== network.id) : before.saved.map((s) => (s.id === network.id ? { ...s, auto: what === 'auto' } : s))
    set({ wifi: { ...before, saved } })
  }
  try {
    await onDevice(admin(), (on) => backend.changeWifi(on, what, network.id))
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (kind !== 'stopped') tell({ bad: true, text: `${network.name} was not changed. ${message}` })
  }
  void loadWifi()
}

export function askToForget(network: SavedNetwork) {
  const inUse = get().wifi?.active?.name === network.name
  ask({
    title: `Forget ${network.name}?`,
    text: inUse ? `Careful: the device is on this network now. It leaves it at once, and this ${COMPUTER} may no longer reach the device.` : 'The device deletes its password and no longer joins it by itself.',
    answers: inUse ? [{ label: 'Forget it', run: () => void changeSaved(network, 'forget') }, { label: 'Cancel' }] : [{ label: 'Cancel' }, { label: 'Forget', run: () => void changeSaved(network, 'forget') }],
  })
}

export async function turnOn() {
  try {
    await onDevice(admin(), (on) => backend.changeWifi(on, 'on', ''))
  } catch (e) {
    tell({ bad: true, text: toSshError(e).message })
  }
  void loadWifi(true)
}

/**
 * The device tries it for a minute. If nobody can reach it without Wi-Fi, it turns that on again by itself. Says how it
 * ended: it is off, it comes back since it was the only way in, or null if the device refused.
 */
export async function turnOff(): Promise<'off' | 'returns' | null> {
  const device = here()
  if (!device || get().joining) return null
  let end: 'off' | 'returns' | null = 'off'
  try {
    await onDevice(admin(), (on) => backend.tool(on, 'wifi-off', []))
  } catch (e) {
    const { kind, message } = toSshError(e)
    end = kind === 'unreachable' ? 'returns' : null
    if (here() === device && kind !== 'stopped') tell(end ? { text: `This ${COMPUTER} reaches the device only over Wi-Fi, so the device turns it on again within a minute.` } : { bad: true, text: message })
  }
  if (here() === device && end === 'off') void loadWifi()
  return end
}
