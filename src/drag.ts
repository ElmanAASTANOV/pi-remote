/**
 * Files dragged in from Finder. Places that take them carry data-drop with a folder path,
 * and data-as with the user to act as, if that is not the one who signed in.
 */
import { startUpload } from './actions'
import { backend } from './backend'
import { tell, useApp } from './store'

let over: HTMLElement | null = null

function mark(next: HTMLElement | null) {
  if (over === next) return
  over?.removeAttribute('data-over')
  next?.setAttribute('data-over', '')
  over = next
}

export function watchDrags() {
  backend.onDrag((e) => {
    const { device, info, question, hostKey, login, password } = useApp.getState()
    if (e.type === 'leave' || !device || !info || question || hostKey || login || password) return mark(null)
    const place = document.elementFromPoint(e.x, e.y)?.closest<HTMLElement>('[data-drop]') ?? null
    if (e.type === 'over') return mark(place)
    mark(null)
    if (e.paths.length === 0) return
    if (!place?.dataset.drop) tell({ bad: true, text: 'Drop files on the desktop or on a Files window.' })
    else void startUpload(e.paths, place.dataset.drop, place.dataset.as ?? null)
  })
}
