/**
 * Dragging files inside the app, from the desktop and from Files windows. Places that take them carry data-drop with a
 * folder path, as for files from Finder, or data-trash, or data-pin for the sidebar, or data-takes for an app that opens files. A picture of the items follows the pointer.
 */
import { create } from 'zustand'
import { say } from './language'
import { addDownload, knownSize, sameDisk, sendItems, trashItems, type How } from './actions'
import { backend, type Entry } from './backend'
import { together } from './clipboard'
import { mark, ours } from './drag'
import { isWithin, joinPath, opensAs, parentOf } from './files'
import { addPins } from './pins'
import { fits, handOver } from './programs'
import { titleOfApp } from './apps'
import { fileName, useApp } from './store'
import { isMac } from './system'

export interface Load { folder: string; entries: Entry[]; as: string | null }
interface Carried {
  load: Load | null
  x: number
  y: number
  /** What letting go here would do. */
  says: string | null
  /** Off while the icons of the desktop move themselves. */
  shown: boolean
  /** On its way into the folder, or back to where it came from. */
  ends: 'in' | 'back' | null
}

const NONE: Carried = { load: null, x: 0, y: 0, says: null, shown: false, ends: null }
export const useCarried = create<Carried>(() => NONE)
const { setState: set, getState: get } = useCarried

/** Set by the desktop: gives items that arrive a place under the pointer. */
export const desktopSpot: { put: ((names: string[], x: number, y: number) => void) | null } = { put: null }

/** Over a folder for this long, a Files window goes into it. */
const OPENS_AFTER = 850
let waitsOn: Element | null = null
let opening = 0

/** Where the pointer is, and the keys that are held. */
export interface At { clientX: number; clientY: number; altKey: boolean; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }

/** The keys that make it a copy or a move in any case, as the system's own file manager has them. */
const copies = (at: Pick<At, 'altKey' | 'ctrlKey'>) => (isMac ? at.altKey : at.ctrlKey)
const moves = (at: At) => (isMac ? at.metaKey : at.shiftKey)

/** As on a Mac: to another disk is a copy. ⌥ always copies and ⌘ always moves. Elsewhere those are Ctrl and Shift. */
const howTo = (load: Load, to: string, at: At): How => (copies(at) ? 'copy' : moves(at) || sameDisk(load.folder, to) ? 'move' : 'copy')

function target({ clientX: x, clientY: y, ...keys }: At, load: Load): HTMLElement | null {
  const top = document.elementsFromPoint(x, y).find((el) => !el.closest('.dragged'))
  const place = top?.closest<HTMLElement>('[data-drop], [data-trash], [data-pin], [data-takes]')
  if (!place) return null
  if (place.dataset.takes !== undefined) return load.entries.length === 1 && load.entries[0]!.usable && opensAs(load.entries[0]!) === 'file' && fits(place.dataset.takes, load.entries[0]!.name) ? place : null
  const sidebar = load.entries.every((e) => opensAs(e) === 'folder') ? place.closest<HTMLElement>('[data-pin]') : null
  if (place.dataset.pin !== undefined) return sidebar
  const to = place.dataset.drop
  if (to === undefined) return place
  // A row of the sidebar that can't take a folder still lets it join the row.
  return (to === load.folder && !copies(keys)) || load.entries.some((e) => isWithin(to, joinPath(load.folder, e.name))) ? sidebar : place
}

/** Also opens the folder under the pointer after a while, so you can go deeper without letting go. */
function wait(place: HTMLElement | null) {
  const on = place?.closest('[data-opens]') ?? null
  if (on === waitsOn) return
  clearTimeout(opening)
  waitsOn = on
  if (on) opening = window.setTimeout(() => on.dispatchEvent(new CustomEvent('opens', { bubbles: true, detail: place!.dataset.drop })), OPENS_AFTER)
}

const away = (x: number, y: number) => !!document.elementsFromPoint(x, y).find((el) => !el.closest('.dragged'))?.closest('.window, .dock')

export function hover(load: Load, at: At, always: boolean) {
  const { clientX: x, clientY: y } = at
  const place = target(at, load)
  mark(place)
  wait(place)
  const to = place?.dataset.drop
  set({ load, x, y, shown: always || away(x, y), ends: null, says: !place ? null : place.dataset.takes !== undefined ? say('carry.openIn', { app: titleOfApp(place.dataset.app!) }) : place.dataset.pin !== undefined ? say('carry.addSidebar') : to === undefined ? say('carry.moveTrash') : say(howTo(load, to, at) === 'copy' ? 'carry.copyTo' : 'carry.moveTo', { to: fileName(to) || say('actions.topFolder') }) })
}

function end(how: 'in' | 'back' | null, x: number, y: number) {
  mark(null)
  wait(null)
  if (!how || !get().shown) return set(NONE)
  const { load } = get()
  set({ ends: how, x, y, says: null })
  setTimeout(() => get().load === load && get().ends && set(NONE), 240)
}

export const letGo = () => end(null, 0, 0)

