/** Divides, formats, opens and ejects disks. The device itself checks again that the system does not run from them. */
import { create } from 'zustand'
import { say } from './language'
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
const LOST = say('disks.everythingGoneGoodDoes')
const held = (p: DiskPart) => (p.used ? [say('disks.holdsRightNow', { used: bytes(p.used) })] : [])

export const mountPart = (p: DiskPart) => change('mount', p, say('disks.opening'), say('disks.isOpen', { nameOf: nameOf(p) }))
export const unmountPart = (p: DiskPart) => change('unmount', p, say('disks.closing'), say('disks.isClosed', { nameOf: nameOf(p) }))
export const setAlways = (p: DiskPart, to: boolean) => change(to ? 'auto' : 'manual', p, say('disks.saving'), to ? say('disks.deviceOpensEachStart', { nameOf: nameOf(p) }) : say('disks.deviceNoLongerOpens', { nameOf: nameOf(p) }))
export const renamePart = (p: DiskPart, label: string) => change('rename', p, say('disks.renaming'), say('disks.nowCalled', { label }), { label })
export const ejectDisk = (d: DiskDetails) => change('eject', d, say('disks.ejecting'), say('disks.canUnplugNow')).then((done) => { if (done) openDisk(null) })

const sure = async (danger: Danger, run: () => Promise<boolean>) => (await guard(danger)) && run()

export const formatPart = (p: DiskPart, to: NewPart) => sure(
  { title: say('disks.format', { nameOf: nameOf(p) }), button: say('disks.formatIt'), type: nameOf(p), points: [LOST, ...held(p)] },
  () => change('format', p, say('disks.formatting'), say('disks.isReady', { label: to.label }), to))

export const deletePart = (p: DiskPart) => sure(
  { title: say('disks.deletePart', { nameOf: nameOf(p) }), button: say('disks.deleteIt'), type: nameOf(p), points: [LOST, ...held(p), say('disks.placeDiskBecomesFree')] },
  () => change('delete', p, say('disks.deleting'), say('disks.gonePlaceFree', { nameOf: nameOf(p) })))

export const eraseDisk = (d: DiskDetails, to: NewPart) => sure(
  { title: say('disks.eraseWhole', { label: d.label }), button: say('disks.eraseEverything'), type: d.name, points: [say('disks.calledDevice', { value: [d.model, bytes(d.size)].filter(Boolean).join(', '), name: d.name }), LOST, ...(d.parts.length > 1 ? [say('disks.allPartsGo', { n: d.parts.length, value: d.parts.map(nameOf).join(', ') })] : [])] },
  () => change('erase', d, say('disks.erasing'), say('disks.isReady', { label: to.label }), to))

export const addPart = (d: DiskDetails, gap: Pick<Gap, 'start' | 'length'>, to: NewPart) => change('add', d, say('disks.makingPart'), say('disks.isReady', { label: to.label }), to, gap)

export const growPart = (p: DiskPart, d: DiskDetails, by: number) => sure(
  { title: d.system ? say('disks.growSystem', { size: bytes(by) }) : say('disks.growPart', { name: nameOf(p), size: bytes(by) }), button: say('disks.makeLarger'), points: [
    say('disks.takesFreeSpaceRight'),
    ...(d.system ? [say('disks.deviceRunsFromRight')] : [say('disks.dontUnplugDiskUntil')]),
    say('disks.appCantMakeSmaller'),
  ] },
  () => change('grow', p, say('disks.growing'), d.system ? say('disks.grownSystem', { size: bytes(by) }) : say('disks.grownPart', { name: nameOf(p), size: bytes(by) })))

/** For places that know a disk only by its name. The device tells the rest first. */
export async function ejectByName(name: string) {
  await loadDisks()
  const disk = get().facts?.disks.find((d) => d.name === name)
  if (disk) await ejectDisk(disk)
  else tell({ bad: true, text: get().problem ?? say('disks.diskNoLongerThere') })
}

/** Opens a part and gives back its folder. */
export async function openPart(name: string): Promise<string | null> {
  const find = () => get().facts?.disks.flatMap((d) => [...d.parts, ...(d.whole ? [d.whole] : [])]).find((p) => p.name === name)
  await loadDisks()
  const part = find()
  if (!part) return tell({ bad: true, text: get().problem ?? say('disks.diskNoLongerThere') }), null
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
