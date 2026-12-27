/** Drawing a frame with the pointer over empty space marks all that it touches, as on a Mac. */
import type { PointerEvent } from 'react'
import { isCommand, isMac } from './system'

/** `box` scrolls and holds elements with data-name. `on` hears the names inside the frame each time they change. */
export function lasso(e: PointerEvent, box: HTMLElement, on: (names: string[], add: boolean) => void) {
  if (e.button !== 0 || (isMac && e.ctrlKey) || (e.target as Element).closest('[data-name], button, input')) return
  const edge = box.getBoundingClientRect()
  if (e.clientX > edge.left + box.clientWidth || e.clientY > edge.top + box.clientHeight) return // the scroll bar
  const at = (m: { clientX: number; clientY: number }) => ({ x: m.clientX - edge.left + box.scrollLeft, y: m.clientY - edge.top + box.scrollTop })
  const start = at(e)
  const add = isCommand(e) || e.shiftKey
  let frame: HTMLElement | null = null
  let items: { name: string; x: number; y: number; right: number; bottom: number }[] = []
  let last = ''
  const over = new AbortController()
  const options = { signal: over.signal, capture: true }
  window.addEventListener('pointermove', (m) => {
    const now = at(m)
    if (!frame) {
      if (Math.hypot(now.x - start.x, now.y - start.y) < 5) return
      frame = document.createElement('div')
      frame.className = 'lasso'
      box.append(frame)
      items = [...box.querySelectorAll<HTMLElement>('[data-name]')].map((el) => {
        const r = el.getBoundingClientRect()
        const { x, y } = at({ clientX: r.left, clientY: r.top })
        return { name: el.dataset.name!, x, y, right: x + r.width, bottom: y + r.height }
      })
    }
    const [x, y, right, bottom] = [Math.max(0, Math.min(start.x, now.x)), Math.max(0, Math.min(start.y, now.y)), Math.max(start.x, now.x), Math.max(start.y, now.y)]
    Object.assign(frame.style, { left: `${x}px`, top: `${y}px`, width: `${right - x}px`, height: `${bottom - y}px` })
    const names = items.filter((i) => i.x < right && i.right > x && i.y < bottom && i.bottom > y).map((i) => i.name)
    if (names.join('/') !== last) on(names, add)
    last = names.join('/')
  }, options)
  const stop = () => {
    over.abort()
    if (!frame) return
    frame.remove()
    // The click that ends it means nothing.
    const eat = (c: Event) => c.stopPropagation()
    window.addEventListener('click', eat, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', eat, { capture: true }))
  }
  window.addEventListener('pointerup', stop, options)
  window.addEventListener('pointercancel', stop, options)
}
