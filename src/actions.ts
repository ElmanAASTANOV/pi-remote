/** What you can do with files, shared by the Files windows and the desktop. All of it shows on the screen at once. */
import { backend, toSshError, type Entry, type SshError, type Trashed } from './backend'
import { freeName, isWithin, joinPath, mountOf, nameProblem, opensAs, parentOf } from './files'
import { edit, folderNow, knowNew, leaveTrash, moveKnown, newEntry, settledAt } from './folders'
import { placeRenamed } from './places'
import { openInApp } from './programs'
import { explain } from './ui/errors'
import { ask, BAD_NEWS_STAYS, desktopFolder, fileName, filesChanged, onDevice, openApp, pathRenamed, tell, trustAgain, useApp, type Upload } from './store'
import { CANT_KEEP, COMPUTER, localName } from './system'

const { getState: get, setState: set } = useApp
type As = string | null
const some = (names: string[]) => (names.length === 1 ? names[0]! : `${names.length} items`)
const everything = (all: { name: string; message: string }[]) => all.map((f) => `${f.name}: ${f.message}`).join('\n')

export function openEntry(folder: string, e: Entry, as: As, goInto?: (path: string) => void) {
  const path = joinPath(folder, e.name)
  const kind = opensAs(e)
  if (!e.usable) tell({ bad: true, text: "This name is not valid text, so the app can't open it." })
  else if (kind === 'folder') goInto ? goInto(path) : openApp('files', true, path, as)
  else if (kind === 'file') openInApp(path, e, as) || openApp('editor', false, path, as)
  else tell({ bad: true, text: e.kind === 'link' ? `This link points to ${e.target}, which is not there.` : 'This is not a file you can open.' })
}

/** Returns what is wrong with the name, or null. If the device refuses later, a message says so. */
export function createItem(folder: string, type: 'file' | 'folder', name: string, as: As): string | null {
  const wrong = nameProblem(name, folderNow(as, folder)?.entries)
  if (wrong) return wrong
  const { info, takenAt } = get()
  const path = joinPath(folder, name)
  const make = () => onDevice(as, (on) => (type === 'file' ? backend.newFile : backend.newFolder)(on, folder, name))
  const forget = type === 'folder' ? knowNew(as, path) : () => {}
  edit(folder, { kind: 'create', entry: newEntry(type, name, as ?? info!.user, info!.clock.now + Date.now() - takenAt) }, [path], () =>
    make().catch(async (e) => {
      if (toSshError(e).kind !== 'missing' || folder !== desktopFolder()) throw e
      await onDevice(as, (on) => backend.newFolder(on, parentOf(folder), fileName(folder)))
      await make()
    }),
  ).then(filesChanged, (e) => {
    forget()
    tell({ bad: true, text: `${name} was not created. ${toSshError(e).message}` })
    filesChanged()
  })
  return null
}

/** Returns what is wrong with the new name, or null. */
export function renameItem(folder: string, from: string, to: string, as: As): string | null {
  if (from === to) return null
  const wrong = nameProblem(to, folderNow(as, folder)?.entries)
  if (wrong) return wrong
  const [old, now] = [joinPath(folder, from), joinPath(folder, to)]
  pathRenamed(old, now)
  const device = useApp.getState().device?.id
  placeRenamed(device, folder, from, to)
  const back = moveKnown(old, now)
  edit(folder, { kind: 'rename', from, to }, [old, now], () => onDevice(as, (on) => backend.rename(on, folder, from, to))).then(filesChanged, (e) => {
    pathRenamed(now, old)
    placeRenamed(device, folder, to, from)
    back()
    tell({ bad: true, text: `${from} keeps its name. ${toSshError(e).message}` })
    filesChanged()
  })
  return null
}

export function changeMode(path: string, mode: string, as: As): Promise<void> {
  const [folder, name] = [parentOf(path), fileName(path)]
  return edit(folder, { kind: 'mode', name, mode }, [path], () => onDevice(as, (on) => backend.setMode(on, path, mode))).finally(filesChanged)
}

/** Takes items out of a list at once. `run` gives back the names that had to stay. */
const takeOut = (folder: string, names: string[], run: () => Promise<string[]>) =>
  edit(folder, { kind: 'remove', names }, names.map((n) => joinPath(folder, n)), async () => {
    const stayed = await run()
    return stayed.length ? { kind: 'remove', names: names.filter((n) => !stayed.includes(n)) } : undefined
  })

