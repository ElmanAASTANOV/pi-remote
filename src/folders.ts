/** All folders and Trash lists we have seen on the device, shared by the desktop and all Files windows. */
import { useMemo } from 'react'
import { create } from 'zustand'
import { backend, type Entry, type Folder, type TrashItem } from './backend'
import { clashes, holdsUp, layOver, type Change, type Edit } from './changes'
import { onDevice } from './store'

type As = string | null
interface Known<T> { value: T; asked: number }
interface TrashChange { id: number; as: As; names: string[] | null; done: number | null }

interface State {
  known: Record<string, Known<Folder>>
  changes: Change[]
  trash: Record<string, Known<TrashItem[]>>
  trashChanges: TrashChange[]
}

const EMPTY: State = { known: {}, changes: [], trash: {}, trashChanges: [] }
export const useFolders = create<State>(() => EMPTY)
const { getState: get, setState: set } = useFolders

/** Goes up with every question and every finished change, so we can tell which came first. */
let count = 0
let next = 1
/** Files may have changed on the device at this point. */
let changedAt = 0
const flying = new Map<string, { asked: number; answer: Promise<Folder> }>()
const keyOf = (as: As, path: string) => `${as ?? ''}:${path}`

export function forgetFolders() {
  flying.clear()
  set(EMPTY)
}

export const listingsAreOld = () => void (changedAt = ++count)

/** Changes that every listing we hold already has. */
const stillNeeded = (known: State['known'], changes: Change[]) =>
  changes.filter((c) => c.done === null || Object.values(known).some((k) => k.value.path === c.folder && k.asked < c.done!))

function keep(as: As, path: string, folder: Folder, asked: number) {
  set((s) => {
    const known = { ...s.known }
    for (const key of new Set([keyOf(as, path), keyOf(as, folder.path)])) {
      if ((known[key]?.asked ?? -1) < asked) known[key] = { value: folder, asked }
    }
    return { known, changes: stillNeeded(known, s.changes) }
  })
}

/** Asks the device for a folder. Windows that show the same one share the question. */
export async function readFolder(as: As, path: string): Promise<Folder> {
  const key = keyOf(as, path)
  const same = flying.get(key)
  if (same && same.asked > changedAt) return same.answer
  const holding = get().changes.filter((c) => holdsUp(c, path)).map((c) => c.settled)
  const asked = ++count
  const answer = Promise.all(holding).then(async () => {
    const at = holding.length ? ++count : asked
    const folder = await onDevice(as, (on) => backend.listFolder(on, path))
    keep(as, path, folder, at)
    return folder
  })
  flying.set(key, { asked, answer })
  const land = () => void (flying.get(key)?.answer === answer && flying.delete(key))
  answer.then(land, land)
  return answer
}

/** For a folder that is not there yet but will be made when something is put into it. */
export const keepEmpty = (as: As, path: string) => keep(as, path, { path, writable: true, helper: null, entries: [], more: false }, ++count)

export const folderNow = (as: As, path: string): (Folder & { waiting: ReadonlySet<string> }) | null => {
  const known = get().known[keyOf(as, path)]
  return known ? { ...known.value, ...layOver(known.value.entries, known.asked, get().changes.filter((c) => c.folder === known.value.path)) } : null
}

/** The folder as it will be once all changes on their way are done. Null if we never saw it. */
export function useFolder(as: As, path: string | null) {
  const known = useFolders((s) => (path === null ? undefined : s.known[keyOf(as, path)]))
  const changes = useFolders((s) => s.changes)
  return useMemo(
    () => (known ? { ...known.value, ...layOver(known.value.entries, known.asked, changes.filter((c) => c.folder === known.value.path)) } : null),
    [known, changes],
  )
}

/** Waits until `path` itself is as the screen shows it. */
export const settledAt = (path: string) => Promise.all(get().changes.filter((c) => holdsUp(c, path)).map((c) => c.settled)).then(() => {})

/**
 * Shows an edit at once and sends it. Edits of the same files go one after the other. `run` may give back a smaller
 * edit, if the device did only a part. If it fails, the screen goes back.
 */
