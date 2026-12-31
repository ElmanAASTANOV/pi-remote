/** Divides, formats, opens and ejects disks. The device itself checks again that the system does not run from them. */
import { create } from 'zustand'
import { list, say } from './language'
import { backend, toSshError } from './backend'
import { bytes } from './format'
import { guard, refused, type Danger } from './guard'
import { admin } from './manager'
import { readDiskFacts, type DiskDetails, type DiskFacts, type DiskPart, type FileSystem, type Gap } from './probe/disks'
import { FULL, moodOf, readHealth, tooHot, type Health, type Mood } from './probe/health'
import type { DeviceInfo, Disk, Volume } from './probe/read'
import { ask, fileName, onDevice, openApp, refresh, tell, useApp } from './store'
import type { IconName } from './ui/icons'

export type DisksPlace = { at: 'disk'; name: string | null } | { at: 'setup'; name: string | null } | { at: 'shares'; /** Shares this folder. */ folder?: string }
interface State {
  facts: DiskFacts | null
  problem: string | null
  /** What the window shows: a disk from close up, the way to set up a new one, or the shared folders. */
  place: DisksPlace
  /** By the name of the disk. */
  health: Record<string, Health>
  /** The device wants a password before it asks the disks about their health. */
  healthLocked: boolean
  /** It asks them right now, or gets the program for it. */
  asking: boolean
  /** The disk or part with a change on its way, and what happens to it. */
  busy: { name: string; text: string } | null
}
const NOTHING: State = { facts: null, problem: null, place: { at: 'disk', name: null }, health: {}, healthLocked: false, asking: false, busy: null }
export const useDisks = create<State>(() => NOTHING)
const { getState: get, setState: set } = useDisks
const here = () => useApp.getState().device

useApp.subscribe((now, before) => {
  if (now.device?.id !== before.device?.id) set(NOTHING)
})

export const goToDisks = (place: DisksPlace) => set({ place })
export function openDisks(place: DisksPlace = get().place) {
  set({ place })
  openApp('disks')
}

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

// ---- health

/** Asks the disks how they are. Unless `loud`, a device that wants a password for that is left alone. */
export async function loadHealth(loud = false) {
  const device = here()
  if (!device || get().asking || !get().facts?.canAsk) return
  set({ asking: true })
  try {
    const run = (on: Parameters<typeof backend.tool>[0]) => backend.tool(on, 'disk-health', ['ask'])
    const text = await (loud ? onDevice(admin(), run) : run({ id: device.id, as: admin() }))
    if (here()?.id === device.id) set({ health: readHealth(text), healthLocked: false })
  } catch (e) {
    if (here()?.id !== device.id) return
    if (loud) refused(e)
    else set({ healthLocked: true })
  } finally {
    if (here()?.id === device.id) set({ asking: false })
  }
}

/** smartctl is no part of a fresh system. Nothing gets installed without a yes. */
export function getHealthProgram() {
  ask({
    title: say('health.installSmart'), text: say('health.installSmartText'),
    answers: [{ label: say('health.cancel') }, { label: say('health.installIt'), run: () => void (async () => {
      set({ asking: true })
      try {
        await onDevice(admin(), (on) => backend.tool(on, 'disk-health', ['install']))
        await loadDisks()
      } catch (e) {
        refused(e)
      }
      set({ asking: false })
      await loadHealth(true)
    })() }],
  })
}

/** What is known about a disk right now. An answer that belongs to another disk of the same name does not count. */
export function healthOf(d: DiskDetails, all = get().health): { mood: Mood | null; heat: number | null; hot: boolean; health: Health | null } {
  const health = all[d.name]?.id === d.id ? all[d.name]! : null
  const heat = d.heat ?? health?.heat ?? null
  return { mood: moodOf(health ?? undefined, d.worn), heat, hot: heat !== null && tooHot(heat, d.kind), health }
}

/** The parts of a disk that have hardly any room left. */
export const fullParts = (d: DiskDetails) => [...d.parts, ...(d.whole ? [d.whole] : [])].filter((p) => p.used !== null && p.used / p.size >= FULL && !p.mount?.startsWith('/boot'))

/** What the owner of a disk should know about it, the worst first. */
export function warningsOf(d: DiskDetails, all = get().health): string[] {
  const { mood, heat, hot } = healthOf(d, all)
  return [
    ...(mood === 'failing' ? [say('health.failing')] : mood === 'aging' ? [say('health.aging')] : []),
    ...(hot ? [say('health.tooHot', { heat: Math.round(heat!) })] : []),
    ...fullParts(d).map((p) => say('health.almostFull', { name: p.mount === '/' ? say('physicalDisk.system') : nameOf(p), free: bytes(p.size - p.used!) })),
  ]
}

