/** The tasks of the user, kept in one Markdown file on the device. The app reads it when it needs it, and writes it after each change. */
import { useEffect } from 'react'
import { create } from 'zustand'
import { backend, toSshError, type SshError, type Target } from './backend'
import { parentOf } from './files'
import { settledAt } from './folders'
import { emptyBoard, readBoard, writeBoard, type Change, type Doc, type Task } from './probe/tickets'
import { fileName, filesChanged, onDevice, tell, useApp } from './store'
import { boardOf, savePlace, usualPlace, useTaskPlaces } from './taskPlace'

interface Board {
  as: string | null
  /** Where it is if nobody chose another place. */
  usual: string
  path: string
  /** The file as we last read or wrote it. Null before that. */
  doc: Doc | null
  /** Null if there is no file yet. */
  version: string | null
  /** Changes that are not in the file yet. */
  waiting: Change[]
  /** The file with these changes. */
  tasks: Task[]
  /** The file is not where it was chosen to be, maybe because its disk is not plugged in. */
  gone: boolean
  locked: string | null
  trouble: string | null
}

export const useTasks = create<{ all: Record<string, Board> }>(() => ({ all: {} }))
const { getState: get, setState: set } = useTasks

const here = () => useApp.getState().device?.id
const apply = (tasks: Task[], changes: Change[]) => changes.reduce((all, change) => change(all), tasks)
/** Nothing of a device is kept once it was left. */
const put = (key: string, change: Partial<Board>) => { if (get().all[key]) set((s) => ({ all: { ...s.all, [key]: { ...s.all[key]!, ...change } } })) }

/** Work on one board goes one after the other. */
const lines = new Map<string, Promise<void>>()
function queue(key: string, work: () => Promise<void>): Promise<void> {
  const mine = (lines.get(key) ?? Promise.resolve()).then(work)
  lines.set(key, mine.catch(() => {}))
  return mine
}