/** Moves the items if this place takes them. Returns false if it does not. */
export function drop(load: Load, at: At): boolean {
  const { clientX: x, clientY: y } = at
  const place = target(at, load)
  const { question, hostKey, login, password } = useApp.getState()
  if (!place || question || hostKey || login || password) return false
  const names = load.entries.map((e) => e.name)
  const to = place.dataset.drop
  const box = place.getBoundingClientRect()
  // A row or an icon swallows them. On a whole list or the desktop they land where they are.
  const small = box.height < 160
  end('in', small ? box.left + Math.min(box.width / 2, 60) : x, small ? box.top + box.height / 2 : y)
  if (place.dataset.takes !== undefined) return handOver(place.dataset.app!, Number(place.dataset.win), joinPath(load.folder, names[0]!), place.dataset.as || null), true
  if (place.dataset.pin !== undefined) return addPins(load.entries.map((e) => joinPath(load.folder, e.name))), true
  if (to === undefined) return void trashItems(load.folder, names, load.as), true
  const onDesktop = place.classList.contains('backdrop')
  void sendItems(howTo(load, to, at), load.folder, names, to, together(load.as, place.dataset.as ?? null), onDesktop ? (all) => desktopSpot.put?.(all, x, y) : undefined)
  return true
}

// ---- out of the window ----

const outside = ({ clientX: x, clientY: y }: At) => x < 0 || y < 0 || x >= innerWidth || y >= innerHeight
/** What went out, for when macOS asks for it. That can be long after you let go. */
const out: { load: Load; device: unknown; stopped: boolean }[] = []
let asking = false
/** How many drags outside have ended. */
let ended = 0

/** Once the pointer leaves the window, macOS goes on with the drag, and other apps can take the files. `gone` runs if it does. */
export function handOut(load: Load, at: At, gone: () => void) {
  if (!isMac || asking || ours.take || !outside(at)) return // elsewhere nothing can be promised that is not here yet
  asking = true
  const before = ended
  const drag = out.push({ load, device: useApp.getState().device, stopped: false }) - 1
  void backend.dragOut(drag, load.entries.map((e) => ({ name: e.name, folder: opensAs(e) === 'folder' }))).catch(() => false).then((went) => {
    asking = false
    if (!went) return
    gone()
    letGo()
    if (ended !== before) return // a quick flick is over before this answer comes
    // Back over the window it is the same drag as before.
    ours.take = (e) => {
      if (e.type === 'leave') return letGo()
      const here = { clientX: e.x, clientY: e.y, altKey: false, metaKey: false, ctrlKey: false, shiftKey: false }
      if (e.type === 'over') hover(load, here, true)
      else if (!drop(load, here)) letGo()
    }
  })
}

export function watchDragOut() {
  backend.onDragOut(({ key, drag, number, path }) => {
    const from = out[drag]
    const entry = from?.load.entries[number]
    const done = (error: string | null) => void backend.draggedOut(key, error)
    if (!from || !entry || from.stopped || from.device !== useApp.getState().device) return done(say('carry.piRemoteNoLonger'))
    const { folder, as } = from.load
    addDownload({ folder, as, names: [entry.name], size: knownSize([entry]), to: parentOf(path), exact: { path, done: (error) => {
      if (error?.kind === 'stopped') from.stopped = true // the others of this drag are no longer wanted either
      done(error?.message ?? null)
    } } })
  }, () => {
    ended++
    ours.take = null
    if (!get().ends) letGo()
  })
}

/** For a press on an item in a list. `grab` says what goes along, once it is clear that this is no click. */
export function press(e: { button: number; ctrlKey: boolean; clientX: number; clientY: number }, grab: () => Load | null) {
  if (e.button !== 0 || (isMac && e.ctrlKey)) return // that is a right click on a Mac
  const [x0, y0] = [e.clientX, e.clientY]
  let at: At = { clientX: x0, clientY: y0, altKey: false, metaKey: false, ctrlKey: false, shiftKey: false }
  let load: Load | null = null
  let scroll = 0
  const over = new AbortController()
  const on = <K extends keyof WindowEventMap>(name: K, run: (e: WindowEventMap[K]) => void) => window.addEventListener(name, run, { signal: over.signal, capture: true })
  const stop = () => {
    over.abort()
    clearInterval(scroll)
    document.documentElement.classList.remove('carrying')
    if (!load) return
    // The click that ends a drag means nothing.
    const eat = (c: Event) => c.stopPropagation()
    window.addEventListener('click', eat, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', eat, { capture: true }))
  }
  const giveUp = () => {
    stop()
    if (load) end('back', x0, y0)
  }
  on('pointermove', (m) => {
    at = m
    if (!load) {
      if (Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return
      load = grab()
      if (!load) return stop()
      document.documentElement.classList.add('carrying')
      scroll = window.setInterval(() => {
        const list = document.elementFromPoint(at.clientX, at.clientY)?.closest('.list')
        if (!list || !load) return
        const box = list.getBoundingClientRect()
        const by = at.clientY < box.top + 26 ? -9 : at.clientY > box.bottom - 26 ? 9 : 0
        if (!by) return
        list.scrollTop += by
        hover(load, at, true)
      }, 30)
    }
    hover(load, at, true)
    handOut(load, at, stop)
  })
  on('pointerup', () => {
    if (load && drop(load, at)) stop()
    else giveUp()
  })
  on('pointercancel', giveUp)
  on('blur', (b) => b.target === window && giveUp()) // not when the focus only moves inside the app
  // These keys change what letting go does, also while the pointer rests.
  const keys = (k: KeyboardEvent) => {
    if (!load || !['Alt', 'Meta', 'Control', 'Shift'].includes(k.key)) return
    at = { clientX: at.clientX, clientY: at.clientY, altKey: k.altKey, metaKey: k.metaKey, ctrlKey: k.ctrlKey, shiftKey: k.shiftKey }
    hover(load, at, true)
  }
  on('keyup', keys)
  on('keydown', (k) => {
    keys(k)
    if (k.key !== 'Escape' || !load) return
    k.stopPropagation()
    k.preventDefault()
    giveUp()
  })
}