export async function edit(folder: string, change: Edit, paths: string[], run: () => Promise<Edit | void>): Promise<void> {
  const before = get().changes.filter((c) => clashes(c, paths)).map((c) => c.settled)
  const id = next++
  const work = Promise.all(before).then(run)
  const settled = work.catch(() => {})
  set((s) => ({ changes: [...s.changes, { id, folder, edit: change, paths, done: null, settled }] }))
  try {
    const less = await work
    const done = ++count
    set((s) => ({ changes: stillNeeded(s.known, s.changes.map((c) => (c.id === id ? { ...c, edit: less ?? c.edit, done } : c))) }))
  } catch (e) {
    set((s) => ({ changes: s.changes.filter((c) => c.id !== id) }))
    throw e
  }
}

/** Takes what we know about a folder, and all in it, over to its new name. Gives back a way to undo that. */
export function moveKnown(from: string, to: string): () => void {
  const move = (a: string, b: string) => set((s) => ({
    known: Object.fromEntries(Object.entries(s.known).map(([key, k]) => {
      const { path } = k.value
      if (path !== a && !path.startsWith(`${a}/`)) return [key, k]
      const moved = b + path.slice(a.length)
      return [keyOf(key.slice(0, key.indexOf(':')) || null, moved), { ...k, value: { ...k.value, path: moved } }]
    })),
  }))
  move(from, to)
  return () => move(to, from)
}

/** A new folder is empty, so it can open at once. */
export function knowNew(as: As, path: string): () => void {
  const key = keyOf(as, path)
  set((s) => ({ known: { ...s.known, [key]: { value: { path, writable: true, helper: null, entries: [], more: false }, asked: 0 } } }))
  return () => set((s) => ({ known: Object.fromEntries(Object.entries(s.known).filter(([k]) => k !== key)) }))
}

export function newEntry(kind: 'file' | 'folder', name: string, owner: string, now: number): Entry {
  return { name, kind, target: null, targetKind: null, mode: kind === 'folder' ? '755' : '644', size: 0, modified: now, owner, group: owner, usable: true, filled: false }
}

// ---- the Trash

const trashOver = (known: Known<TrashItem[]> | undefined, changes: TrashChange[], as: As) => {
  if (!known) return null
  const gone = changes.filter((c) => c.as === as && (c.done === null || c.done > known.asked))
  return gone.length ? known.value.filter((i) => !gone.some((c) => c.names === null || c.names.includes(i.trashName))) : known.value
}

export async function readTrash(as: As): Promise<void> {
  const asked = ++count
  const items = await onDevice(as, (on) => backend.listTrash(on))
  set((s) => {
    const key = keyOf(as, '')
    if ((s.trash[key]?.asked ?? -1) > asked) return s
    return { trash: { ...s.trash, [key]: { value: items, asked } }, trashChanges: s.trashChanges.filter((c) => c.as !== as || c.done === null || c.done > asked) }
  })
}

/** What lies in the Trash of a user, without what is on its way out. */
export function useTrash(as: As): TrashItem[] | null {
  const known = useFolders((s) => s.trash[keyOf(as, '')])
  const changes = useFolders((s) => s.trashChanges)
  return useMemo(() => trashOver(known, changes, as), [known, changes, as])
}

/** Takes items off the list at once. `run` may give back the names that had to stay. Without names, all go. */
export async function leaveTrash(as: As, names: string[] | null, run: () => Promise<string[] | void>): Promise<void> {
  const id = next++
  set((s) => ({ trashChanges: [...s.trashChanges, { id, as, names, done: null }] }))
  try {
    const stayed = await run()
    set((s) => ({ trashChanges: s.trashChanges.map((c) => (c.id === id ? { ...c, names: stayed?.length ? (names?.filter((n) => !stayed.includes(n)) ?? []) : names, done: ++count } : c)) }))
  } catch (e) {
    set((s) => ({ trashChanges: s.trashChanges.filter((c) => c.id !== id) }))
    throw e
  }
}