/** How full a disk is, by all of its open parts. Null if none is open. */
export function fillOf(disk: Pick<Disk, 'name'> & { parts: (Pick<Disk['parts'][number], 'name' | 'mount' | 'size'> & { used?: number | null })[] }, volumes: Volume[]): { used: number; free: number; part: number } | null {
  const mine = volumes.filter((v) => v.source === `/dev/${disk.name}` || disk.parts.some((p) => v.source === `/dev/${p.name}` || (p.mount !== null && p.mount === v.mount)))
  const [used, free] = [mine.reduce((n, v) => n + v.used, 0), mine.reduce((n, v) => n + v.free, 0)]
  if (mine.length) return { used, free, part: used / Math.max(1, used + free) }
  // A part that was opened a moment ago is not among the volumes yet.
  const open = disk.parts.filter((p) => p.mount && typeof p.used === 'number')
  const [size, full] = [open.reduce((n, p) => n + p.size, 0), open.reduce((n, p) => n + p.used!, 0)]
  return open.length ? { used: full, free: size - full, part: full / Math.max(1, size) } : null
}

export interface NewPart { kind: FileSystem; label: string }
type What = 'mount' | 'unmount' | 'auto' | 'manual' | 'eject' | 'format' | 'rename' | 'delete' | 'add' | 'erase' | 'setup' | 'grow'

async function change(what: What, on: { name: string; id: string }, text: string, done: string | null, made?: Partial<NewPart>, gap?: { start: number; length: number }): Promise<boolean> {
  if (get().busy) return false
  const { info } = useApp.getState()
  set({ busy: { name: on.name, text } })
  let worked = true
  try {
    await onDevice(admin(), (d) => backend.tool(d, 'disk', [what, on.name, on.id, made?.kind ?? '', made?.label ?? '', info!.user, gap ? String(gap.start) : '', gap ? String(gap.length) : '']))
    if (done) tell({ text: done })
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
export const ejectDisk = (d: DiskDetails) => change('eject', d, say('disks.ejecting'), say('disks.canUnplugNow')).then((done) => { if (done) goToDisks({ at: 'disk', name: null }) })

const sure = async (danger: Danger, run: () => Promise<boolean>) => (await guard(danger)) && run()

export const formatPart = (p: DiskPart, to: NewPart) => sure(
  { title: say('disks.format', { nameOf: nameOf(p) }), button: say('disks.formatIt'), type: nameOf(p), points: [LOST, ...held(p)] },
  () => change('format', p, say('disks.formatting'), say('disks.isReady', { label: to.label }), to))

export const deletePart = (p: DiskPart) => sure(
  { title: say('disks.deletePart', { nameOf: nameOf(p) }), button: say('disks.deleteIt'), type: nameOf(p), points: [LOST, ...held(p), say('disks.placeDiskBecomesFree')] },
  () => change('delete', p, say('disks.deleting'), say('disks.gonePlaceFree', { nameOf: nameOf(p) })))

/** What is on a disk, as far as anybody can tell without opening it. */
export const contentsOf = (d: DiskDetails) => {
  const parts = d.whole ? [d.whole] : d.parts
  if (!parts.length) return say(d.table ? 'disks.hasTableNoParts' : 'disks.nothingOnIt')
  return say('disks.onItNow', { value: list(parts.map((p) => (p.used !== null ? say('disks.partInUse', { name: nameOf(p), size: bytes(p.size), used: bytes(p.used) }) : p.type ? say('disks.partClosed', { name: nameOf(p), size: bytes(p.size) }) : say('disks.partEmpty', { name: nameOf(p), size: bytes(p.size) })))) })
}
const goesAway = (d: DiskDetails): Danger => ({
  title: say('disks.eraseWhole', { label: d.label }), button: say('disks.eraseEverything'), type: d.name,
  points: [say('disks.calledDevice', { value: [d.model, bytes(d.size)].filter(Boolean).join(', '), name: d.name }), contentsOf(d), LOST],
})
export const eraseDisk = (d: DiskDetails, to: NewPart) => sure(goesAway(d), () => change('erase', d, say('disks.erasing'), say('disks.isReady', { label: to.label }), to))

/** Erases a disk, formats it, opens it, and opens it again at each start. Gives back its folder. The page says that it is ready, so no note does. */
export async function setUpDisk(d: DiskDetails, to: NewPart): Promise<string | null> {
  if (!(await sure(goesAway(d), () => change('setup', d, say('disks.settingUp'), null, to)))) return null
  return get().facts?.disks.find((x) => x.name === d.name)?.parts.find((p) => p.mount)?.mount ?? null
}
/** Disks that nobody has to keep as they are: the system runs from none of them. */
export const spareDisks = (f: DiskFacts) => f.disks.filter((d) => !d.system && !d.readOnly)
/** What a new disk can be for: it stays here, or it also goes to other computers. */
export const purposesOf = (f: DiskFacts): FileSystem[] => [...f.kinds.filter((k) => k === 'ext4'), ...(['exfat', 'vfat'] as const).filter((k) => f.kinds.includes(k)).slice(0, 1)]
/** Fresh from the shop: no parts, and no files. */
export const isNew = (d: DiskDetails) => !d.system && !d.readOnly && !d.parts.length && !d.whole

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
