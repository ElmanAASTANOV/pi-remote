import { useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { createItem, openEntry, renameItem, trashItems } from '../actions'
import type { Entry } from '../backend'
import { howFrom, NOTHING, opensAs, joinPath, pick, sortEntries, type Picked } from '../files'
import { useFolder } from '../folders'
import { desktopFolder, openApp, openSettings, showMenu, tell, useApp } from '../store'
import { ItemIcon } from './icons'
import { NameBox } from './NameBox'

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
  const known = useFolder(as, folder)
  const ready = live && folder !== null

  const shown = sortEntries((known?.entries ?? []).filter((e) => !e.name.startsWith('.')), 'name', false)
  const order = shown.map((e) => e.name)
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
      Escape: () => setPicked(NOTHING),
    }
    const action = actions[e.metaKey ? `cmd+${e.key}` : e.key]
    if (!action) return
    e.preventDefault()
    action()
  }

  return (
    <div className="backdrop" ref={layer} tabIndex={0} role="listbox" aria-multiselectable aria-label="Desktop" data-drop={ready ? folder : undefined} data-as={as ?? undefined}
      onClick={() => setPicked(NOTHING)} onContextMenu={(e) => onMenu(e, null)} onKeyDown={onKey}>
      <div className="items">
        {shown.map((e) => {
          const isFolder = opensAs(e) === 'folder'
          return (
            <div key={e.name} className={known?.waiting.has(e.name) ? 'item sent' : 'item'} role="option" aria-selected={picked.names.has(e.name)} title={e.name}
              data-drop={ready && isFolder && e.usable ? joinPath(folder, e.name) : undefined} data-as={as ?? undefined}
              onClick={(ev) => { ev.stopPropagation(); setPicked(pick(order, picked, e.name, howFrom(ev))) }}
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
          <div className="item">
            <ItemIcon folder={naming.type === 'folder'} link={false} />
            <NameBox fresh start={naming.type === 'file' ? 'untitled.txt' : 'untitled folder'} finish={finishNaming} cancel={() => setNaming(null)} />
          </div>
        )}
      </div>
    </div>
  )
}
