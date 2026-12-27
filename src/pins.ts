/** The favourite folders in the sidebar of Files. This Mac keeps them, for each device. */
import { create } from 'zustand'
import { isWithin } from './files'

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