export async function trashItems(folder: string, names: string[], as: As) {
  if (names.length === 0) return
  const old = folderNow(as, folder)?.entries.filter((e) => names.includes(e.name)) ?? []
  try {
    await takeOut(folder, names, async () => {
      const { moved, failed } = await onDevice(as, (on) => backend.trash(on, folder, names))
      const noTrash = failed.filter((f) => f.kind === 'noTrash').map((f) => f.name)
      const other = failed.filter((f) => f.kind !== 'noTrash')
      if (other.length) tell({ bad: true, text: everything(other) })
      else if (moved.length) {
        tell({
          text: `Moved ${some(moved.map((m) => fileName(m.from)))} to the Trash.`,
          action: { label: 'Put back', run: () => void putBack(moved, as, old) },
        })
      }
      if (noTrash.length) {
        ask({
          title: `Delete ${some(noTrash)} for good?`,
          text: "It can't go to the Trash, because it is on another disk or the disk is full. You can't undo this.",
          answers: [{ label: 'Delete for good', run: () => void deleteForever(folder, noTrash, as) }, { label: 'Keep' }],
        })
      }
      return failed.map((f) => f.name)
    })
  } catch (e) {
    tell({ bad: true, text: `Not deleted. ${toSshError(e).message}` })
  }
  filesChanged()
}

// ---- moving and copying to another folder ----

export type How = 'move' | 'copy'

/** On one disk, a move only changes where the device looks for the files. To another disk, it has to copy every byte. */
export const sameDisk = (a: string, b: string) => {
  const mounts = (get().info?.volumes ?? []).map((v) => v.mount)
  return mountOf(a, mounts) === mountOf(b, mounts)
}

/** Asks first if something with the same name is there. `placed` hears the names the items get. */
export async function sendItems(how: How, folder: string, names: string[], to: string, as: As, placed?: (names: string[]) => void) {
  if (names.length === 0 || names.some((n) => isWithin(to, joinPath(folder, n)))) return
  if (to === folder && how === 'move') return
  const known = folderNow(as, to) ?? (await onDevice(as, (on) => backend.listFolder(on, to)).catch(() => null))
  const there = new Set(known?.entries.map((e) => e.name))
  const taken = names.filter((n) => there.has(n))
  const go = (items: [string, string][]) => {
    placed?.(items.map((i) => i[1]))
    return how === 'move' && sameDisk(folder, to) ? carry(folder, to, items, as, true) : addCopy(folder, to, items, as, how, true)
  }
  const numbered = () => {
    const used = new Set([...there, ...names])
    return names.map((n): [string, string] => {
      if (!there.has(n)) return [n, n]
      const free = freeName(n, used)
      used.add(free)
      return [n, free]
    })
  }
  const same = names.map((n): [string, string] => [n, n])
  if (taken.length === 0) return go(same)
  if (to === folder) return go(numbered()) // a second one beside the first
  // The one in the way may be the very folder the items come from. That one can't go to the Trash.
  const safe = !taken.some((n) => isWithin(folder, joinPath(to, n)))
  ask({
    title: taken.length === 1 ? `${taken[0]} is already in ${fileName(to) || '/'}` : `${taken.length} of these are already in ${fileName(to) || '/'}`,
    text: safe ? 'Replace moves the old ones to the Trash. Keep both gives the new ones a number.' : 'Keep both gives the new ones a number.',
    answers: [
      { label: 'Cancel' },
      ...(safe ? [{ label: 'Replace', run: () => void replace() }] : []),
      { label: 'Keep both', run: () => void go(numbered()) },
    ],
  })
  async function replace() {
    try {
      let stayed: string[] = []
      await takeOut(to, taken, async () => {
        const { failed } = await onDevice(as, (on) => backend.trash(on, to, taken))
        if (failed.length) tell({ bad: true, text: everything(failed) })
        return (stayed = failed.map((f) => f.name))
      })
      const rest = same.filter(([n]) => !stayed.includes(n))
      if (rest.length) await go(rest)
    } catch (e) {
      tell({ bad: true, text: `Nothing was ${how === 'move' ? 'moved' : 'copied'}. ${toSshError(e).message}` })
      filesChanged()
    }
  }
}

