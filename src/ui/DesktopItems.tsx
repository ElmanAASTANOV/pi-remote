import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { say } from '../language'
import { openAsText, openerOf } from '../programs'
import { createItem, openEntry, renameItem, saveToMac, sendItems, startUpload, trashItems } from '../actions'
import type { Entry } from '../backend'
import { desktopSpot, drop, handOut, hover, letGo, useCarried } from '../carry'
import { chooseHere } from '../choose'
import { dropCut, keepForPaste, paste, pasteLabel, useClip } from '../clipboard'
import { howFrom, NOTHING, opensAs, joinPath, pick, sortEntries, type Picked } from '../files'
import { flipHidden, useFilesView } from '../filesView'
import { useFolder } from '../folders'
import { keyName } from '../keys'
import { lasso } from '../lasso'
import { layOut, savePlaces, settle, useSavedPlaces, type Place, type Places } from '../places'
import { canPeek } from '../preview'
import { desktopFolder, openApp, openSettings, showMenu, tell, useApp, type MenuItem } from '../store'
import { useTextSize } from '../textSize'
import { addPins } from '../pins'
import { QuickLook } from './files/Preview'
import { EntryIcon, ItemIcon } from './icons'
import { NameBox } from './NameBox'
import { isMac } from '../system'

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
  const hidden = useFilesView((s) => s.hidden)
  const clip = useClip((s) => s.clip)
  const [quick, setQuick] = useState(false)
  const closeQuick = useCallback(() => setQuick(false), [])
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

  const shown = sortEntries((known?.entries ?? []).filter((e) => hidden || !e.name.startsWith('.')), 'name', false)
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

  const open = (e: Entry) => {
    if (!folder) return
    if (canPeek(e) !== 'picture') return openEntry(folder, e, as)
    setPicked(pick([], NOTHING, e.name, 'one'))
    setQuick(true)
  }
  const usable = (all: Entry[]) => all.filter((e) => e.usable).map((e) => e.name)
  const keep = (all: Entry[], cut: boolean) => folder && keepForPaste(folder, usable(all), as, cut)
  const mark = (names: string[]) => setPicked({ names: new Set(names), from: names[0] ?? null, at: names.at(-1) ?? null })
  /** With a place, the new items land there. */
  const pasteHere = (move = false, at?: { x: number; y: number }) => folder && ready && paste(folder, as, move, (names) => { mark(names); if (at) desktopSpot.put?.(names, at.x, at.y) })
  const duplicate = (all: Entry[]) => folder && void sendItems('copy', folder, usable(all), folder, as, mark)
  const cut = clip?.cut && clip.folder === folder ? clip.names : null
  const upload = () => chooseHere(say('desktopItems.foldersGoUpWith'), async (paths) => { if (paths.length && folder) await startUpload(paths, folder, as) })
  const rename = (e: Entry) => (e.usable ? setNaming({ type: 'rename', from: e.name }) : tell({ bad: true, text: say('desktopItems.nameNotValidText') }))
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
    if (e.button !== 0 || (isMac && e.ctrlKey) || naming) return
    press.current = { name, x: e.clientX, y: e.clientY, names: null }
    // From the start, or a quick flick would leave the icon before it notices.
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function onMove(e: PointerEvent) {
    const p = press.current
    if (!p) return
    const [x, y] = [e.clientX - p.x, e.clientY - p.y]
    if (!p.names) {
      if (Math.hypot(x, y) < 5) return
      p.names = picked.names.has(p.name) ? picked.names : new Set([p.name])
      if (!picked.names.has(p.name)) setPicked(pick(order, NOTHING, p.name, 'one'))
      dragged.current = true
      layer.current?.focus()
    }
    setDrag({ names: p.names, x, y })
    const load = loadOf(p.names)
    if (!load) return
    hover(load, e, false)
    if (load.entries.length) handOut(load, e, () => { press.current = null; setDrag(null) })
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
    if (load && drop(load, e)) {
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
    const at = { x: e.clientX, y: e.clientY }
    if (all.length) {
      const one = all.length === 1 ? all[0]! : null
      const into = one && folder && opensAs(one) === 'folder' && one.usable ? joinPath(folder, one.name) : null
      return showMenu(e, [
        ...(one ? [{ label: say('desktopItems.open'), run: () => open(one) }, { label: say('desktopItems.quickLook'), icon: 'eye' as const, keys: 'space', run: () => setQuick(true) }, ...(folder && opensAs(one) === 'file' && one.usable && openerOf(one.name) ? [{ label: say('desktopItems.openAsText'), run: () => openAsText(joinPath(folder, one.name), as) }] : []), { label: say('desktopItems.showFiles'), run: () => openApp('files', false, folder) }, null] : []),
        { label: one ? say('desktopItems.copy') : say('desktopItems.copyItems', { n: all.length }), icon: 'copy', keys: '⌘C', run: () => keep(all, false) },
        { label: say('desktopItems.cut'), icon: 'cut', keys: '⌘X', run: () => keep(all, true) },
        ...(into && clip ? [{ label: say('desktopItems.pasteInto', { name: one!.name }), icon: 'paste' as const, run: () => paste(into, as) }] : []),
        { label: say('desktopItems.duplicate'), keys: '⌘D', run: () => duplicate(all) },
        { label: say('desktopItems.saveToThis'), icon: 'download', disabled: !ready, run: () => folder && void saveToMac(folder, all, as) },
        ...(into ? [{ label: say('desktopItems.addSidebar'), icon: 'plus' as const, run: () => addPins([into]) }] : []),
        null,
        ...(one ? [{ label: say('desktopItems.rename'), keys: '↩', run: () => rename(one) }] : []),
        { label: one ? say('desktopItems.moveTrash') : say('desktopItems.moveItemsTrash', { n: all.length }), icon: 'trash', keys: '⌘⌫', run: () => toTrash(all) },
      ] satisfies MenuItem[])
    }
    showMenu(e, [
      { label: say('desktopItems.newFolder'), icon: 'newFolder', keys: '⇧⌘N', disabled: !ready, run: () => setNaming({ type: 'folder' }) },
      { label: say('desktopItems.newFile'), icon: 'newFile', disabled: !ready, run: () => setNaming({ type: 'file' }) },
      { label: say('desktopItems.addFilesOrFolders'), icon: 'upload', disabled: !ready, run: upload },
      null,
      { label: pasteLabel(clip), icon: 'paste', keys: '⌘V', disabled: !ready || !clip, run: () => pasteHere(false, at) },
      ...(clip && !clip.cut ? [{ label: say('desktopItems.moveHereInstead'), keys: '⌥⌘V', disabled: !ready, run: () => pasteHere(true, at) }] : []),
      null,
      { label: hidden ? say('desktopItems.dontShowHiddenFiles') : say('desktopItems.showHiddenFiles'), keys: '⇧⌘.', run: flipHidden },
      { label: say('desktopItems.lineUpByName'), disabled: Object.keys(saved).length === 0, run: () => device && folder && savePlaces(device, folder, null) },
      { label: say('desktopItems.wallpaperAppearance'), run: () => openSettings('look') },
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
      'shift+ArrowDown': () => move(1),
      'shift+ArrowUp': () => move(-1),
      Enter: () => one && rename(one),
      Space: () => one && setQuick(true),
      'cmd+a': () => mark(order),
      'cmd+c': () => keep(chosen, false),
      'cmd+x': () => keep(chosen, true),
      'cmd+v': () => pasteHere(),
      'cmd+alt+v': () => pasteHere(true),
      'cmd+d': () => duplicate(chosen),
      'cmd+shift+n': () => ready && setNaming({ type: 'folder' }),
      'cmd+shift+.': flipHidden,
      'cmd+o': () => one && open(one),
      'cmd+ArrowDown': () => one && open(one),
      'cmd+Backspace': () => toTrash(chosen),
      Escape: () => (press.current ? stopDrag() : dropCut() || setPicked(NOTHING)),
    }
    const action = actions[keyName(e)]
    if (!action) return
    e.preventDefault()
    action()
  }

  const at = (name: string) => {
    const p = places.get(name)!
    return { right: p.col * step, top: p.row * step, transform: drag?.names.has(name) ? `translate(${drag.x}px, ${drag.y}px)` : undefined }
  }

  return (
    <div className="backdrop" ref={layer} tabIndex={0} role="listbox" aria-multiselectable aria-label={say('desktopItems.desktop')} data-drop={ready ? folder : undefined} data-as={as ?? undefined}
      onClick={() => !dragged.current && setPicked(NOTHING)} onPointerDownCapture={() => (dragged.current = false)}
      onPointerDown={(e) => !naming && !(e.target as Element).closest('.item') && lasso(e, e.currentTarget, (names, add) => setPicked((old) => ({ names: new Set(add ? [...old.names, ...names] : names), from: names[0] ?? null, at: null })))} onContextMenu={(e) => onMenu(e, null)} onKeyDown={onKey}>
      <div className="items" ref={area}>
        {shown.map((e) => {
          const isFolder = opensAs(e) === 'folder'
          return (
            <div key={e.name} data-name={e.name} className={`item${known?.waiting.has(e.name) ? ' sent' : ''}${cut?.includes(e.name) ? ' cut' : ''}${e.name.startsWith('.') ? ' faint' : ''}${drag?.names.has(e.name) ? (away ? ' dragged away' : ' dragged') : ''}`} style={at(e.name)} role="option" aria-selected={picked.names.has(e.name)} title={e.name}
              data-drop={ready && isFolder && e.usable ? joinPath(folder, e.name) : undefined} data-as={as ?? undefined}
              onPointerDown={(ev) => onPress(ev, e.name)} onPointerMove={onMove} onPointerUp={onRelease} onPointerCancel={stopDrag}
              onClick={(ev) => { ev.stopPropagation(); if (!dragged.current) setPicked(pick(order, picked, e.name, howFrom(ev))) }}
              onDoubleClick={() => open(e)} onContextMenu={(ev) => onMenu(ev, e)}>
              <EntryIcon entry={e} />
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
            <ItemIcon drawing={naming.type === 'folder' ? 'folder' : 'plain'} />
            <NameBox fresh start={say(naming.type === 'file' ? 'files.untitledFile' : 'files.untitledFolder')} finish={finishNaming} cancel={() => setNaming(null)} />
          </div>
        )}
      </div>
      {quick && folder && chosen.length === 1 && <QuickLook folder={folder} entry={chosen[0]!} as={as} close={closeQuick} open={() => open(chosen[0]!)} />}
    </div>
  )
}
