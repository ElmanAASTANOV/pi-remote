/** The names the device gives out at home (mDNS): its own, those of apps and websites, and those for other devices. */
import { create } from 'zustand'
import { backend, toSshError, type FoundName } from './backend'
import { guard, refused } from './guard'
import { admin, goToPage } from './manager'
import { bareName, LOCAL, readDomain, readNames, readNear, type DomainFacts, type HandName, type NameFacts, type Near } from './probe/names'
import { loadDevices, onDevice, refresh, tell, useApp } from './store'
import { COMPUTER } from './system'

export type Found = FoundName | 'asking'
/** What the open sheet is about: the device's own name, a new name, or one that is there. */
export type NameSheet = { at: 'own' } | { at: 'new' } | { at: 'hand'; was: HandName }

interface State {
  facts: NameFacts | null
  problem: string | null
  /** What this computer found under each name. */
  found: Record<string, Found>
  sheet: NameSheet | null
  /** Null until somebody looked. */
  near: Near[] | null
  /** A change is on its way. */
  busy: boolean
}
const NOTHING: State = { facts: null, problem: null, found: {}, sheet: null, near: null, busy: false }
export const useNames = create<State>(() => NOTHING)
const { getState: get, setState: set } = useNames
const here = () => useApp.getState().device

useApp.subscribe((now, before) => {
  if (now.device?.id !== before.device?.id) set(NOTHING)
})

export async function loadNames() {
  const device = here()
  if (!device) return
  try {
    const text = await backend.tool({ id: device.id, as: null }, 'names-facts', [])
    if (here()?.id === device.id) set({ facts: readNames(text), problem: null })
  } catch (e) {
    if (here()?.id === device.id && toSshError(e).kind !== 'stopped') set({ problem: toSshError(e).message })
  }
}

/** Asks the network for a name, from this computer. The device has no part in it, apart from its answer. */
export async function findName(name: string): Promise<FoundName | null> {
  const device = here()
  if (!backend.findName || get().found[name] === 'asking') return null
  set((s) => ({ found: { ...s.found, [name]: 'asking' } }))
  const answer = await backend.findName(name).catch((): FoundName => ({ addresses: [], millis: 0 }))
  if (here()?.id === device?.id) set((s) => ({ found: { ...s.found, [name]: answer } }))
  return answer
}

/** The device at home that answers to a name now, or null. */
export async function whoHas(name: string): Promise<string | null> {
  const text = await backend.tool({ id: here()!.id, as: null }, 'name-ask', [name])
  return text.trim().split(/\s+/)[0] || null
}

export async function lookAround() {
  const device = here()
  const text = await backend.tool({ id: device!.id, as: null }, 'names-near', []).catch(() => '')
  if (here()?.id === device?.id) set({ near: readNear(text) })
}

export function openNameSheet(sheet: NameSheet) {
  set({ sheet })
  if (sheet.at !== 'own') void lookAround()
}
export const closeNameSheet = () => set({ sheet: null })
export function showNames() {
  goToPage('names')
}

/** Gives another device a name, or changes or deletes it. Gives back what went wrong, or null. */
export async function setHandName(was: string | null, name: string, address: string): Promise<string | null> {
  const device = here()
  if (get().busy) return null
  set({ busy: true })
  try {
    await onDevice(admin(), (on) => backend.tool(on, 'name-set', [was ?? '', name, address]))
  } catch (e) {
    const { kind, message } = toSshError(e)
    return kind === 'stopped' ? '' : message
  } finally {
    if (here()?.id === device?.id) set({ busy: false })
  }
  await loadNames()
  if (name) void findName(name)
  return null
}

export async function dropHandName({ name, address }: HandName) {
  const no = await setHandName(name, '', '')
  if (no) refused({ kind: 'other', message: no })
  else if (no === null) tell({ text: `${name} no longer leads to ${address}.`, action: { label: 'Undo', run: () => void setHandName(null, name, address).then((e) => { if (e) refused({ kind: 'other', message: e }) }) } })
}

export async function startAvahi() {
  try {
    await onDevice(admin(), (on) => backend.tool(on, 'unit', ['start', 'avahi-daemon.service']))
    await onDevice(admin(), (on) => backend.tool(on, 'unit', ['on', 'avahi-daemon.service']))
  } catch (e) {
    refused(e)
  }
  await loadNames()
}

/** Whether this computer comes in under the name of the device, which then has to change here too. */
export const comesByName = (own: string) => {
  const device = here()
  return (device?.address ?? device?.target)?.toLowerCase() === `${own}${LOCAL}`
}

/** Gives the device itself another name. True once it has it and this computer still gets in. */
export async function renameDevice(name: string): Promise<boolean> {
  const device = here()
  const own = get().facts?.own
  if (!device || !own || get().busy) return false
  const byName = comesByName(own)
  const fresh = bareName(name)
  if (!(await guard({
    title: `Call this device ${name}?`,
    button: 'Change the name',
    points: [
      `${own}${LOCAL} stops working. Bookmarks, shared folders and other computers need ${name} from then on.`,
      ...(byName ? [`This ${COMPUTER} changes its own entry for the device. Open Terminals close.`] : []),
      `If this ${COMPUTER} can’t find the device under its new name, the device takes the old one back after 30 seconds.`,
    ],
  }))) return false
  set({ busy: true })
  try {
    await onDevice(admin(), (on) => backend.tool(on, 'host-name', [own, fresh]))
    if (byName) await follow(name)
    tell({ text: `The device is called ${name} now.` })
    return true
  } catch (e) {
    refused(e)
    return false
  } finally {
    if (here()?.id === device.id) {
      set({ busy: false, found: {} })
      void loadNames()
      void refresh()
    }
  }
}

/** The saved device leads to the new name from now on. It stays the same device, with its password and windows. */
async function follow(target: string) {
  const device = here()!
  const s = await backend.deviceSettings(device.id)
  const fromConfig = device.id.startsWith('config:')
  await backend.editDevice(device.id, { name: device.name === device.target ? '' : device.name, target, user: fromConfig ? s.user : device.user, port: fromConfig ? s.port : device.port }, null)
  await loadDevices()
  const now = useApp.getState().devices?.find((d) => d.id === device.id)
  if (!now || here()?.id !== device.id) return
  const { sheet } = get()
  useApp.setState({ device: now })
  // The pages begin anew with the changed device.
  set({ sheet })
  goToPage('names')
}

// ---- a domain of one's own ----

/** Asks where a domain leads, what address the home has on the internet, and if a visitor from there gets in. */
export async function lookAtDomain(host: string, http: number, https: number): Promise<DomainFacts | string> {
  try {
    return readDomain(await backend.tool({ id: here()!.id, as: null }, 'domain-look', [host, String(http), String(https)]))
  } catch (e) {
    return toSshError(e).message
  }
}
