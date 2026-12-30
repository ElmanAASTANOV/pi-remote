/** Divides, formats, opens and ejects disks. The device itself checks again that the system does not run from them. */
import { create } from 'zustand'
import { backend, toSshError } from './backend'
import { bytes } from './format'
import { guard, refused, type Danger } from './guard'
import { admin } from './manager'
import { readDiskFacts, type DiskDetails, type DiskFacts, type DiskPart, type FileSystem, type Gap } from './probe/disks'
import type { DeviceInfo, Volume } from './probe/read'
import { fileName, onDevice, refresh, tell, useApp } from './store'
import type { IconName } from './ui/icons'

interface State {
  facts: DiskFacts | null
  problem: string | null
  /** The disk that the Storage page shows from close up. */
  open: string | null
  /** The disk or part with a change on its way, and what happens to it. */
  busy: { name: string; text: string } | null
}
const NOTHING: State = { facts: null, problem: null, open: null, busy: null }
export const useDisks = create<State>(() => NOTHING)
const { getState: get, setState: set } = useDisks
const here = () => useApp.getState().device

useApp.subscribe((now, before) => {
  if (now.device?.id !== before.device?.id) set(NOTHING)
})

export const openDisk = (open: string | null) => set({ open })

export async function loadDisks() {
  const device = here()
  if (!device) return
  try {
    const facts = readDiskFacts(await backend.tool({ id: device.id, as: null }, 'disk-facts', []))
    if (here()?.id === device.id) set({ facts, problem: null })
  } catch (e) {
    if (here()?.id === device.id) set({ problem: toSshError(e).message })
  }
}

export interface NewPart { kind: FileSystem; label: string }
type What = 'mount' | 'unmount' | 'auto' | 'manual' | 'eject' | 'format' | 'rename' | 'delete' | 'add' | 'erase' | 'grow'

async function change(what: What, on: { name: string; id: string }, text: string, done: string, made?: Partial<NewPart>, gap?: { start: number; length: number }): Promise<boolean> {
  if (get().busy) return false
  const { info } = useApp.getState()
  set({ busy: { name: on.name, text } })
  let worked = true
  try {
    await onDevice(admin(), (d) => backend.tool(d, 'disk', [what, on.name, on.id, made?.kind ?? '', made?.label ?? '', info!.user, gap ? String(gap.start) : '', gap ? String(gap.length) : '']))
    tell({ text: done })
  } catch (e) {
    worked = false
    refused(e)
  }
  await loadDisks()
  set({ busy: null })
  void refresh()
  return worked
}

export const nameOf = (p: DiskPart) => p.label || p.name
const LOST = 'Everything on it is gone for good. It does not go to the Trash, and nobody can bring it back.'
const held = (p: DiskPart) => (p.used ? [`It holds ${bytes(p.used)} right now.`] : [])

export const mountPart = (p: DiskPart) => change('mount', p, 'Opening…', `${nameOf(p)} is open.`)
export const unmountPart = (p: DiskPart) => change('unmount', p, 'Closing…', `${nameOf(p)} is closed.`)
export const setAlways = (p: DiskPart, to: boolean) => change(to ? 'auto' : 'manual', p, 'Saving…', to ? `The device opens ${nameOf(p)} at each start.` : `The device no longer opens ${nameOf(p)} at each start.`)
export const renamePart = (p: DiskPart, label: string) => change('rename', p, 'Renaming…', `It is now called ${label}.`, { label })
export const ejectDisk = (d: DiskDetails) => change('eject', d, 'Ejecting…', 'You can unplug it now.').then((done) => { if (done) openDisk(null) })

const sure = async (danger: Danger, run: () => Promise<boolean>) => (await guard(danger)) && run()

export const formatPart = (p: DiskPart, to: NewPart) => sure(
  { title: `Format ${nameOf(p)}?`, button: 'Format it', type: nameOf(p), points: [LOST, ...held(p)] },
  () => change('format', p, 'Formatting…', `${to.label} is ready.`, to))