/** Work that waited must not reach another device. */
function on<T>(key: string, run: (on: Target) => Promise<T>): Promise<T> {
  const board = get().all[key]
  if (!board || boardOf(here() ?? '', board.as) !== key) return Promise.reject({ kind: 'stopped', message: 'You left the device.' } satisfies SshError)
  return onDevice(board.as, run)
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`)
const placeNow = (key: string) => useTaskPlaces.getState().all[key] ?? get().all[key]!.usual

async function read(key: string) {
  const path = placeNow(key)
  try {
    await settledAt(path)
    const file = await on(key, (to) => backend.readText(to, path))
    const { waiting, tasks: known } = get().all[key]!
    const doc = readBoard(file.text, known)
    put(key, { path, doc, version: file.version, tasks: apply(doc.tasks, waiting), gone: false, trouble: null, locked: file.writable ? null : `You may read ${fileName(path)}, but not change it.` })
  } catch (e) {
    const error = toSshError(e)
    if (error.kind !== 'missing') {
      put(key, { path, trouble: sentence(error.message) })
      throw e
    }
    const board = get().all[key]
    if (!board) return
    // With a change on its way, writing it makes the file again, with all that is on screen.
    if (board.waiting.length && board.doc && board.path === path) return put(key, { version: null })
    const doc = path === board.usual || board.waiting.length ? emptyBoard() : null // the usual one simply was not made yet
    put(key, { path, doc, version: null, tasks: doc ? apply([], board.waiting) : [], gone: !doc, trouble: null, locked: null })
  }
}

/** Writes what waits. If the file changed in the meantime, reads it and puts the same changes on top. */
async function write(key: string) {
  try {
    for (let tries = 0; get().all[key]?.waiting.length; tries++) {
      if (!get().all[key]!.doc || get().all[key]!.path !== placeNow(key)) await read(key)
      const { doc, tasks, waiting, path, version } = get().all[key]!
      const next = { ...doc!, tasks }
      try {
        if (version === null) await on(key, (to) => backend.newFile(to, parentOf(path), fileName(path)))
        const saved = await on(key, (to) => backend.writeText(to, path, writeBoard(next), version ?? '', version === null))
        const left = get().all[key]!.waiting.filter((c) => !waiting.includes(c))
        put(key, { doc: next, version: saved.version, waiting: left, trouble: null })
        if (version === null) filesChanged()
        tries = 0
      } catch (e) {
        const { kind } = toSshError(e)
        if (tries > 3) throw e
        if (kind === 'changed' || kind === 'exists') await read(key)
        else if (kind === 'missing' && version !== null) put(key, { version: null }) // somebody deleted it, so make it again
        else throw e
      }
    }
  } catch (e) {
    const error = toSshError(e)
    const folder = parentOf(get().all[key]?.path ?? '')
    const trouble = error.kind === 'missing' ? `The folder ${folder} is not there.` : sentence(error.message)
    put(key, { trouble })
    // Without its window nobody would see it.
    if (get().all[key] && !useApp.getState().windows.some((w) => w.app === 'tasks' && !w.minimized)) tell({ bad: true, text: `Your last change in Tasks is not saved. ${trouble}`, action: { label: 'Try again', run: () => save(key) } })
  }
}
const save = (key: string) => void queue(key, () => write(key))
export const saveAgain = save

/** Shows a change at once and saves it. */
export function changeTasks(key: string, change: Change) {
  const board = get().all[key]
  if (!board?.doc) return
  if (board.locked) return tell({ bad: true, text: board.locked })
  put(key, { waiting: [...board.waiting, change], tasks: change(board.tasks) })
  save(key)
}

export const loadTasks = (key: string) => void queue(key, async () => {
  await read(key)
  await write(key)
}).catch(() => {})

/** Keeps the tasks in another file from now on: `move` takes them along, `new` starts one without tasks, and `use` takes a file that is there as it is. Nothing in any file is lost. */
export async function keepTasksIn(key: string, to: string, how: 'move' | 'new' | 'use'): Promise<string | null> {
  let problem: string | null = null
  await queue(key, async () => {
    const { path: from, usual, doc, tasks, waiting, version } = get().all[key]!
    if (to === from && version !== null) return
    try {
      if (how !== 'move') {
        await write(key)
        if (get().all[key]!.waiting.length) throw 'Your last change is not saved yet. Try again once it is.'
      }
      if (how === 'use') {
        const file = await on(key, (d) => backend.readText(d, to))
        const other = readBoard(file.text)
        savePlace(key, to === usual ? null : to)
        put(key, { path: to, doc: other, version: file.version, tasks: other.tasks, gone: false, trouble: null, locked: file.writable ? null : `You may read ${fileName(to)}, but not change it.` })
        if (version !== null) tell({ text: `Now you see the tasks in ${to}. The others are still in ${from}.` })
        return
      }
      const next = how === 'new' ? emptyBoard() : { ...(doc ?? emptyBoard()), tasks }
      await on(key, (d) => backend.newFile(d, parentOf(to), fileName(to)))
      const saved = await on(key, (d) => backend.writeText(d, to, writeBoard(next), '', true))
      savePlace(key, to === usual ? null : to)
      const left = get().all[key]!.waiting.filter((c) => !waiting.includes(c))
      put(key, { path: to, doc: next, version: saved.version, waiting: left, tasks: apply(next.tasks, left), gone: false, trouble: null, locked: null })
      if (version !== null && how === 'new') tell({ text: `This is a new file. Your other tasks are still in ${from}.` })
      else if (version !== null) {
        const old = await on(key, (d) => backend.trash(d, parentOf(from), [fileName(from)])).catch(() => null)
        tell({ text: old && !old.failed.length ? `Your tasks are in ${to} now. The old file is in the Trash.` : `Your tasks are in ${to} now. The old file is still at ${from}.` })
      }
      filesChanged()
    } catch (e) {
      problem = sentence(toSshError(e).message)
    }
  })
  if (get().all[key]?.waiting.length) save(key)
  return problem
}

/** When each board was read last, and for which files. */
const readAt = new Map<string, { at: number; files: number; place: string | undefined }>()
/** The board of whoever the desktop belongs to. It is read again each time its window comes to the front, or files changed. For `fresh` milliseconds after that, coming back alone is no reason. */
export function useBoard(active: boolean, fresh = 0): [string, Board | null] {
  const device = useApp((s) => s.device!.id)
  const as = useApp((s) => s.as)
  const home = useApp((s) => s.home)
  const live = useApp((s) => s.live)
  const files = useApp((s) => s.filesVersion)
  const key = boardOf(device, as)
  const place = useTaskPlaces((s) => s.all[key])
  const board = useTasks((s) => s.all[key]) ?? null
  const wanted = active || !board
  useEffect(() => {
    if (!home || !live || !wanted) return
    if (!get().all[key]) set((s) => ({ all: { ...s.all, [key]: { as, usual: usualPlace(home), path: place ?? usualPlace(home), doc: null, version: null, waiting: [], tasks: [], gone: false, locked: null, trouble: null } } }))
    const last = readAt.get(key)
    if (get().all[key]!.doc && !get().all[key]!.trouble && last && Date.now() - last.at < fresh && last.files === files && last.place === place) return
    readAt.set(key, { at: Date.now(), files, place })
    loadTasks(key)
  }, [key, home, live, wanted, files, place, fresh])
  return [key, board]
}

// Leaving the device, or quitting, asks first while a change is on its way.
useTasks.subscribe((s) => {
  const tasksWait = Object.values(s.all).some((b) => b.waiting.length > 0)
  if (useApp.getState().tasksWait !== tasksWait) useApp.setState({ tasksWait })
})
useApp.subscribe((now, before) => {
  if (now.device === before.device) return
  lines.clear()
  set({ all: {} })
})
