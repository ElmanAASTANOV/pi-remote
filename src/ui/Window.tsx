import { useRef, type PointerEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { create } from 'zustand'
import { say } from '../language'
import { titleOfApp } from '../apps'
import { TRASH } from '../files'
import { changeWindow, fileName, focusWindow, requestClose, type Side, type Win } from '../store'
import { menuBar } from '../textSize'

const MIN_WIDTH = 420
const MIN_HEIGHT = 260
const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const
type Box = Pick<Win, 'x' | 'y' | 'width' | 'height'>
/** How close to the side of the screen the pointer has to come for the offer to fill that half. */
const SIDE = 14
/** Less than this is a click with an unsteady hand. */
const STEADY = 4

/** The half that the dragged window would fill if you let go now. */
const useOffer = create<{ side: Side | null; last: Side }>(() => ({ side: null, last: 'left' }))
const offer = (side: Side | null) => { if (useOffer.getState().side !== side) useOffer.setState(side ? { side, last: side } : { side }) }

/** Shows the half that a window will fill. It lies just under the window in front. */
export function HalfOffer({ order }: { order: number }) {
  const { side, last } = useOffer()
  return <div className={`half-offer ${last}${side ? ' on' : ''}`} style={{ zIndex: order }} aria-hidden="true" />
}

function moved(start: Box, edge: string, dx: number, dy: number): Box {
  if (edge === 'move') {
    // Always leave enough of the title bar on screen to grab again.
    const x = Math.min(Math.max(start.x + dx, 90 - start.width), innerWidth - 90)
    const y = Math.min(Math.max(start.y + dy, menuBar()), innerHeight - 40)
    return { ...start, x, y }
  }
  let { x, y, width, height } = start
  if (edge.includes('e')) width = Math.max(MIN_WIDTH, width + dx)
  if (edge.includes('s')) height = Math.max(MIN_HEIGHT, height + dy)
  if (edge.includes('w')) {
    width = Math.max(MIN_WIDTH, start.width - dx)
    x = start.x + start.width - width
  }
  if (edge.includes('n')) {
    height = Math.max(MIN_HEIGHT, start.height - Math.max(dy, menuBar() - start.y))
    y = start.y + start.height - height
  }
  return { x, y, width, height }
}

/** The small sign in a round button. It shows when the pointer is near. */
const Sign = ({ d, full = false }: { d: string; full?: boolean }) => <svg className={full ? 'full' : undefined} viewBox="0 0 12 12" aria-hidden="true"><path d={d} /></svg>

export function Window({ win, order, active, gone, children }: { win: Win; order: number; active: boolean; /** Closed, and only here until it is saved. */ gone?: boolean; children: ReactNode }) {
  const box = useRef<HTMLElement>(null)

  /** Lets the window slide from its old place to the new one. Its content is laid out only once. */
  function glide(change: () => void) {
    const el = box.current!
    const a = el.getBoundingClientRect()
    flushSync(change)
    const b = el.getBoundingClientRect()
    if (!b.width || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    el.animate([{ transformOrigin: '0 0', transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(${a.width / b.width}, ${a.height / b.height})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.25, 1, .4, 1)' })
  }

  /** Moves the element itself while dragging and saves once at the end, so nothing redraws in between. */
  function drag(edge: string) {
    return (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || (e.target as Element).closest('button')) return
      const grip = e.currentTarget
      const from = { x: e.clientX, y: e.clientY }
      const filled = win.zoomed || win.half !== null
      let start: Box = win
      if (filled) {
        const r = box.current!.getBoundingClientRect()
        // Pulled by its title bar, it gets its own size back, with the same part of the bar under the pointer.
        start = edge === 'move' ? { width: win.width, height: win.height, x: from.x - ((from.x - r.x) / r.width) * win.width, y: r.y } : { x: r.x, y: r.y, width: r.width, height: r.height }
      }
      let now: Box = start
      let going = false
      grip.setPointerCapture(e.pointerId) // keeps the cursor, and brings the moves outside the app's window
      const move = (m: globalThis.PointerEvent) => {
        if (!going && Math.hypot(m.clientX - from.x, m.clientY - from.y) < STEADY) return
        if (!going && filled) changeWindow(win.id, { ...start, zoomed: false, half: null })
        going = true
        now = moved(start, edge, m.clientX - from.x, m.clientY - from.y)
        if (edge === 'move') offer(m.clientX <= SIDE ? 'left' : m.clientX >= innerWidth - SIDE ? 'right' : null)
        Object.assign(box.current!.style, { left: `${now.x}px`, top: `${now.y}px`, width: `${now.width}px`, height: `${now.height}px` })
      }
      const stop = (u: globalThis.PointerEvent) => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', stop)
        window.removeEventListener('pointercancel', stop)
        const { side } = useOffer.getState()
        offer(null)
        if (!going) return
        // Later it goes back to where the drag began, not half off the screen.
        if (side && u.type === 'pointerup') glide(() => changeWindow(win.id, filled ? { ...start, x: Math.max(20, Math.min(start.x, innerWidth - start.width - 20)), half: side } : { ...start, half: side }))
        else changeWindow(win.id, { x: now.x, y: now.y, width: now.width, height: now.height })
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', stop)
      window.addEventListener('pointercancel', stop)
    }
  }

  // A Files window starts without a path, and the top folder and the Trash have no name of their own.
  const title = win.path === TRASH ? say('window.trash') : (win.path && fileName(win.path)) || win.path || titleOfApp(win.app)
  const zoom = () => glide(() => changeWindow(win.id, { zoomed: !win.zoomed }))
  const place = win.zoomed
    ? { left: 0, top: 'var(--menu-bar)', width: '100%', height: 'calc(100% - var(--menu-bar))' }
    : win.half ? { left: win.half === 'left' ? 0 : '50%', top: 'var(--menu-bar)', width: '50%', height: 'calc(100% - var(--menu-bar))' }
      : { left: win.x, top: win.y, width: win.width, height: win.height }
  return (
    <section ref={box} aria-label={title} style={{ ...place, zIndex: order + 1 }}
      className={`window ${active ? 'active' : ''} ${win.zoomed ? 'zoomed' : win.half ? 'half' : ''}`} hidden={win.minimized || gone}
      onPointerDownCapture={() => focusWindow(win.id)}>
      <div className="frame">
        <header className="titlebar" onPointerDown={drag('move')} onDragStart={(e) => e.preventDefault()} onDoubleClick={zoom}>
          <span className="lights">
            <button className="red" aria-label={say('window.close')} onClick={() => requestClose(win.id)}><Sign d="m3.6 3.6 4.8 4.8m0-4.8L3.6 8.4" /></button>
            <button className="yellow" aria-label={say('window.minimize')} onClick={() => changeWindow(win.id, { minimized: true })}><Sign d="M3 6h6" /></button>
            <button className="green" aria-label={say('window.zoom')} onClick={zoom}><Sign full d={win.zoomed ? 'M5.7 5.7V2.3L2.3 5.7zM6.3 6.3v3.4l3.4-3.4z' : 'M3.1 3.1h4L3.1 7.1zM8.9 8.9h-4l4-4z'} /></button>
          </span>
          <span className="title" title={win.path ?? undefined}>{title}{win.as && <small> {say('window.as', { as: win.as })}</small>}{win.unsaved && win.path && <small> {say('window.notSaved')}</small>}</span>
        </header>
        <div className="content">{children}</div>
      </div>
      {!win.zoomed && EDGES.map((edge) => <span key={edge} className={`edge ${edge}`} onPointerDown={drag(edge)} />)}
    </section>
  )
}
