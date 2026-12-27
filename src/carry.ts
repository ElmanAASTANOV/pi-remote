/**
 * Dragging files inside the app, from the desktop and from Files windows. Places that take them carry data-drop with a
 * folder path, as for files from Finder, or data-trash. A picture of the items follows the pointer.
 */
import { create } from 'zustand'
import { moveItems, trashItems } from './actions'
import type { Entry } from './backend'
import { mark } from './drag'
import { isWithin, joinPath } from './files'
import { fileName, useApp } from './store'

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

function target(x: number, y: number, load: Load): HTMLElement | null {
  const top = document.elementsFromPoint(x, y).find((el) => !el.closest('.dragged'))
  const place = top?.closest<HTMLElement>('[data-drop], [data-trash]')
  if (!place) return null
  const to = place.dataset.drop
  if (to === undefined) return place
  return to === load.folder || load.entries.some((e) => isWithin(to, joinPath(load.folder, e.name))) ? null : place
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

export function hover(load: Load, x: number, y: number, always: boolean) {
  const place = target(x, y, load)
  mark(place)
  wait(place)
  const to = place?.dataset.drop
  set({ load, x, y, shown: always || away(x, y), ends: null, says: !place ? null : to === undefined ? 'Move to Trash' : `Move to ${fileName(to) || 'the top folder'}` })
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
export function drop(load: Load, x: number, y: number): boolean {
  const place = target(x, y, load)
  const { question, hostKey, login, password } = useApp.getState()
  if (!place || question || hostKey || login || password) return false
  const names = load.entries.map((e) => e.name)
  const to = place.dataset.drop
  const box = place.getBoundingClientRect()
  // A row or an icon swallows them. On a whole list or the desktop they land where they are.
  const small = box.height < 160
  end('in', small ? box.left + Math.min(box.width / 2, 60) : x, small ? box.top + box.height / 2 : y)
  if (to === undefined) return void trashItems(load.folder, names, load.as), true
  const theirs = place.dataset.as ?? null
  // Both folders have to allow it. Root may do so in any case.
  const as = load.as === 'root' || theirs === 'root' ? 'root' : (theirs ?? load.as)
  const onDesktop = place.classList.contains('backdrop')
  void moveItems(load.folder, names, to, as, onDesktop ? (all) => desktopSpot.put?.(all, x, y) : undefined)
  return true
}

/** For a press on an item in a list. `grab` says what goes along, once it is clear that this is no click. */
export function press(e: { button: number; ctrlKey: boolean; clientX: number; clientY: number }, grab: () => Load | null) {
  if (e.button !== 0 || e.ctrlKey) return
  const [x0, y0] = [e.clientX, e.clientY]
  let [x, y] = [x0, y0]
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
    ;[x, y] = [m.clientX, m.clientY]
    if (!load) {
      if (Math.hypot(x - x0, y - y0) < 5) return
      load = grab()
      if (!load) return stop()
      document.documentElement.classList.add('carrying')
      scroll = window.setInterval(() => {
        const list = document.elementFromPoint(x, y)?.closest('.list')
        if (!list || !load) return
        const box = list.getBoundingClientRect()
        const by = y < box.top + 26 ? -9 : y > box.bottom - 26 ? 9 : 0
        if (!by) return
        list.scrollTop += by
        hover(load, x, y, true)
      }, 30)
    }
    hover(load, x, y, true)
  })
  on('pointerup', () => {
    if (load && drop(load, x, y)) stop()
    else giveUp()
  })
  on('pointercancel', giveUp)
  on('blur', (b) => b.target === window && giveUp()) // not when the focus only moves inside the app
  on('keydown', (k) => {
    if (k.key !== 'Escape' || !load) return
    k.stopPropagation()
    k.preventDefault()
    giveUp()
  })
}
