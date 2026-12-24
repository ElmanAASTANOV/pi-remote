import { useRef, type PointerEvent, type ReactNode } from 'react'
import { TRASH } from '../files'
import { changeWindow, fileName, focusWindow, requestClose, type Win } from '../store'
import { menuBar } from '../textSize'
import { APPS } from './icons'

const MIN_WIDTH = 420
const MIN_HEIGHT = 260
const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const
type Box = Pick<Win, 'x' | 'y' | 'width' | 'height'>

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

export function Window({ win, order, active, children }: { win: Win; order: number; active: boolean; children: ReactNode }) {
  const box = useRef<HTMLElement>(null)

  /** Moves the element itself while dragging and saves once at the end, so nothing redraws in between. */
  function drag(edge: string) {
    return (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || win.zoomed || (e.target as Element).closest('button')) return
      const grip = e.currentTarget
      const from = { x: e.clientX, y: e.clientY }
      let now: Box = win
      grip.setPointerCapture(e.pointerId)
      const move = (m: globalThis.PointerEvent) => {
        now = moved(win, edge, m.clientX - from.x, m.clientY - from.y)
        Object.assign(box.current!.style, { left: `${now.x}px`, top: `${now.y}px`, width: `${now.width}px`, height: `${now.height}px` })
      }
      const stop = () => {
        grip.removeEventListener('pointermove', move)
        grip.removeEventListener('pointerup', stop)
        grip.removeEventListener('pointercancel', stop)
        changeWindow(win.id, { x: now.x, y: now.y, width: now.width, height: now.height })
      }
      grip.addEventListener('pointermove', move)
      grip.addEventListener('pointerup', stop)
      grip.addEventListener('pointercancel', stop)
    }
  }

  // A Files window starts without a path, and the top folder and the Trash have no name of their own.
  const title = win.path === TRASH ? 'Trash' : (win.path && fileName(win.path)) || win.path || APPS[win.app].title
  const zoom = () => changeWindow(win.id, { zoomed: !win.zoomed })
  const place = win.zoomed
    ? { left: 0, top: 'var(--menu-bar)', width: '100%', height: 'calc(100% - var(--menu-bar))' }
    : { left: win.x, top: win.y, width: win.width, height: win.height }
  return (
    <section ref={box} aria-label={title} style={{ ...place, zIndex: order + 1 }}
      className={`window ${active ? 'active' : ''} ${win.zoomed ? 'zoomed' : ''}`} hidden={win.minimized}
      onPointerDownCapture={() => focusWindow(win.id)}>
      <div className="frame">
        <header className="titlebar" onPointerDown={drag('move')} onDoubleClick={zoom}>
          <span className="lights">
            <button className="red" aria-label="Close" onClick={() => requestClose(win.id)} />
            <button className="yellow" aria-label="Minimize" onClick={() => changeWindow(win.id, { minimized: true })} />
            <button className="green" aria-label="Zoom" onClick={zoom} />
          </span>
          <span className="title" title={win.path ?? undefined}>{title}{win.as && <small> as {win.as}</small>}{win.unsaved && <small> not saved</small>}</span>
        </header>
        <div className="content">{children}</div>
      </div>
      {!win.zoomed && EDGES.map((edge) => <span key={edge} className={`edge ${edge}`} onPointerDown={drag(edge)} />)}
    </section>
  )
}
