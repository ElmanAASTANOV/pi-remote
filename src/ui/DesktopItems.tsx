import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { createItem, openEntry, renameItem, trashItems } from '../actions'
import type { Entry } from '../backend'
import { desktopSpot, drop, hover, letGo, useCarried } from '../carry'
import { howFrom, NOTHING, opensAs, joinPath, pick, sortEntries, type Picked } from '../files'
import { useFolder } from '../folders'
import { layOut, savePlaces, settle, useSavedPlaces, type Place, type Places } from '../places'
import { desktopFolder, openApp, openSettings, showMenu, tell, useApp } from '../store'
import { useTextSize } from '../textSize'
import { ItemIcon } from './icons'
import { NameBox } from './NameBox'

/** The gap between two items, and the strip at the bottom that new items leave to the Dock. */
const GAP = 6
const DOCK = 90
/** Stands for the item that is being named. No file can have this name. */
const FRESH = '/'

type Naming = { type: 'file' | 'folder' } | { type: 'rename'; from: string }

/** What lies in ~/Desktop on the device, behind all windows. Also takes files dropped from Finder. */
export function DesktopItems() {
  const live = useApp((s) => s.live)
  const home = useApp((s) => s.home)
  const as = useApp((s) => s.as)
  const [picked, setPicked] = useState<Picked>(NOTHING)
  const [naming, setNaming] = useState<Naming | null>(null)
  const layer = useRef<HTMLDivElement>(null)
  const folder = home && desktopFolder()
  const area = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  /** Over a window or the Dock, the picture at the pointer takes over from the icons. */
  const away = useCarried((s) => s.shown && s.load?.folder === folder)
  const [drag, setDrag] = useState<{ names: ReadonlySet<string>; x: number; y: number } | null>(null)
  /** The press that may become a drag. */
  const press = useRef<{ name: string; x: number; y: number; names: ReadonlySet<string> | null } | null>(null)
  /** True after a drag, until the click that ends it has passed. */
  const dragged = useRef(false)
  const device = useApp((s) => s.device?.id)
  const known = useFolder(as, folder)
  const ready = live && folder !== null

  const shown = sortEntries((known?.entries ?? []).filter((e) => !e.name.startsWith('.')), 'name', false)
  const saved = useSavedPlaces(device, folder)
  const cell = 92 * useTextSize((s) => s.scale)
  const step = cell + GAP
  const room = { col: (size.width - cell) / step, row: (size.height - cell) / step, rows: Math.max(1, Math.floor((size.height - DOCK + GAP) / step)) }
  const fresh = naming && naming.type !== 'rename'
  const places = layOut([...shown.map((e) => e.name), ...(fresh ? [FRESH] : [])], saved, room)
  // Arrow keys and ranges go down each column, from the right, as the eye does.
  const order = shown.map((e) => e.name).sort((a, b) => {
    const [p, q] = [places.get(a)!, places.get(b)!]
    return Math.round(p.col) - Math.round(q.col) || p.row - q.row
  })
  const chosen = shown.filter((e) => picked.names.has(e.name))

  const open = (e: Entry) => folder && openEntry(folder, e, as)
  const rename = (e: Entry) => (e.usable ? setNaming({ type: 'rename', from: e.name }) : tell({ bad: true, text: "This name is not valid text, so the app can't change it." }))
  const toTrash = (all: Entry[]) => folder && void trashItems(folder, all.filter((e) => e.usable).map((e) => e.name), as)

  function finishNaming(name: string): boolean {
    if (!naming || !folder) return true
    const refused = naming.type === 'rename' ? renameItem(folder, naming.from, name, as) : createItem(folder, naming.type, name, as)
    if (refused) {
      tell({ bad: true, text: refused })
      return false
    }
    tell(null)
    setNaming(null)
    setPicked(pick([], NOTHING, name, 'one'))
    layer.current?.focus()
    return true
  }

  useLayoutEffect(() => {
    const el = area.current!
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  function onPress(e: PointerEvent, name: string) {
    dragged.current = false
    if (e.button !== 0 || e.ctrlKey || naming) return
    press.current = { name, x: e.clientX, y: e.clientY, names: null }
  }

  function onMove(e: PointerEvent) {
    const p = press.current
    if (!p) return
    const [x, y] = [e.clientX - p.x, e.clientY - p.y]
    if (!p.names) {
      if (Math.hypot(x, y) < 5) return
      e.currentTarget.setPointerCapture(e.pointerId)
      p.names = picked.names.has(p.name) ? picked.names : new Set([p.name])
      if (!picked.names.has(p.name)) setPicked(pick(order, NOTHING, p.name, 'one'))
      dragged.current = true
      layer.current?.focus()
    }
    setDrag({ names: p.names, x, y })
    const load = loadOf(p.names)
    if (load) hover(load, e.clientX, e.clientY, false)
  }

  const loadOf = (names: ReadonlySet<string>) => (ready ? { folder, as, entries: shown.filter((e) => names.has(e.name) && e.usable) } : null)

  // Items that come from a Files window land where the pointer is.
  useEffect(() => {
    desktopSpot.put = (names, x, y) => {
      if (!device || !folder) return
      const box = area.current!.getBoundingClientRect()
      const next: Places = Object.fromEntries(shown.map(({ name }) => [name, Object.hasOwn(saved, name) ? saved[name]! : places.get(name)!]))
      const others = Object.values(next)
      for (const name of names) {
        next[name] = settle({ col: (box.right - x - cell / 2) / step, row: (y - box.top - cell / 2) / step }, others, room)
        others.push(next[name]!)
      }
      savePlaces(device, folder, next)
    }
    return () => void (desktopSpot.put = null)
  })

  function stopDrag() {
    press.current = null
    setDrag(null)
    letGo()
  }

  function onRelease(e: PointerEvent) {
    const names = press.current?.names
    const load = names && loadOf(names)
    const [x, y] = press.current ? [e.clientX - press.current.x, e.clientY - press.current.y] : [0, 0]
    if (load && drop(load, e.clientX, e.clientY)) {
      press.current = null
      return setDrag(null)
    }
    stopDrag()
    if (!names || !device || !folder) return
    // Under a window nobody would find them again, so they go back.
    if (document.elementsFromPoint(e.clientX, e.clientY).some((el) => el.closest('.window'))) return
    const box = area.current!.getBoundingClientRect()
    const dock = document.querySelector('.dock')?.getBoundingClientRect()
    const rest: Places = {}
    // The others stay where they are from now on, also those that only lined up by name so far.
    for (const { name } of shown) if (!names.has(name)) rest[name] = Object.hasOwn(saved, name) ? saved[name]! : places.get(name)!
    const others: Place[] = shown.filter((i) => !names.has(i.name)).map((i) => places.get(i.name)!)
    for (const { name } of shown) {
      if (!names.has(name)) continue
      const from = places.get(name)!
      const want = { col: from.col - x / step, row: from.row + y / step }
      const right = box.right - Math.min(Math.max(want.col, 0), room.col) * step
      if (dock && right > dock.left && right - cell < dock.right) want.row = Math.min(want.row, (dock.top - GAP - cell - box.top) / step)
      rest[name] = settle(want, others, room)
      others.push(rest[name]!)
    }
    savePlaces(device, folder, rest)
  }

  function onMenu(e: MouseEvent, target: Entry | null) {
    const all = target && picked.names.has(target.name) ? chosen : target ? [target] : []
    if (all.length < 2) setPicked(target ? pick(order, NOTHING, target.name, 'one') : NOTHING)
    if (all.length > 1) return showMenu(e, [{ label: `Move ${all.length} items to Trash`, run: () => toTrash(all) }])
    if (target) {
      return showMenu(e, [
        { label: 'Open', run: () => open(target) },
        { label: 'Rename', run: () => rename(target) },
        { label: 'Show in Files', run: () => openApp('files', false, folder) },
        null,
        { label: 'Move to Trash', run: () => toTrash([target]) },
      ])
    }
    showMenu(e, [
      { label: 'New folder', disabled: !ready, run: () => setNaming({ type: 'folder' }) },
      { label: 'New file', disabled: !ready, run: () => setNaming({ type: 'file' }) },
      null,
      { label: 'Line up by name', disabled: Object.keys(saved).length === 0, run: () => device && folder && savePlaces(device, folder, null) },
      { label: 'Wallpaper and appearance…', run: () => openSettings('look') },
    ])
  }

  function onKey(e: KeyboardEvent) {
    if (naming) return
    const move = (by: number) => {
      const at = picked.at === null ? -1 : order.indexOf(picked.at)
      const next = order[Math.max(0, Math.min(at + by, order.length - 1))]
      if (next) setPicked(pick(order, picked, next, e.shiftKey ? 'range' : 'one'))
    }
    const one = chosen.length === 1 ? chosen[0]! : null
    const actions: Record<string, () => void> = {
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
      Enter: () => one && rename(one),
      'cmd+a': () => setPicked({ names: new Set(order), from: order[0] ?? null, at: order.at(-1) ?? null }),
      'cmd+o': () => one && open(one),
      'cmd+ArrowDown': () => one && open(one),
      'cmd+Backspace': () => toTrash(chosen),
      Escape: () => (press.current ? stopDrag() : setPicked(NOTHING)),
    }
    const action = actions[e.metaKey ? `cmd+${e.key}` : e.key]
    if (!action) return
    e.preventDefault()
    action()
  }

  const at = (name: string) => {
    const p = places.get(name)!
    return { right: p.col * step, top: p.row * step, transform: drag?.names.has(name) ? `translate(${drag.x}px, ${drag.y}px)` : undefined }
  }

  return (
    <div className="backdrop" ref={layer} tabIndex={0} role="listbox" aria-multiselectable aria-label="Desktop" data-drop={ready ? folder : undefined} data-as={as ?? undefined}
      onClick={() => !dragged.current && setPicked(NOTHING)} onPointerDownCapture={() => (dragged.current = false)} onContextMenu={(e) => onMenu(e, null)} onKeyDown={onKey}>
      <div className="items" ref={area}>
        {shown.map((e) => {
          const isFolder = opensAs(e) === 'folder'
          return (
            <div key={e.name} className={`item${known?.waiting.has(e.name) ? ' sent' : ''}${drag?.names.has(e.name) ? (away ? ' dragged away' : ' dragged') : ''}`} style={at(e.name)} role="option" aria-selected={picked.names.has(e.name)} title={e.name}
              data-drop={ready && isFolder && e.usable ? joinPath(folder, e.name) : undefined} data-as={as ?? undefined}
              onPointerDown={(ev) => onPress(ev, e.name)} onPointerMove={onMove} onPointerUp={onRelease} onPointerCancel={stopDrag}
              onClick={(ev) => { ev.stopPropagation(); if (!dragged.current) setPicked(pick(order, picked, e.name, howFrom(ev))) }}
              onDoubleClick={() => open(e)} onContextMenu={(ev) => onMenu(ev, e)}>
              <ItemIcon folder={isFolder} link={e.kind === 'link'} />
              {naming?.type === 'rename' && naming.from === e.name ? (
                <NameBox start={e.name} finish={finishNaming} cancel={() => setNaming(null)} />
              ) : (
                <span className="item-name">{e.name}</span>
              )}
            </div>
          )
        })}
        {naming && naming.type !== 'rename' && (
          <div className="item" style={at(FRESH)}>
            <ItemIcon folder={naming.type === 'folder'} link={false} />
            <NameBox fresh start={naming.type === 'file' ? 'untitled.txt' : 'untitled folder'} finish={finishNaming} cancel={() => setNaming(null)} />
          </div>
        )}
      </div>
    </div>
  )
}