/** Shows the items at their new place at once. Open windows and editors go along. */
async function carry(folder: string, to: string, items: [string, string][], as: As, mayUndo: boolean) {
  const old = folderNow(as, folder)?.entries ?? []
  const backs = new Map(items.map(([from, name]) => {
    const [a, b] = [joinPath(folder, from), joinPath(to, name)]
    pathRenamed(a, b)
    const back = moveKnown(a, b)
    return [from, () => {
      pathRenamed(b, a)
      back()
    }]
  }))
  let answer!: (stayed: ReadonlySet<string>) => void
  const work = new Promise<ReadonlySet<string>>((done) => (answer = done))
  const names = items.map((i) => i[0])
  const paths = items.flatMap(([from, name]) => [joinPath(folder, from), joinPath(to, name)])
  const left = edit(folder, { kind: 'remove', names }, paths, async () => {
    const move = () => onDevice(as, (on) => backend.moveItems(on, folder, to, items))
    const failed = await move().catch(async (e) => {
      if (toSshError(e).kind !== 'missing' || to !== desktopFolder()) throw e
      await onDevice(as, (on) => backend.newFolder(on, parentOf(to), fileName(to))) // there was no desktop yet
      return move()
    })
    const stayed = new Set(failed.map((f) => f.name))
    answer(stayed)
    stayed.forEach((n) => backs.get(n)?.())
    const moved = items.filter(([n]) => !stayed.has(n))
    if (failed.length) tell({ bad: true, text: everything(failed) })
    else {
      tell({
        text: mayUndo ? `Moved ${some(names)} to ${fileName(to) || 'the top folder'}.` : `Moved ${some(items.map((i) => i[1]))} back.`,
        action: mayUndo ? { label: 'Undo', run: () => void carry(to, folder, moved.map(([a, b]) => [b, a]), as, false) } : undefined,
      })
    }
    return stayed.size ? { kind: 'remove', names: names.filter((n) => !stayed.has(n)) } : undefined
  })
  for (const [from, name] of items) {
    const entry = old.find((e) => e.name === from)
    if (entry) edit(to, { kind: 'create', entry: { ...entry, name } }, [joinPath(to, name)], async () => {
      if ((await work).has(from)) throw new Error('it stayed')
    }).catch(() => {}) // the message says why
  }
  try {
    await left
  } catch (e) {
    answer(new Set(names))
    backs.forEach((back) => back())
    const error = toSshError(e)
    const helper = error.helper ?? 'root'
    if (error.kind === 'denied' && as !== 'root') {
      ask({
        title: `You may not move ${some(names)} there`,
        text: helper === 'root' ? 'Only root can change one of these two folders.' : `One of these two folders belongs to ${helper}.`,
        answers: [{ label: 'Cancel' }, { label: `Move as ${helper}`, run: () => void carry(folder, to, items, helper, mayUndo) }],
      })
    } else if (error.kind !== 'stopped') tell({ bad: true, text: `Nothing was moved. ${error.message}` })
  }
  filesChanged()
}

async function deleteForever(folder: string, names: string[], as: As) {
  try {
    await takeOut(folder, names, async () => {
      const failed = await onDevice(as, (on) => backend.deleteForever(on, folder, names))
      if (failed.length) tell({ bad: true, text: everything(failed) })
      return failed.map((f) => f.name)
    })
  } catch (e) {
    tell({ bad: true, text: `Not deleted. ${toSshError(e).message}` })
  }
  filesChanged()
}

/** `old` holds what we know about the items, so they can show up again at once. */
export async function putBack(items: Trashed[], as: As, old: Entry[] = []) {
  const one = () => onDevice(as, (on) => backend.putBack(on, items))
  const work = one()
  for (const { from } of items) {
    const entry = old.find((e) => e.name === fileName(from))
    if (entry) edit(parentOf(from), { kind: 'create', entry }, [from], async () => {
      if ((await work).some((f) => items.find((i) => i.trashName === f.name)?.from === from)) throw new Error('it stayed in the Trash')
    }).catch(() => {}) // the message below says why
  }
  try {
    await leaveTrash(as, items.map((i) => i.trashName), async () => {
      const failed = await work
      const stayed = failed.map((f) => `${fileName(items.find((i) => i.trashName === f.name)?.from ?? f.name)}: ${f.message}`)
      tell(failed.length ? { bad: true, text: `Still in the Trash. ${stayed.join('\n')}` } : { text: `Put ${some(items.map((i) => fileName(i.from)))} back.` })
      return failed.map((f) => f.name)
    })
  } catch (e) {
    tell({ bad: true, text: `Still in the Trash. ${toSshError(e).message}` })
  }
  filesChanged()
}

