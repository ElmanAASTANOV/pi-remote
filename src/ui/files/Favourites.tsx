import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { say } from '../../language'
import { useCarried } from '../../carry'
import { opensAs, TRASH } from '../../files'
import { addPins, pinName as nameOf, pinSign, removePin, reorder, savePins, usePins, usualPins } from '../../pins'
import { useApp, type MenuItem } from '../../store'
import { Icon, type IconName } from '../icons'

/** The folders you chose. Drag a folder in to add it, up or down to order them, and out to take it away. */
export function Favourites({ here, home, place }: { here: string; home: string | null; place: (name: string, icon: IconName, path: string, extra: ReactNode, menu: MenuItem[]) => ReactNode }) {
  const device = useApp((s) => s.device?.id ?? '')
  const own = usePins((s) => s.all[device])
  const pins = own ?? usualPins(home)
  /** A folder is on its way, so show where it can go. */
  const offered = useCarried((s) => !!s.load && !s.ends && s.load.entries.every((e) => opensAs(e) === 'folder' && e.usable))
  const box = useRef<HTMLDivElement>(null)
  /** Shows on every row how to take it away or move it, and below them what you could add. */
  const [editing, setEditing] = useState(false)
  const signOf = (path: string) => pinSign(path, home)
  const isNew = here !== TRASH && !pins.includes(here)
  const more = [...new Set([...(isNew ? [here] : []), ...usualPins(home)])].filter((p) => !pins.includes(p))
  const [drag, setDrag] = useState<{ from: number; to: number; y: number; high: number; out: boolean } | null>(null)

  function press(e: PointerEvent, from: number) {
    if (e.button !== 0 || e.ctrlKey) return
    const row = e.currentTarget as HTMLElement
    const high = row.getBoundingClientRect().height + 1
    const edge = box.current!.getBoundingClientRect()
    const [x0, y0] = [e.clientX, e.clientY]
    let now: typeof drag = null
    const over = new AbortController()
    const options = { signal: over.signal, capture: true }
    window.addEventListener('pointermove', (m) => {
      const y = m.clientY - y0
      if (!now && Math.hypot(m.clientX - x0, y) < 5) return
      now = { from, y, high, to: Math.max(0, Math.min(from + Math.round(y / high), pins.length - 1)), out: m.clientX > edge.right + 40 || m.clientX < edge.left - 40 }
      setDrag(now)
    }, options)
    const stop = (u: Event) => {
      over.abort()
      setDrag(null)
      if (!now) return
      const eat = (c: Event) => c.stopPropagation()
      window.addEventListener('click', eat, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', eat, { capture: true }))
      if (u.type !== 'pointerup') return
      if (now.out) removePin(pins[from]!)
      else if (now.to !== from) savePins(device, reorder(pins, from, now.to))
    }
    window.addEventListener('pointerup', stop, options)
    window.addEventListener('pointercancel', stop, options)
  }

  return (
    <div className={`fs-fav${drag ? ' moving' : ''}`} ref={box} data-pin="">
      {/* It takes the place of the heading, so that nothing moves under the pointer. */}
      <h4 className={offered ? 'fs-slot' : 'fs-fav-head'}>
        {offered ? <><Icon name="plus" size={13} />{say('favourites.dropHereAdd')}</> : (
          <>
            <span>{say('favourites.favourites')}</span>
            <button type="button" aria-pressed={editing} aria-label={editing ? say('favourites.doneWithFavourites') : say('favourites.editFavourites')} title={editing ? say('favourites.done') : say('favourites.editFavourites')} onClick={() => setEditing(!editing)}><Icon name={editing ? 'check' : 'edit'} size={13} /></button>
          </>
        )}
      </h4>
      {pins.map((path, i) => {
        const held = drag?.from === i
        const shift = !drag ? 0 : held ? drag.y : drag.out ? (i > drag.from ? -drag.high : 0) : i > drag.from && i <= drag.to ? -drag.high : i < drag.from && i >= drag.to ? drag.high : 0
        return (
          <div key={path} className={held ? (drag.out ? 'held out' : 'held') : undefined} style={shift ? { transform: `translateY(${shift}px)` } : undefined} onPointerDown={(e) => press(e, i)}>
            {editing && <button type="button" className="fs-minus" aria-label={say('favourites.remove', { path: nameOf(path) })} title={say('favourites.removeFromSidebar')} onPointerDown={(e) => e.stopPropagation()} onClick={() => removePin(path)}><i /></button>}
            {place(nameOf(path), signOf(path), path, held && drag.out ? <small>{say('favourites.remove2')}</small> : editing ? <span className="fs-grip" title={say('favourites.dragUpOrDown')}><Icon name="list" size={14} /></span> : null, [
              null,
              { label: say('favourites.moveUp'), disabled: i === 0, run: () => savePins(device, reorder(pins, i, i - 1)) },
              { label: say('favourites.moveDown'), disabled: i === pins.length - 1, run: () => savePins(device, reorder(pins, i, i + 1)) },
              { label: say('favourites.removeFromSidebar2'), icon: 'close', run: () => removePin(path) },
              ...(own ? [null, { label: say('favourites.backUsualPlaces'), run: () => savePins(device, null) }] : []),
            ])}
          </div>
        )
      })}
      {!pins.length && <p className="empty">{say('favourites.dragFoldersHere')}</p>}
      {editing && (
        <div className="fs-fav-more">
          {more.length > 0 && <small>{say('favourites.canAdd')}</small>}
          {more.map((path) => (
            <button type="button" key={path} title={path} aria-label={say('favourites.add', { path: nameOf(path) })} onClick={() => addPins([path])}><b><Icon name="plus" size={11} /></b><span>{nameOf(path)}</span>{path === here && <small>{say('favourites.openNow')}</small>}</button>
          ))}
          <p>{say('favourites.openAnyFolderShows')}</p>
          {own && <button type="button" className="fs-usual" title={say('favourites.backListNewDevice')} onClick={() => savePins(device, null)}><Icon name="putBack" size={14} /><span>{say('favourites.usualPlaces')}</span></button>}
        </div>
      )}
    </div>
  )
}