export const deletePart = (p: DiskPart) => sure(
  { title: `Delete the part ${nameOf(p)}?`, button: 'Delete it', type: nameOf(p), points: [LOST, ...held(p), 'Its place on the disk becomes free for another part.'] },
  () => change('delete', p, 'Deleting…', `${nameOf(p)} is gone, and its place is free.`))

export const eraseDisk = (d: DiskDetails, to: NewPart) => sure(
  { title: `Erase the whole ${d.label}?`, button: 'Erase everything', type: d.name, points: [`This is ${[d.model, bytes(d.size)].filter(Boolean).join(', ')}, called ${d.name} on the device.`, LOST, ...(d.parts.length > 1 ? [`All ${d.parts.length} parts go: ${d.parts.map(nameOf).join(', ')}.`] : [])] },
  () => change('erase', d, 'Erasing…', `${to.label} is ready.`, to))

export const addPart = (d: DiskDetails, gap: Pick<Gap, 'start' | 'length'>, to: NewPart) => change('add', d, 'Making the part…', `${to.label} is ready.`, to, gap)

export const growPart = (p: DiskPart, d: DiskDetails, by: number) => sure(
  { title: `Make ${d.system ? 'the system' : nameOf(p)} ${bytes(by)} larger?`, button: 'Make it larger', points: [
    'It takes the free space right behind it. Your files stay.',
    ...(d.system ? ['The device runs from it right now. If the power fails in the middle of this, it may no longer start. Copy what matters first.'] : ['Don’t unplug the disk until it is done.']),
    'The app can’t make it smaller again.',
  ] },
  () => change('grow', p, 'Growing…', `${d.system ? 'The system' : nameOf(p)} now has ${bytes(by)} more room.`))

/** For places that know a disk only by its name. The device tells the rest first. */
export async function ejectByName(name: string) {
  await loadDisks()
  const disk = get().facts?.disks.find((d) => d.name === name)
  if (disk) await ejectDisk(disk)
  else tell({ bad: true, text: get().problem ?? 'This disk is no longer there.' })
}

/** Opens a part and gives back its folder. */
export async function openPart(name: string): Promise<string | null> {
  const find = () => get().facts?.disks.flatMap((d) => [...d.parts, ...(d.whole ? [d.whole] : [])]).find((p) => p.name === name)
  await loadDisks()
  const part = find()
  if (!part) return tell({ bad: true, text: get().problem ?? 'This disk is no longer there.' }), null
  return part.mount ?? ((await mountPart(part)) ? (find()?.mount ?? null) : null)
}

// ---- the places in Files

interface Mounted { volume: Volume; name: string; icon: IconName; /** The disk to eject. */ eject: string | null }

/** Each disk under the name its owner gave it. The part that only starts the system stays out: it is a folder of the main disk. */
export function mounted(info: DeviceInfo): Mounted[] {
  return info.volumes.filter((v) => v.mount !== '/' && !v.mount.startsWith('/boot')).map((volume) => {
    const disk = info.disks.find((d) => d.parts.some((p) => p.mount === volume.mount) || volume.source === `/dev/${d.name}`)
    const label = disk?.parts.find((p) => p.mount === volume.mount)?.label
    // The disk that the system runs from stays.
    const loose = disk && !disk.parts.some((p) => p.mount === '/' || p.mount?.startsWith('/boot'))
    return { volume, name: label || fileName(volume.mount), icon: loose ? 'usb' : 'storage', eject: loose ? disk.name : null }
  })
}

/** Parts of plugged in disks that nobody opened yet. */
export const closedParts = (info: DeviceInfo) => info.disks.filter((d) => d.kind !== 'card' && !d.parts.some((p) => p.mount === '/' || p.mount?.startsWith('/boot'))).flatMap((d) => d.parts.filter((p) => p.type && !p.mount && p.type !== 'swap'))
