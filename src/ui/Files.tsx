import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { createItem, openEntry, renameItem, trashItems } from '../actions'
import { backend, toSshError, type Entry, type SshError } from '../backend'
import { press, useCarried } from '../carry'
import { crumbs, howFrom, joinPath, modeText, NOTHING, opensAs, parentOf, pick, sortEntries, TRASH, type Picked, type SortKey } from '../files'
import { readFolder, useFolder } from '../folders'
import { bytes, deviceTime } from '../format'
import { changeWindow, fileName, showMenu, tell, useApp, type Win } from '../store'
import { Icon, type IconName } from './icons'
import { NameBox } from './NameBox'
import { Permissions } from './Permissions'
import { Trash } from './Trash'

const PLACES: { name: string; path: string; icon: IconName }[] = [
  { name: 'Home', path: '', icon: 'home' },
  { name: 'Whole device', path: '/', icon: 'storage' },
  { name: 'Configuration', path: '/etc', icon: 'gear' },
  { name: 'Logs', path: '/var/log', icon: 'log' },
  { name: 'Trash', path: TRASH, icon: 'trash' },
]

/** A name being typed: for a new item, or for an existing one. */
type Naming = { type: 'file' | 'folder' } | { type: 'rename'; from: string }

export function Files({ win, active }: { win: Win; active: boolean }) {
  const clock = useApp((s) => s.info!.clock)
  const user = useApp((s) => s.info!.user)
  const version = useApp((s) => s.filesVersion)
  const { as } = win
  const signedInHome = useApp((s) => (s.as === as ? s.home : null))
  const [trail, setTrail] = useState({ paths: [win.path ?? signedInHome ?? ''], at: 0 })
  const [picked, setPicked] = useState<Picked>(NOTHING)
  const [naming, setNaming] = useState<Naming | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  /** Why the folder can't be shown at all. */
  const [blocked, setBlocked] = useState<SshError | null>(null)
  const [loading, setLoading] = useState(true)
  const [hidden, setHidden] = useState(false)
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: 'name', down: false })
  const list = useRef<HTMLDivElement>(null)
  const [foundHome, setHome] = useState<string | null>(null)
  const home = foundHome ?? signedInHome
  const wanted = trail.paths[trail.at]!
  const inTrash = wanted === TRASH
  const seen = useFolder(as, inTrash ? null : wanted)
  const folder = blocked ? null : seen
  /** Who may do more here than the user this window acts as. */
  const helper = blocked ? (blocked.helper ?? 'root') : (folder?.helper ?? null)
  const shownPath = useRef(win.path)

  const setPath = useCallback((path: string) => {
    shownPath.current = path
    changeWindow(win.id, { path })
  }, [win.id])

  // Another window gave this folder, or one above it, a new name.
  useEffect(() => {
    if (win.path === shownPath.current || win.path === null) return
    const path = win.path
    shownPath.current = path
    setTrail(({ paths, at }) => ({ paths: paths.with(at, path), at }))
  }, [win.path])

  // Show what we saw last time at once, then ask the device. Late answers for another folder are dropped.
  useEffect(() => {
    if (inTrash) return setPath(TRASH)
    let current = true
    setLoading(true)
    if (wanted) setPath(wanted)
    const asked = performance.now()
    readFolder(as, wanted).then(
      (found) => {
        backend.report(`${found.path} listed in ${Math.round(performance.now() - asked)} ms, ${found.entries.length} items`)
        if (!wanted) setHome(found.path)
        if (!current) return
        setPath(found.path)
        setLoading(false)
        setBlocked(null)
      },
      (e) => {
        if (!current) return
        const error = toSshError(e)
        setLoading(false)
        if (as !== null && (error.kind === 'stopped' || error.kind === 'noAdmin')) {
          // No way to act as somebody else, so go on as before.
          if (error.kind === 'noAdmin') tell({ bad: true, text: `${error.message}.` })
          return changeWindow(win.id, { as: null })
        }
        if (error.kind === 'missing' || error.kind === 'denied') {
          setBlocked(error)
        } else setProblem(`Can't read ${wanted || 'the home folder'}. ${error.message}`)
      },
    )
    return () => void (current = false)
  }, [as, wanted, inTrash, version, win.id, setPath])

  const clear = () => {
    setPicked(NOTHING)
    setNaming(null)
    setProblem(null)
    setBlocked(null)
  }
  const go = (path: string) => {
    clear()
    path ||= home ?? ''
    setTrail(({ paths, at }) => (paths[at] === path ? { paths, at } : { paths: [...paths.slice(0, at + 1), path], at: at + 1 }))
  }
  const step = (by: number) => {
    clear()
    setTrail(({ paths, at }) => ({ paths, at: at + by }))
  }
  function actAs(who: string | null) {
    clear()
    setHome(null)
    changeWindow(win.id, { as: who })
  }

  const shown = useMemo(
    () => sortEntries((folder?.entries ?? []).filter((e) => hidden || !e.name.startsWith('.')), sort.key, sort.down),
    [folder, hidden, sort],
  )
  const order = useMemo(() => shown.map((e) => e.name), [shown])
  // Items that are gone by now don't count.
  const chosen = shown.filter((e) => picked.names.has(e.name))
  const entry = chosen.length === 1 ? chosen[0]! : null
  const canWrite = !!folder?.writable && !blocked
  const here = blocked ? wanted : (folder?.path ?? (wanted || home || '/'))
  const actingUser = as ?? user
  const main = useRef<HTMLDivElement>(null)
  /** The items of this folder that are being dragged right now. */
  const carried = useCarried((s) => (s.load && !s.ends && s.load.folder === here && s.load.as === as ? s.load.entries : null))

  // Something dragged has rested on a folder for a while.
  const goLate = useRef(go)
  goLate.current = go
  useEffect(() => {
    const opens = (e: Event) => goLate.current((e as CustomEvent<string>).detail)
    const el = main.current!
    el.addEventListener('opens', opens)
    return () => el.removeEventListener('opens', opens)
  }, [])

  const grab = (e: Entry) => {
    const all = (picked.names.has(e.name) ? chosen : [e]).filter((i) => i.usable)
    if (!picked.names.has(e.name)) setPicked(pick(order, NOTHING, e.name, 'one'))
    return all.length ? { folder: here, entries: all, as } : null
  }

  useEffect(() => {
    if (active && !naming) list.current?.focus({ preventScroll: true })
  }, [active, naming, wanted, blocked])
  useEffect(() => {
    list.current?.querySelector('[data-at]')?.scrollIntoView({ block: 'nearest' })
  }, [picked])

  const open = (e: Entry) => openEntry(here, e, as, go)
  const startRename = (e: Entry) => (e.usable ? setNaming({ type: 'rename', from: e.name }) : setProblem("This name is not valid text, so the app can't change it."))
  const startNew = (type: 'file' | 'folder') => {
    setPicked(NOTHING)
    setNaming({ type })
    list.current?.scrollTo({ top: 0 })
  }
  const toTrash = (entries: Entry[]) => {
    if (entries.some((e) => !e.usable)) return setProblem("One of these names is not valid text, so the app can't delete it.")
    void trashItems(here, entries.map((e) => e.name), as)
  }

  function finishNaming(name: string): boolean {
    if (!naming) return true
    const refused = naming.type === 'rename' ? renameItem(here, naming.from, name, as) : createItem(here, naming.type, name, as)
    setProblem(refused)
    if (refused) return false
    if (name.startsWith('.')) setHidden(true) // otherwise it would seem to vanish
    setNaming(null)
    setPicked(pick([], NOTHING, name, 'one'))
    return true
  }

  function onKey(e: KeyboardEvent) {
    if (naming || (e.target as Element).closest('input, .info')) return
    const move = (by: number) => {
      const at = picked.at === null ? -1 : order.indexOf(picked.at)
      const next = order[at < 0 ? (by > 0 ? 0 : order.length - 1) : Math.max(0, Math.min(at + by, order.length - 1))]
      if (next) setPicked(pick(order, picked, next, e.shiftKey ? 'range' : 'one'))
    }
    const key = e.metaKey ? `cmd+${e.key}` : e.key
    const actions: Record<string, () => void> = {
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
      Enter: () => entry && canWrite && startRename(entry),
      'cmd+a': () => setPicked({ names: new Set(order), from: order[0] ?? null, at: order.at(-1) ?? null }),
      'cmd+Backspace': () => canWrite && toTrash(chosen),
      'cmd+ArrowDown': () => entry && open(entry),
      'cmd+o': () => entry && open(entry),
      'cmd+ArrowUp': () => here !== '/' && go(parentOf(here)),
      'cmd+[': () => trail.at > 0 && step(-1),
      'cmd+]': () => trail.at < trail.paths.length - 1 && step(1),
      Escape: () => setPicked(NOTHING),
    }
    if (!actions[key]) return
    e.preventDefault()
    actions[key]()
  }

  function onMenu(e: MouseEvent, target: Entry | null) {
    // A right click on one of several marked items means all of them.
    const all = target && picked.names.has(target.name) ? chosen : target ? [target] : []
    if (all.length < 2) setPicked(target ? pick(order, NOTHING, target.name, 'one') : NOTHING)
    showMenu(e, [
      ...(all.length === 1 ? [{ label: 'Open', run: () => open(all[0]!) }, { label: 'Rename', disabled: !canWrite, run: () => startRename(all[0]!) }] : []),
      ...(all.length ? [{ label: all.length > 1 ? `Move ${all.length} items to Trash` : 'Move to Trash', disabled: !canWrite, run: () => toTrash(all) }, null] : []),
      { label: 'New folder', disabled: !canWrite, run: () => startNew('folder') },
      { label: 'New file', disabled: !canWrite, run: () => startNew('file') },
      ...(!canWrite && helper ? [null, { label: `Act as ${helper} here`, run: () => actAs(helper) }] : []),
    ])
  }

  const column = (key: SortKey, name: string) => (
    <button aria-label={`Sort by ${name}`} onClick={() => setSort((s) => ({ key, down: s.key === key && !s.down }))}>
      {name}{sort.key === key && (sort.down ? ' ↓' : ' ↑')}
    </button>
  )
  const dropHere = { 'data-drop': blocked ? undefined : here, 'data-as': as ?? undefined }

  return (
    <div className="split files" ref={main} onKeyDown={onKey}>
      <nav className="sidebar">
        {PLACES.map((p) => (
          <button key={p.name} aria-current={(inTrash ? p.path === TRASH : (p.path || home) === here) ? 'page' : undefined} {...(p.path === TRASH ? { 'data-trash': '' } : { 'data-drop': p.path || home || undefined, 'data-as': as ?? undefined, 'data-opens': '' })} onClick={() => go(p.path)}>
            <Icon name={p.icon} /> {p.name}
          </button>
        ))}
        <label className="check"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> Hidden files</label>
      </nav>
      <div className="files-main">
        <div className="toolbar">
          <button aria-label="Back" disabled={trail.at === 0} onClick={() => step(-1)}><Icon name="back" /></button>
          <button aria-label="Forward" disabled={trail.at === trail.paths.length - 1} onClick={() => step(1)}><Icon name="chevron" /></button>
          <button aria-label="Folder above" disabled={inTrash || here === '/'} onClick={() => go(parentOf(here))}><Icon name="up" /></button>
          <nav className="crumbs" aria-label="Path">
            {inTrash ? <button>Trash</button> : crumbs(here).map((c) => <button key={c.path} data-drop={c.path} data-as={as ?? undefined} data-opens="" onClick={() => go(c.path)}>{c.name}</button>)}
          </nav>
          {loading && !inTrash && <span className="spinner" />}
          {!inTrash && (
            <>
              <button disabled={!canWrite} title="New file" aria-label="New file" onClick={() => startNew('file')}><Icon name="newFile" /></button>
              <button disabled={!canWrite} title="New folder" aria-label="New folder" onClick={() => startNew('folder')}><Icon name="newFolder" /></button>
              <button disabled={!canWrite || chosen.length === 0} title="Move to Trash (⌘⌫)" aria-label="Move to Trash" onClick={() => toTrash(chosen)}><Icon name="trash" /></button>
            </>
          )}
        </div>
        {as && (
          <p className={as === 'root' ? 'acting root' : 'acting'}>
            <Icon name="person" size={15} />
            <span>You are acting as <b>{as}</b>{as === 'root' ? '. A wrong change here can stop the device from working.' : ', so new files belong to them.'}</span>
            <button onClick={() => actAs(null)}>Back to {user}</button>
          </p>
        )}
        {problem && <p className="problem strip" role="alert">{problem}<button aria-label="Hide message" onClick={() => setProblem(null)}><Icon name="close" size={13} /></button></p>}
        {inTrash ? (
          <Trash as={as} active={active} />
        ) : blocked ? (
          <div className="blocked" ref={list} tabIndex={0}>
            <Icon name={blocked.kind === 'denied' ? 'lock' : 'folder'} size={38} />
            {blocked.kind === 'missing' ? (
              <><h3>This folder is no longer there</h3><button onClick={() => go('')}>Go to Home</button></>
            ) : (
              <>
                <h3>{helper && helper !== 'root' ? `This folder belongs to ${helper}` : 'Only root can open this folder'}</h3>
                <p>{actingUser} may not look inside.</p>
                {helper && <button className="primary" autoFocus onClick={() => actAs(helper)}>Open as {helper}</button>}
                {helper && helper !== 'root' && <button className="link" onClick={() => actAs('root')}>Open as root</button>}
              </>
            )}
          </div>
        ) : (
          <>
            <div className="columns">{column('name', 'Name')}{column('size', 'Size')}{column('modified', 'Changed')}<span>Permissions</span></div>
            <div className="list" role="listbox" aria-multiselectable aria-label={`Files in ${here}`} tabIndex={0} ref={list} {...dropHere}
              onClick={() => setPicked(NOTHING)} onContextMenu={(e) => onMenu(e, null)}>
              {naming && naming.type !== 'rename' && (
                <div className="entry"><Icon name={naming.type} /><NameBox fresh start={naming.type === 'file' ? 'untitled.txt' : 'untitled folder'} finish={finishNaming} cancel={() => setNaming(null)} /></div>
              )}
              {shown.map((e) => (
                <div key={e.name} role="option" aria-selected={picked.names.has(e.name)} className={`entry${e.name.startsWith('.') ? ' faint' : ''}${folder?.waiting.has(e.name) ? ' sent' : ''}${carried?.some((c) => c.name === e.name) ? ' carried' : ''}`}
                  data-at={picked.at === e.name ? '' : undefined}
                  {...(opensAs(e) === 'folder' && e.usable ? { ...dropHere, 'data-drop': joinPath(here, e.name), 'data-opens': '' } : {})}
                  onPointerDown={(ev) => !naming && press(ev, () => grab(e))}
                  onClick={(ev) => { ev.stopPropagation(); setPicked(pick(order, picked, e.name, howFrom(ev))) }}
                  onDoubleClick={() => open(e)} onContextMenu={(ev) => onMenu(ev, e)}>
                  <Icon name={opensAs(e) === 'folder' ? 'folder' : e.kind === 'link' ? 'link' : 'file'} />
                  {naming?.type === 'rename' && naming.from === e.name ? (
                    <NameBox start={e.name} finish={finishNaming} cancel={() => setNaming(null)} />
                  ) : (
                    <span className="name">{e.name}{e.kind === 'link' && <small> to {e.target}</small>}{folder?.waiting.has(e.name) && <span className="spinner" />}</span>
                  )}
                  <span>{opensAs(e) === 'folder' ? '' : bytes(e.size)}</span>
                  <span>{deviceTime(e.modified, clock, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  <span className="mode">{modeText(e.mode)}</span>
                </div>
              ))}
              {!folder && loading && <div className="reading"><span className="spinner" /> Reading {fileName(here) || 'the top folder'}…</div>}
              {folder && shown.length === 0 && !naming && (
                <p className="empty">{folder.entries.length ? 'This folder has only hidden files.' : canWrite ? 'This folder is empty. Drop files from your Mac here.' : 'This folder is empty.'}</p>
              )}
              {folder?.more && <p className="empty">Only the first {folder.entries.length} items are shown.</p>}
            </div>
            <footer className="status">
              <span>{!folder ? '' : chosen.length > 1 ? `${chosen.length} of ${shown.length} items marked` : `${shown.length} ${shown.length === 1 ? 'item' : 'items'}`}</span>
              {folder && !canWrite && helper && <span>{actingUser} can only read here <button onClick={() => actAs(helper)}>Act as {helper}</button></span>}
            </footer>
          </>
        )}
      </div>
      {entry && !carried && !inTrash && !blocked && (
        <Permissions key={`${here}/${entry.name}/${entry.mode}`} entry={entry} path={joinPath(here, entry.name)} as={as} actAs={actAs}
          open={() => open(entry)} rename={canWrite ? () => startRename(entry) : null} remove={canWrite ? () => toTrash([entry]) : null} />
      )}
    </div>
  )
}