/** Without names, empties the whole Trash. Always asks first. */
export function askToEmpty(items: { trashName: string; from: string }[] | null, count: number, as: As) {
  ask({
    title: items ? `Delete ${some(items.map((i) => fileName(i.from)))} for good?` : count === 1 ? 'Delete the item in the Trash for good?' : `Delete all ${count} items in the Trash for good?`,
    text: "You can't undo this.",
    answers: [
      {
        label: 'Delete for good',
        run: () => {
          tell(null) // it may still offer to put these back
          const names = items && items.map((i) => i.trashName)
          void leaveTrash(as, names, () => onDevice(as, (on) => backend.emptyTrash(on, names)))
            .catch((e) => tell({ bad: true, text: `Not everything was deleted. ${toSshError(e).message}` }))
            .finally(filesChanged)
        },
      },
      { label: 'Keep' },
    ],
  })
}

// ---- uploads, downloads and copies, one after the other ----

let nextUpload = 1
export const newUpload = () => nextUpload++
let line: Promise<unknown> = Promise.resolve()
const change = (id: number, part: Partial<Upload>) => set((s) => ({ uploads: s.uploads.map((u) => (u.id === id ? { ...u, ...part } : u)) }))
export const hideUpload = (id: number) => set((s) => ({ uploads: s.uploads.filter((u) => u.id !== id) }))

/** Copies on the device itself, one after the other, so that it never has two at once. The new items show at once, and the panel says how far it is. */
function addCopy(folder: string, to: string, items: [string, string][], as: As, how: How, mayUndo: boolean) {
  const id = newUpload()
  const { device } = get()
  if (!device) return
  const old = folderNow(as, folder)?.entries ?? []
  const names = items.map((i) => i[0])
  const word = how === 'move' ? 'moved' : 'copied'
  set((s) => ({ uploads: [...s.uploads, { id, kind: how, title: some(names), folder: to, as, sent: 0, total: 0, state: 'waiting', shown: false, message: null, retry: null }] }))
  setTimeout(() => change(id, { shown: true }), 700)
  const listed = () => get().device === device && get().uploads.some((u) => u.id === id)
  const work = line.then(async (): Promise<ReadonlySet<string>> => {
    if (!listed()) throw { kind: 'stopped', message: 'You stopped it' }
    change(id, { state: 'running' })
    await Promise.all([settledAt(folder), ...names.map((n) => settledAt(joinPath(folder, n)))])
    const request = { copy: id, folder, to, items, move: how === 'move', create: to === desktopFolder() }
    const failed = await onDevice(as, (on) => backend.copyItems(on, request, (sent, total) => change(id, { sent, total })))
    hideUpload(id)
    const stayed = new Set(failed.map((f) => f.name))
    const done = items.filter(([n]) => !stayed.has(n))
    if (how === 'move') done.forEach(([a, b]) => pathRenamed(joinPath(folder, a), joinPath(to, b)))
    if (failed.some((f) => f.kind === 'denied') && as !== 'root') offerAsRoot(failed.map((f) => f.name))
    else if (failed.length) tell({ bad: true, text: everything(failed) })
    else {
      tell({
        text: mayUndo ? `${how === 'move' ? 'Moved' : 'Copied'} ${some(names)} to ${fileName(to) || 'the top folder'}.` : `Moved ${some(items.map((i) => i[1]))} back.`,
        action: mayUndo ? { label: 'Undo', run: () => (how === 'move' ? addCopy(to, folder, done.map(([a, b]) => [b, a]), as, 'move', false) : void trashItems(to, done.map((i) => i[1]), as)) } : undefined,
      })
    }
    return stayed
  })
  line = work.catch(() => {})
  for (const [from, name] of items) {
    const entry = old.find((e) => e.name === from)
    if (entry) edit(to, { kind: 'create', entry: { ...entry, name } }, [joinPath(to, name)], async () => {
      if ((await work).has(from)) throw new Error('it did not arrive')
    }).catch(() => {}) // the message says why
  }
  void work.catch((e) => {
    const error = toSshError(e)
    hideUpload(id)
    if (error.kind === 'denied' && as !== 'root') offerAsRoot(names, error.helper)
    else if (error.kind !== 'stopped') tell({ bad: true, text: `Nothing was ${word}. ${error.message}` })
  }).then(() => get().device === device && filesChanged())
  function offerAsRoot(which: string[], helper = 'root') {
    const again = items.filter(([n]) => which.includes(n))
    ask({
      title: `You may not ${how} ${some(which)}`,
      text: helper === 'root' ? 'Only root may read or write all of it.' : `The folder belongs to ${helper}.`,
      answers: [{ label: 'Cancel' }, { label: `${how === 'move' ? 'Move' : 'Copy'} as ${helper}`, run: () => addCopy(folder, to, again, helper, how, mayUndo) }],
    })
  }
}

