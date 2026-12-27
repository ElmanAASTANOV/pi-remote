/**
 * Files dragged in from Finder. Places that take them carry data-drop with a folder path,
 * and data-as with the user to act as, if that is not the one who signed in. Places that do something else with them
 * carry data-take with a name from `takers`.
 */
import { startUpload } from './actions'
import { backend, type DragEvent } from './backend'
import { tell, useApp } from './store'

/** What to do with files dropped on a place with data-take. */
export const takers = new Map<string, (paths: string[]) => void>()

/** Set while a drag that began in the app goes on outside the window. It may come back. */
export const ours: { take: ((e: DragEvent) => void) | null } = { take: null }

let over: HTMLElement | null = null

/** Shows which place would take what is under the pointer. */
export function mark(next: HTMLElement | null) {
  if (over === next) return
  over?.removeAttribute('data-over')
  next?.setAttribute('data-over', '')
  over = next
}

export function watchDrags() {
  backend.onDrag((e) => {
    if (ours.take) return ours.take(e)
    const { device, info, question, hostKey, login, password } = useApp.getState()
    if (e.type === 'leave' || !device || !info || question || hostKey || login || password) return mark(null)
    const place = document.elementFromPoint(e.x, e.y)?.closest<HTMLElement>('[data-drop], [data-take]') ?? null
    if (e.type === 'over') return mark(place)
    mark(null)
    if (e.paths.length === 0) return
    const take = takers.get(place?.dataset.take ?? '')
    if (take) take(e.paths)
    else if (!place?.dataset.drop) tell({ bad: true, text: 'Drop files on the desktop or on a Files window.' })
    else void startUpload(e.paths, place.dataset.drop, place.dataset.as ?? null)
  })
}
