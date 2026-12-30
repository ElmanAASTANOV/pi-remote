/** The favourite folders in Files. This Mac keeps them, for each device. */
import { create } from 'zustand'
import { isWithin } from './files'
import { fileName, tell, useApp } from './store'
import type { IconName } from './ui/icons'

const KEY = 'filesPins'

function load(): Record<string, string[]> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

export const usePins = create<{ all: Record<string, string[]> }>(() => ({ all: load() }))

/** What a new device starts with. */
export const usualPins = (home: string | null) => [...(home ? [`${home === '/' ? '' : home}/Desktop`, home] : []), '/etc', '/var/log']

/** Null goes back to the usual ones. */
export function savePins(device: string, pins: string[] | null) {
  const { [device]: _, ...all } = usePins.getState().all
  if (pins) all[device] = [...new Set(pins)]
  usePins.setState({ all })
  localStorage.setItem(KEY, JSON.stringify(all))
}

export const pinsOf = (device: string, home: string | null) => usePins.getState().all[device] ?? usualPins(home)

/** A favourite stays one when it, or a folder above it, gets a new name or place. */
export function pinsRenamed(device: string, from: string, to: string) {
  const pins = usePins.getState().all[device]
  if (pins?.some((p) => isWithin(p, from))) savePins(device, pins.map((p) => (isWithin(p, from) ? to + p.slice(from.length) : p)))
}

/** Moves one to another place in the list. */
export function reorder(pins: string[], from: number, to: number): string[] {
  const next = pins.toSpliced(from, 1)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, pins[from]!)
  return next
}

const SIGNS: Record<string, IconName> = { desktop: 'desktop', pictures: 'picture', photos: 'picture', downloads: 'download', logs: 'log', log: 'log', etc: 'gear' }
const NAMES: Record<string, string> = { '/etc': 'Configuration', '/var/log': 'Logs' }
export const pinName = (path: string) => NAMES[path] ?? (fileName(path) || path)
export const pinSign = (path: string, home: string | null): IconName => (path === home ? 'home' : (SIGNS[fileName(path).toLowerCase()] ?? 'folder'))

/** Adds folders to the end of the favourites. */
export function addPins(paths: string[]) {
  const { device, home } = useApp.getState()
  if (!device) return
  const old = pinsOf(device.id, home)
  const fresh = paths.filter((p) => !old.includes(p))
  if (!fresh.length) return tell({ text: `${paths.length === 1 ? fileName(paths[0]!) || paths[0] : 'All of them'} ${paths.length === 1 ? 'is' : 'are'} already in the favourites.` })
  savePins(device.id, [...old, ...fresh])
}

export function removePin(path: string) {
  const { device, home } = useApp.getState()
  if (!device) return
  const old = pinsOf(device.id, home)
  savePins(device.id, old.filter((p) => p !== path))
  tell({ text: `${pinName(path)} is no longer in the favourites. The folder itself stays.`, action: { label: 'Undo', run: () => savePins(device.id, old) } })
}