export async function startUpload(paths: string[], folder: string, as: As) {
  const names = paths.map(localName)
  // What the screen shows is good enough to ask. If it is old, the device gives the new files a number and loses none.
  const known = folderNow(as, folder) ?? (await onDevice(as, (on) => backend.listFolder(on, folder)).catch(() => null))
  const there = new Set(known?.entries.map((e) => e.name))
  const taken = names.filter((n) => there.has(n))
  if (taken.length === 0) return addToLine(paths, folder, false, as)
  ask({
    title: taken.length === 1 ? `${taken[0]} is already there` : `${taken.length} of these are already there`,
    text: 'Replace moves the old ones to the Trash. Keep both gives the new ones a number.',
    answers: [
      { label: 'Cancel' },
      { label: 'Replace', run: () => addToLine(paths, folder, true, as) },
      { label: 'Keep both', run: () => addToLine(paths, folder, false, as) },
    ],
  })
}

function addToLine(paths: string[], folder: string, replace: boolean, as: As) {
  const id = newUpload()
  const device = get().device
  if (!device) return
  set((s) => ({ uploads: [...s.uploads, { id, kind: 'upload', title: some(paths.map(localName)), folder, as, sent: 0, total: 0, state: 'waiting', shown: true, message: null, retry: null }] }))
  const listed = () => get().device === device && get().uploads.some((u) => u.id === id)
  line = line.then(async () => {
    if (!listed()) return // stopped while waiting
    change(id, { state: 'running' })
    try {
      await settledAt(folder)
      const request = { upload: id, paths, folder, create: folder === desktopFolder(), replace }
      await onDevice(as, (on) => backend.upload(on, request, (sent, total) => change(id, { sent, total })))
      finished(id)
    } catch (e) {
      const error = toSshError(e)
      if (error.kind === 'stopped') hideUpload(id)
      else if (error.kind === 'denied' && as !== 'root') {
        hideUpload(id)
        offerUploadAs(paths, folder, replace, error.helper ?? 'root')
      } else failedFor(id, error, () => addToLine(paths, folder, replace, as))
    }
    if (get().device === device) filesChanged()
  })
}

/** The folder belongs to somebody else, so offer to add the files in their name. */
function offerUploadAs(paths: string[], folder: string, replace: boolean, helper: string) {
  ask({
    title: `You may not add files to ${folder}`,
    text: helper === 'root' ? 'Only root can. The files will belong to root.' : `It belongs to ${helper}. The files will belong to ${helper} too.`,
    answers: [{ label: 'Cancel' }, { label: `Upload as ${helper}`, run: () => addToLine(paths, folder, replace, helper) }],
  })
}

interface Download {
  folder: string
  names: string[]
  size: number | null
  /** On this computer, a folder. */
  to: string
  as: As
  /** Set for a file that you dragged out: the full path that macOS wants, and how to tell it the end. */
  exact?: { path: string; done: (error: SshError | null) => void }
}

/** Asks for a folder on this computer and puts them there. */
export async function saveToMac(folder: string, entries: Entry[], as: As) {
  const all = entries.filter((e) => e.usable)
  if (!all.length) return tell({ bad: true, text: "This name is not valid text, so the app can't save it." })
  try {
    const to = await backend.chooseFolder()
    if (to) addDownload({ folder, names: all.map((e) => e.name), size: knownSize(all), to, as })
  } catch (e) {
    tell({ bad: true, text: toSshError(e).message })
  }
}

/** Only files say how big they are. */
export const knownSize = (all: Entry[]) => (all.every((e) => e.kind === 'file') ? all.reduce((sum, e) => sum + e.size, 0) : null)

