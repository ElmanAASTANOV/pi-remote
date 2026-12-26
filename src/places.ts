/**
 * Where the items on the desktop lie. A place counts in steps, one item wide or high, from the top right corner,
 * so it still fits after a change of the window or the text size. This Mac keeps the places, for each device and folder.
 */
import { create } from 'zustand'

export interface Place { col: number; row: number }
export type Places = Record<string, Place>
/** How far the last place is from the corner, and how many rows are filled before the next column starts. */
export interface Room { col: number; row: number; rows: number }

const KEY = 'desktopPlaces'
const NONE: Places = {}

function load(): Record<string, Places> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

const usePlaces = create<{ all: Record<string, Places> }>(() => ({ all: typeof localStorage === 'undefined' ? {} : load() }))
const keyOf = (device: string, folder: string) => `${device} ${folder}`

export const useSavedPlaces = (device: string | undefined, folder: string | null): Places =>
  usePlaces((s) => (device && folder && s.all[keyOf(device, folder)]) || NONE)

/** Null forgets them, and the items line up by name again. */
export function savePlaces(device: string, folder: string, places: Places | null) {
  const { [keyOf(device, folder)]: _, ...all } = usePlaces.getState().all
  if (places) all[keyOf(device, folder)] = places
  usePlaces.setState({ all })
  localStorage.setItem(KEY, JSON.stringify(all))
}

/** An item keeps its place under a new name. */
export function placeRenamed(device: string | undefined, folder: string, from: string, to: string) {
  const places = device && usePlaces.getState().all[keyOf(device, folder)]
  if (!places || !Object.hasOwn(places, from)) return
  const { [from]: place, ...rest } = places
  savePlaces(device, folder, { ...rest, [to]: place! })
}

const covers = (a: Place, b: Place, near: number) => Math.abs(a.col - b.col) < near && Math.abs(a.row - b.row) < near
const inside = (p: Place, room: Room) => p.col >= 0 && p.row >= 0 && p.col <= room.col && p.row <= room.row

/** Gives every item a place: its own if it has one that is in sight, or the next free one. */
export function layOut(names: string[], saved: Places, room: Room): Map<string, Place> {
  const out = new Map<string, Place>()
  for (const name of names) if (Object.hasOwn(saved, name) && inside(saved[name]!, room)) out.set(name, saved[name]!)
  const taken = [...out.values()]
  let next = 0
  for (const name of names) {
    if (out.has(name)) continue
    let place: Place
    do {
      place = { col: Math.floor(next / room.rows), row: next % room.rows }
      next++
    } while (taken.some((t) => covers(t, place, 0.9)))
    out.set(name, place)
  }
  return out
}

/** Where a moved item comes to rest: inside the desktop, and next to an item it would cover. */
export function settle(want: Place, others: Place[], room: Room): Place {
  const place = { col: Math.min(Math.max(want.col, 0), Math.max(room.col, 0)), row: Math.min(Math.max(want.row, 0), Math.max(room.row, 0)) }
  if (!others.some((o) => covers(o, place, 0.7))) return place
  let best: Place | null = null
  const far = (p: Place) => Math.hypot(p.col - place.col, p.row - place.row)
  for (let col = 0; col <= room.col; col++) {
    for (let row = 0; row < room.rows; row++) {
      const p = { col, row }
      if ((!best || far(p) < far(best)) && !others.some((o) => covers(o, p, 0.9))) best = p
    }
  }
  return best ?? place
}
