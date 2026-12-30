/** Which files the user gave to an app from the Store, beside those it may use anyway. This computer remembers it for each user of each device. */
import { useThere } from './apps'
import { isWithin, joinPath } from './files'

interface Given { /** The one it works with, if that is not the usual one. */ used?: string; picked?: string[] }
const KEY = 'appFiles'

function load(): Record<string, Given> {
  const parse = (key: string) => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}
    } catch {
      return {}
    }
  }
  const now = parse(KEY)
  // Until version 0.20 Tasks was a part of Pi Remote and kept its place here.
  const old: Record<string, string> = parse('tasksPlace')
  if (!Object.keys(old).length) return now
  const all = { ...Object.fromEntries(Object.entries(old).map(([board, path]) => [`${board}/tasks`, { used: path, picked: [path] }])), ...now }
  localStorage.setItem(KEY, JSON.stringify(all))
  localStorage.removeItem('tasksPlace')
  return all
}
let all = load()

const keyOf = (device: string, as: string | null, app: string) => `${device}/${as ?? ''}/${app}`
export const givenTo = (device: string, as: string | null, app: string): Given => all[keyOf(device, as, app)] ?? {}

function save(key: string, given: Given) {
  all = { ...all, [key]: given }
  if (!given.used && !given.picked?.length) delete all[key]
  localStorage.setItem(KEY, JSON.stringify(all))
}

/** The user chose this file, so the app may change it from now on. */
export function give(device: string, as: string | null, app: string, path: string) {
  const { picked = [], ...rest } = givenTo(device, as, app)
  save(keyOf(device, as, app), { ...rest, picked: [...picked.filter((p) => p !== path), path].slice(-50) })
}
export const chooseFile = (device: string, as: string | null, app: string, path: string | null) => save(keyOf(device, as, app), { ...givenTo(device, as, app), used: path ?? undefined })
export const forgetFiles = (device: string, app: string) => Object.keys(all).filter((k) => k.startsWith(`${device}/`) && k.endsWith(`/${app}`)).forEach((k) => save(k, {}))

/** `~` is the home folder of the user. Null if it is no whole path. */
export function wholePath(path: string, home: string): string | null {
  const whole = path === '~' ? home : path.startsWith('~/') ? joinPath(home, path.slice(2)) : path
  return whole.startsWith('/') && !whole.includes('\0') && !whole.split('/').some((p) => p === '..' || p === '.') ? whole.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1') : null
}

/** Does `may` in app.toml, or the user, let this app use the file? */
export function mayUse(may: string[], given: Given, home: string, path: string, change: boolean): boolean {
  if (given.picked?.includes(path)) return true
  return may.some((m) => {
    const [how, place] = [m.slice(0, m.indexOf(':')), m.slice(m.indexOf(':') + 1)]
    const at = (how === 'change' || (how === 'read' && !change)) && wholePath(place, home)
    return !!at && isWithin(path, at)
  })
}

/** An app keeps its file after that, or a folder above it, gets a new name or place in Files. */
export function appFilesRenamed(device: string, as: string | null, home: string | null, from: string, to: string) {
  const moved = (path: string) => (isWithin(path, from) ? to + path.slice(from.length) : path)
  // The usual file of an app is the one that its app.toml names.
  if (home) for (const { id, may } of useThere.getState().apps) {
    const usual = may.filter((m) => m.startsWith('change:')).map((m) => wholePath(m.slice(7), home)).find((p) => p && isWithin(p, from) && /\.[^/]+$/.test(p))
    const given = givenTo(device, as, id)
    if (usual && !given.used) { give(device, as, id, moved(usual)); chooseFile(device, as, id, moved(usual)) }
  }
  for (const [key, { used, picked = [] }] of Object.entries(all)) {
    if (key.startsWith(`${device}/`)) save(key, { used: used && moved(used), picked: picked.map(moved) })
  }
}