export function addDownload(what: Download) {
  const { folder, names, size, to, as, exact } = what
  const id = newUpload()
  const { device } = get()
  const gone = () => exact?.done({ kind: 'stopped', message: 'You stopped it' })
  if (!device) return gone()
  set((s) => ({ uploads: [...s.uploads, { id, kind: 'download', title: some(names), folder: localName(to) || to, as, sent: 0, total: 0, state: 'waiting', shown: true, message: null, retry: null }] }))
  line = line.then(async () => {
    if (get().device !== device || !get().uploads.some((u) => u.id === id)) return gone() // stopped while waiting
    change(id, { state: 'running' })
    try {
      await Promise.all([settledAt(folder), ...names.map((n) => settledAt(joinPath(folder, n)))])
      const request = { download: id, folder, names, to: exact?.path ?? to, exact: !!exact, size }
      const { paths, left_out } = await onDevice(as, (on) => backend.download(on, request, (sent, total) => change(id, { sent, total })))
      finished(id, paths)
      exact?.done(null)
      if (left_out.length) tell({ bad: true, text: `Saved, but without ${some(left_out)}. ${CANT_KEEP}` })
    } catch (e) {
      const error = toSshError(e)
      exact?.done(error)
      // What macOS wanted is settled by now. Another try saves it into the same folder.
      const again = { folder, names, size, to, as }
      if (error.kind === 'stopped') hideUpload(id)
      else if (error.kind === 'denied' && as !== 'root') {
        hideUpload(id)
        const helper = error.helper ?? 'root'
        ask({
          title: `You may not read ${some(names)}`,
          text: helper === 'root' ? `Only root may read all of it. The copy on this ${COMPUTER} will belong to you.` : `It belongs to ${helper}. The copy on this ${COMPUTER} will belong to you.`,
          answers: [{ label: 'Cancel' }, { label: `Save as ${helper}`, run: () => addDownload({ ...again, as: helper }) }],
        })
      } else failedFor(id, error, () => addDownload(again))
    }
  })
}

/** Anything else that sends or fetches: it waits for its turn in the same line and shows in the same panel. */
export function addWork<T>(what: Pick<Upload, 'kind' | 'title' | 'folder' | 'as' | 'shown'>, run: (id: number, progress: (sent: number, total: number) => void) => Promise<T>, pathsOf?: (result: T) => string[]): Promise<T> {
  const id = newUpload()
  const { device } = get()
  const stopped = { kind: 'stopped', message: 'You stopped it' }
  if (!device) return Promise.reject(stopped)
  set((s) => ({ uploads: [...s.uploads, { ...what, id, sent: 0, total: 0, state: 'waiting', message: null, retry: null }] }))
  const work = line.then(async () => {
    if (get().device !== device || !get().uploads.some((u) => u.id === id)) throw stopped
    change(id, { state: 'running' })
    try {
      const result = await run(id, (sent, total) => change(id, { sent, total }))
      if (what.shown) finished(id, pathsOf?.(result))
      else hideUpload(id)
      return result
    } catch (e) {
      hideUpload(id)
      throw e
    }
  })
  line = work.catch(() => {})
  return work
}

/** Says in the panel that it is there, for a moment. Only the last one stays, or a long row of files would fill the screen. */
function finished(id: number, paths?: string[]) {
  set((s) => ({ uploads: s.uploads.filter((u) => u.state !== 'done').map((u) => (u.id === id ? { ...u, state: 'done', paths } : u)) }))
  setTimeout(() => hideUpload(id), paths ? 8000 : 3500)
}

/** Says in the panel why it failed, with a way to try again. */
function failedFor(id: number, error: SshError, again: () => void) {
  const { device } = get()
  const problem = device ? explain(error, device) : null
  const untrusted = error.kind === 'hostKeyUnknown'
  const message = untrusted ? 'The app no longer knows the key of this device. Trust it, then try again.' : problem?.known ? `${problem.title}. ${problem.advice}` : error.message
  change(id, { state: 'failed', message, retry: () => { hideUpload(id); again() } })
  setTimeout(() => hideUpload(id), BAD_NEWS_STAYS)
  if (untrusted) trustAgain()
}

export function stopUpload(u: Upload) {
  if (u.state === 'running') backend.stopUpload(u.id)
  else hideUpload(u.id)
}
