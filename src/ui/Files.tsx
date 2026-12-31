import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { createItem, openEntry, renameItem, saveToMac, sendItems, startUpload, trashItems } from '../actions'
import { arrange, type GroupKey } from '../arrange'
import { backend, toSshError, type Entry, type SshError } from '../backend'
import { press, useCarried } from '../carry'
import { chooseHere } from '../choose'
import { dropCut, keepForPaste, paste, pasteLabel, useClip } from '../clipboard'
import { crumbs, howFrom, joinPath, mountOf, NOTHING, opensAs, parentOf, pick, TRASH, type Picked } from '../files'
import { flipHidden, showHidden, useFilesView, useOwnView, type View } from '../filesView'
import { readFolder, useFolder } from '../folders'
import { bytes } from '../format'
import { keyName } from '../keys'
import { lasso } from '../lasso'
import { canPeek } from '../preview'
import { openAsText, openerOf } from '../programs'
import { changeWindow, fileName, showMenu, tell, useApp, type MenuItem, type Win } from '../store'
import { Details } from './files/Details'
import { mounted } from '../disks'
import { addPins } from '../pins'
import { QuickLook } from './files/Preview'
import { Sidebar } from './files/Sidebar'
import { Columns, COLUMNS, Gallery, Icons, List, ListHead, type Shelf } from './files/views'
import { Icon, ItemIcon, type IconName } from './icons'
import { NameBox } from './NameBox'
import { Trash } from './Trash'
import { COMPUTER, isCommand, keysHere } from '../system'

const VIEWS: { id: View; name: string; icon: IconName }[] = [
  { id: 'icons', name: 'Icons', icon: 'icons' },
  { id: 'list', name: 'List', icon: 'list' },
  { id: 'columns', name: 'Columns', icon: 'columns' },
  { id: 'gallery', name: 'Gallery', icon: 'gallery' },
]
const GROUPS: { id: GroupKey; name: string }[] = [{ id: 'none', name: 'No groups' }, { id: 'kind', name: 'Kind' }, { id: 'modified', name: 'Date changed' }, { id: 'size', name: 'Size' }]
/** How many items are drawn at first. More come as you scroll, so that a folder with thousands opens at once. */
const FIRST = 300

/** A name being typed: for a new item, or for an existing one. */
type Naming = { type: 'file' | 'folder' } | { type: 'rename'; from: string }

/** The item next to `at` in the direction of an arrow key, by where the items stand on the screen. */
function beside(box: HTMLElement, at: string, key: string): string | null {
  const all = [...box.querySelectorAll<HTMLElement>('[data-name]')].map((el) => ({ name: el.dataset.name!, box: el.getBoundingClientRect() }))
  const from = all.find((i) => i.name === at)?.box
  if (!from) return null
  const down = key === 'ArrowDown'
  let best: { name: string; far: number } | null = null
  for (const { name, box: r } of all) {
    const y = down ? r.top - from.top : from.top - r.top
    if (y < 4) continue
    const far = y * 10_000 + Math.abs(r.left - from.left)
    if (!best || far < best.far) best = { name, far }
  }
  return best?.name ?? null
}

/** Draws more of a long list once its end comes near. */
function More({ show }: { show: () => void }) {
  const mark = useRef<HTMLDivElement>(null)
  const run = useRef(show)
  run.current = show
  useEffect(() => {
    const watch = new IntersectionObserver((all) => all.some((e) => e.isIntersecting) && run.current(), { rootMargin: '600px' })
    watch.observe(mark.current!)
    return () => watch.disconnect()
  })
  return <div ref={mark} className="fs-more"><span className="spinner" /></div>
}

export function Files({ win, active }: { win: Win; active: boolean }) {
  const info = useApp((s) => s.info!)
  const { user, clock } = info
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
  const [{ view, sort, group }, setView] = useOwnView()
  const { hidden, foldersFirst, details, iconSize } = useFilesView()
  const [needle, setNeedle] = useState('')
  const [most, setMost] = useState(FIRST)
  const [quick, setQuick] = useState(false)
  const clip = useClip((s) => s.clip)
  /** Which way the last step went, so that the new folder comes from there. */
  const way = useRef('')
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
    setNeedle('')
    setMost(FIRST)
  }
  const go = (path: string, mark?: string) => {
    clear()
    path ||= home ?? ''
    way.current = path === TRASH || view === 'columns' ? '' : path.startsWith(here === '/' ? here : `${here}/`) ? 'deeper' : 'back'
    if (mark) setPicked(pick([], NOTHING, mark, 'one'))
    setTrail(({ paths, at }) => (paths[at] === path ? { paths, at } : { paths: [...paths.slice(0, at + 1), path], at: at + 1 }))
  }
  const step = (by: number) => {
    clear()
    way.current = by > 0 ? 'deeper' : 'back'
    setTrail(({ paths, at }) => ({ paths, at: at + by }))
  }
  function actAs(who: string | null) {
    clear()
    setHome(null)
    changeWindow(win.id, { as: who })
  }

  const entries = folder?.entries
  const groups = useMemo(() => {
    const word = needle.trim().toLowerCase()
    const some = (entries ?? []).filter((e) => (hidden || !e.name.startsWith('.')) && (!word || e.name.toLowerCase().includes(word)))
    return arrange(some, sort, group, foldersFirst, clock.now, clock.offsetMinutes)
  }, [entries, hidden, needle, sort, group, foldersFirst, clock.now, clock.offsetMinutes])
  const shown = useMemo(() => groups.flatMap((g) => g.entries), [groups])
  const order = useMemo(() => shown.map((e) => e.name), [shown])
  /** Only as many as are drawn. */
  const drawn = useMemo(() => {
    let left = most
    return groups.flatMap((g) => {
      const part = g.entries.slice(0, Math.max(0, left))
      left -= g.entries.length
      return part.length ? [{ ...g, entries: part }] : []
    })
  }, [groups, most])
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
    const at = picked.at === null ? -1 : order.indexOf(picked.at)
    if (at >= most) setMost(at + 100)
    list.current?.querySelector('[data-at]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [picked, view, order, most])

  /** A picture opens as a quick look, since there is nothing to edit in it. */
  const open = (e: Entry) => {
    if (canPeek(e) !== 'picture') return openEntry(here, e, as, go)
    setPicked(pick([], NOTHING, e.name, 'one'))
    setQuick(true)
  }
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
    if (name.startsWith('.')) showHidden(true) // otherwise it would seem to vanish
    setNaming(null)
    setPicked(pick([], NOTHING, name, 'one'))
    return true
  }

  // ---- copy, cut and paste ----

  const usable = (all: Entry[]) => all.filter((e) => e.usable).map((e) => e.name)
  const keep = (all: Entry[], cut: boolean) => keepForPaste(here, usable(all), as, cut)
  const mark = (names: string[]) => setPicked({ names: new Set(names), from: names[0] ?? null, at: names.at(-1) ?? null })
  const pasteHere = (move = false) => paste(here, as, move, mark)
  const duplicate = (all: Entry[]) => void sendItems('copy', here, usable(all), here, as, mark)
  const cut = clip?.cut && clip.folder === here ? clip.names : null
  const upload = () => chooseHere('Folders go up with all that is in them.', async (paths) => { if (paths.length) await startUpload(paths, here, as) })
  const search = useRef<HTMLInputElement>(null)
  /** Letters typed one after the other go to the first name that starts with them. */
  const typed = useRef({ text: '', at: 0 })
  const closeQuick = useCallback(() => setQuick(false), [])
  /** The folder that the columns show beside this one. */
  const inside = view === 'columns' && entry && opensAs(entry) === 'folder' && entry.usable ? joinPath(here, entry.name) : null

  function onKey(e: KeyboardEvent) {
    if (naming || inTrash || (e.target as Element).closest('input, textarea, .fs-quick')) return
    const key = keyName(e)
    if ((key === 'Enter' || key === 'Space') && (e.target as Element).closest('button')) return
    // Text marked in the panel is what ⌘C means then.
    if (key === 'cmd+c' && getSelection()?.toString()) return
    const step1 = (by: number) => {
      const at = picked.at === null ? -1 : order.indexOf(picked.at)
      return order[at < 0 ? (by > 0 ? 0 : order.length - 1) : Math.max(0, Math.min(at + by, order.length - 1))]
    }
    const to = (name: string | null | undefined) => name && setPicked(pick(order, picked, name, e.shiftKey ? 'range' : 'one'))
    const arrow = !isCommand(e) && !e.altKey && e.key.startsWith('Arrow') ? e.key : null
    if (arrow) {
      const sideways = arrow === 'ArrowLeft' || arrow === 'ArrowRight'
      const by = arrow === 'ArrowDown' || arrow === 'ArrowRight' ? 1 : -1
      if (view === 'columns' && sideways) {
        if (by > 0 && inside) go(inside, folderFirst(inside))
        else if (by < 0 && here !== '/') go(parentOf(here), fileName(here))
      } else if (view === 'list' && sideways) return
      else if (view === 'icons' && !sideways && picked.at !== null) to(beside(list.current!, picked.at, arrow))
      else to(step1(by))
      return e.preventDefault()
    }
    const actions: Record<string, () => void> = {
      Enter: () => entry && canWrite && startRename(entry),
      Space: () => (entry ?? shown[0]) && (entry || mark([shown[0]!.name]), setQuick(true)),
      'cmd+a': () => mark(order),
      'cmd+c': () => keep(chosen, false),
      'cmd+x': () => canWrite && keep(chosen, true),
      'cmd+v': () => pasteHere(),
      'cmd+alt+v': () => pasteHere(true),
      'cmd+d': () => canWrite && duplicate(chosen),
      'cmd+f': () => search.current?.focus(),
      'cmd+i': () => useFilesView.setState({ details: !details }),
      'cmd+1': () => setView({ view: 'icons' }),
      'cmd+2': () => setView({ view: 'list' }),
      'cmd+3': () => setView({ view: 'columns' }),
      'cmd+4': () => setView({ view: 'gallery' }),
      'cmd+shift+n': () => canWrite && startNew('folder'),
      'cmd+shift+.': flipHidden,
      'cmd+shift+h': () => go(''),
      'cmd+shift+d': () => home && go(joinPath(home, 'Desktop')),
      'cmd+Backspace': () => canWrite && toTrash(chosen),
      'cmd+ArrowDown': () => entry && open(entry),
      'cmd+o': () => entry && open(entry),
      'cmd+ArrowUp': () => here !== '/' && go(parentOf(here), fileName(here)),
      'cmd+[': () => trail.at > 0 && step(-1),
      'cmd+]': () => trail.at < trail.paths.length - 1 && step(1),
      Escape: () => (needle ? setNeedle('') : dropCut() || setPicked(NOTHING)),
    }
    if (actions[key]) {
      e.preventDefault()
      return actions[key]()
    }
    if (e.metaKey || e.altKey || e.ctrlKey || e.key.length !== 1) return
    e.preventDefault()
    typed.current = { text: (e.timeStamp - typed.current.at < 900 ? typed.current.text : '') + e.key.toLowerCase(), at: e.timeStamp }
    const found = order.find((n) => n.toLowerCase().startsWith(typed.current.text))
    if (found) mark([found])
  }
  /** The first item of a folder we have seen, to go on from there with the arrow keys. */
  const seenInside = useFolder(as, inside)
  const folderFirst = (_path: string) => arrange((seenInside?.entries ?? []).filter((e) => hidden || !e.name.startsWith('.')), sort, group, foldersFirst, clock.now, clock.offsetMinutes)[0]?.entries[0]?.name

  // ---- menus ----

  const pasteItems = (): MenuItem[] => [
    { label: pasteLabel(clip), icon: 'paste', keys: '⌘V', disabled: !canWrite || !clip, run: () => pasteHere() },
    ...(clip && !clip.cut ? [{ label: 'Move here instead', keys: '⌥⌘V', disabled: !canWrite, run: () => pasteHere(true) }] : []),
  ]
  const itemItems = (all: Entry[]): MenuItem[] => {
    const one = all.length === 1 ? all[0]! : null
    const into = one && opensAs(one) === 'folder' && one.usable ? joinPath(here, one.name) : null
    return [
      ...(one ? [{ label: 'Open', run: () => open(one) }, { label: 'Quick look', icon: 'eye' as const, keys: 'space', run: () => setQuick(true) }, ...(opensAs(one) === 'file' && one.usable && openerOf(one.name) ? [{ label: 'Open as text', run: () => openAsText(joinPath(here, one.name), as) }] : []), null] : []),
      { label: all.length > 1 ? `Copy ${all.length} items` : 'Copy', icon: 'copy', keys: '⌘C', run: () => keep(all, false) },
      { label: 'Cut', icon: 'cut', keys: '⌘X', disabled: !canWrite, run: () => keep(all, true) },
      ...(into && clip ? [{ label: `Paste into “${one!.name}”`, icon: 'paste' as const, run: () => paste(into, as) }] : []),
      { label: 'Duplicate', keys: '⌘D', disabled: !canWrite, run: () => duplicate(all) },
      { label: `Save to this ${COMPUTER}…`, icon: 'download', run: () => void saveToMac(here, all, as) },
      ...(all.every((e) => opensAs(e) === 'folder' && e.usable) ? [{ label: 'Add to sidebar', icon: 'plus' as const, run: () => addPins(all.map((e) => joinPath(here, e.name))) }] : []),
      null,
      ...(one ? [{ label: 'Rename', keys: '↩', disabled: !canWrite, run: () => startRename(one) }] : []),
      { label: all.length > 1 ? `Move ${all.length} items to Trash` : 'Move to Trash', icon: 'trash', keys: '⌘⌫', disabled: !canWrite, run: () => toTrash(all) },
    ]
  }
  const newItems = (): MenuItem[] => [
    { label: 'New folder', icon: 'newFolder', keys: '⇧⌘N', disabled: !canWrite, run: () => startNew('folder') },
    { label: 'New file', icon: 'newFile', disabled: !canWrite, run: () => startNew('file') },
    { label: `Add files or folders from this ${COMPUTER}…`, icon: 'upload', disabled: !canWrite, run: upload },
  ]
  const helperItems = (): MenuItem[] => (!canWrite && helper ? [null, { label: `Act as ${helper} here`, icon: 'key', run: () => actAs(helper) }] : [])

  function onMenu(e: MouseEvent, target: Entry | null) {
    // A right click on one of several marked items means all of them.
    const all = target && picked.names.has(target.name) ? chosen : target ? [target] : []
    if (all.length < 2) setPicked(target ? pick(order, NOTHING, target.name, 'one') : NOTHING)
    showMenu(e, all.length ? [...itemItems(all), ...helperItems()] : [...newItems(), null, ...pasteItems(), null, { label: 'Add this folder to the sidebar', icon: 'plus', run: () => addPins([here]) }, { label: hidden ? 'Don’t show hidden files' : 'Show hidden files', keys: '⇧⌘.', run: flipHidden }, ...helperItems()])
  }
  /** Opens a menu under its button. */
  const under = (items: () => MenuItem[]) => (e: MouseEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    showMenu({ clientX: box.left, clientY: box.bottom + 4, preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation() }, items())
  }
  const orderMenu = under(() => [
    { head: 'Group by' },
    ...GROUPS.map((g) => ({ label: g.name, on: group === g.id, run: () => setView({ group: g.id }) })),
    null,
    { head: 'Sort by' },
    ...COLUMNS.map((c) => ({ label: c.name === 'Changed' ? 'Date changed' : c.name, on: sort.key === c.key, run: () => setView({ sort: { key: c.key, down: c.key === 'modified' || c.key === 'size' } }) })),
    null,
    { label: 'The other way round', on: sort.down, run: () => setView({ sort: { ...sort, down: !sort.down } }) },
    { label: 'Folders first', on: foldersFirst, run: () => useFilesView.setState({ foldersFirst: !foldersFirst }) },
  ])
  const moreMenu = under(() => [
    ...newItems(), null,
    ...(chosen.length ? itemItems(chosen).filter((i) => !(i && 'label' in i && i.label.startsWith('Paste'))) : []), ...(chosen.length ? [null] : []),
    ...pasteItems(), null,
    { label: 'Show hidden files', keys: '⇧⌘.', on: hidden, run: flipHidden },
    { label: 'Show details', keys: '⌘I', on: details, run: () => useFilesView.setState({ details: !details }) },
  ])

  // ---- what the views show ----

  const dropHere = { 'data-drop': blocked ? undefined : here, 'data-as': as ?? undefined }
  const shelf: Shelf = {
    here, as, groups: drawn,
    props: (e) => ({
      role: 'option',
      title: e.name,
      'aria-selected': picked.names.has(e.name),
      'data-name': e.name,
      'data-at': picked.at === e.name ? '' : undefined,
      className: [e.name.startsWith('.') && 'faint', folder?.waiting.has(e.name) && 'sent', carried?.some((c) => c.name === e.name) && 'carried', cut?.includes(e.name) && 'cut'].filter(Boolean).join(' '),
      ...(opensAs(e) === 'folder' && e.usable ? { ...dropHere, 'data-drop': joinPath(here, e.name), 'data-opens': '' } : {}),
      onPointerDown: (ev: PointerEvent) => !naming && press(ev, () => grab(e)),
      onClick: (ev: MouseEvent) => { ev.stopPropagation(); setPicked(pick(order, picked, e.name, howFrom(ev))) },
      onDoubleClick: () => open(e),
      onContextMenu: (ev: MouseEvent) => onMenu(ev, e),
    }),
    label: (e) => naming?.type === 'rename' && naming.from === e.name
      ? <NameBox start={e.name} finish={finishNaming} cancel={() => setNaming(null)} />
      : <span className="name"><span>{e.name}</span>{folder?.waiting.has(e.name) && <span className="spinner" />}</span>,
    fresh: naming && naming.type !== 'rename'
      ? { type: naming.type, box: <NameBox fresh start={naming.type === 'file' ? 'untitled.txt' : 'untitled folder'} finish={finishNaming} cancel={() => setNaming(null)} /> }
      : null,
  }
  const disks = mounted(info)
  const volume = info.volumes.find((v) => v.mount === mountOf(here, info.volumes.map((x) => x.mount)))
  const root = [home, ...disks.map((d) => d.volume.mount)].find((p) => p && (here === p || here.startsWith(`${p}/`))) ?? '/'
  const nameFor = (path: string) => (path === '/' ? info.host : (disks.find((d) => d.volume.mount === path)?.name ?? fileName(path)))
  const inGallery = view === 'gallery' ? (chosen.at(-1) ?? shown[0] ?? null) : null

  return (
    // A click on a button gives it no focus in WebKit. The window takes it then, so that the keys go on working.
    <div className="split files" ref={main} tabIndex={-1} onKeyDown={onKey}>
      <Sidebar here={inTrash ? TRASH : here} home={home} as={as} go={go} />
      <div className="files-main">
        <div className="toolbar fs-bar">
          <button aria-label="Back" title={`Back (${keysHere('⌘[')})`} disabled={trail.at === 0} onClick={() => step(-1)}><Icon name="back" /></button>
          <button aria-label="Forward" title={`Forward (${keysHere('⌘]')})`} disabled={trail.at === trail.paths.length - 1} onClick={() => step(1)}><Icon name="chevron" /></button>
          {!inTrash && (
            <>
              <button aria-label="Folder above" title={`Folder above (${keysHere('⌘↑')})`} disabled={here === '/'} onClick={() => go(parentOf(here), fileName(here))}><Icon name="up" /></button>
              <span className="fs-busy">{loading && <span className="spinner" />}</span>
              <div className="fs-views" role="radiogroup" aria-label="View" style={{ '--at': VIEWS.findIndex((v) => v.id === view) } as React.CSSProperties}>
                {VIEWS.map((v, i) => <button key={v.id} role="radio" aria-checked={view === v.id} aria-label={v.name} title={`${v.name} (${keysHere(`⌘${i + 1}`)})`} onClick={() => setView({ view: v.id })}><Icon name={v.icon} /></button>)}
              </div>
              <button className="fs-drop" aria-label="Group and sort" title="Group and sort" onClick={orderMenu}><Icon name="group" /><Icon name="chevron" size={9} /></button>
              <button aria-label="New folder" title={`New folder (${keysHere('⇧⌘N')})`} disabled={!canWrite} onClick={() => startNew('folder')}><Icon name="newFolder" /></button>
              <button aria-label="Move to Trash" title={`Move to Trash (${keysHere('⌘⌫')})`} disabled={!canWrite || !chosen.length} onClick={() => toTrash(chosen)}><Icon name="trash" /></button>
              <button aria-label="Details" title={`Details (${keysHere('⌘I')})`} aria-pressed={details} onClick={() => useFilesView.setState({ details: !details })}><Icon name="panel" /></button>
              <button aria-label="More" title="More" onClick={moreMenu}><Icon name="dots" /></button>
              <label className={needle ? 'fs-search on' : 'fs-search'}>
                <Icon name="search" size={15} />
                <input ref={search} placeholder="Search" aria-label="Search in this folder" value={needle} spellCheck={false} autoCorrect="off" autoCapitalize="off" onChange={(e) => { setNeedle(e.target.value); setPicked(NOTHING) }}
                  onKeyDown={(e) => { if (e.key === 'Escape') setNeedle(''); if (e.key === 'Escape' || e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); list.current?.focus() } }} />
                {needle && <button aria-label="Clear the search" onClick={() => setNeedle('')}><Icon name="close" size={11} /></button>}
              </label>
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
            {blocked.kind === 'denied' ? <span className="fs-locked"><ItemIcon name={fileName(wanted)} drawing="folder" /><Icon name="lock" size={17} /></span> : <ItemIcon drawing="folder" />}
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
            {view === 'list' && <ListHead sort={sort} setSort={(next) => setView({ sort: next })} />}
            <div className={`fs-room as-${view}${view === 'columns' ? '' : ' list'}`} role="listbox" aria-multiselectable aria-label={`Files in ${here}`} tabIndex={0} ref={list} {...dropHere}
              onClick={() => setPicked(NOTHING)} onContextMenu={(e) => onMenu(e, null)}
              onPointerDown={(e) => { if (!naming && (view === 'icons' || view === 'list')) lasso(e, e.currentTarget, (names, add) => setPicked((old) => ({ names: new Set(add ? [...old.names, ...names] : names), from: names[0] ?? null, at: null }))) }}>
              <div key={`${here}:${view}`} className={`fs-view ${way.current}`}>
                {view === 'icons' && <Icons shelf={shelf} />}
                {view === 'list' && <List shelf={shelf} />}
                {view === 'columns' && <Columns shelf={shelf} root={root} sort={sort} inside={inside} go={go} open={(at, e) => openEntry(at, e, as, go)} />}
                {view === 'gallery' && <Gallery shelf={shelf} shown={inGallery} open={open} />}
              </div>
              {!folder && loading && view !== 'columns' && <div className="reading"><span className="spinner" /> Reading {fileName(here) || 'the top folder'}…</div>}
              {folder && shown.length === 0 && !naming && (
                <div className="fs-empty">
                  {needle ? <><Icon name="search" size={34} /><h3>Nothing here is called “{needle}”</h3><p>The search looks at the names in this folder.</p></>
                    : <>
                        <ItemIcon drawing="folder" />
                        <h3>{folder.entries.length ? 'Only hidden files' : 'This folder is empty'}</h3>
                        {folder.entries.length ? <button className="pill" onClick={flipHidden}>Show them</button> : canWrite && <p>Drop files here, paste them, or add some from this {COMPUTER}.</p>}
                      </>}
                </div>
              )}
              {shown.length > most && view !== 'columns' && <More show={() => setMost((n) => n + 500)} />}
              {folder?.more && <p className="empty">Only the first {folder.entries.length} items are shown.</p>}
            </div>
            <nav className="fs-path" aria-label="Path">
              {crumbs(here).filter((c) => c.path === '/' || c.path !== '/mnt').map((c, i) => (
                <span key={c.path}>
                  {i > 0 && <Icon name="chevron" size={9} />}
                  <button title={c.path} data-drop={c.path} data-as={as ?? undefined} data-opens="" onClick={() => c.path !== here && go(c.path)}>
                    {c.path === '/' ? <Icon name="board" size={14} /> : disks.some((d) => d.volume.mount === c.path) ? <Icon name="usb" size={14} /> : <ItemIcon name={c.path === home ? '~' : c.name} drawing="folder" />}
                    {nameFor(c.path)}
                  </button>
                </span>
              ))}
            </nav>
            <footer className="status fs-status">
              <span>{!folder ? '' : `${chosen.length > 1 ? `${chosen.length} of ` : ''}${shown.length} ${shown.length === 1 ? 'item' : 'items'}${volume ? `, ${bytes(volume.free)} free` : ''}`}{cut && ` · ${cut.length} cut, paste to move`}</span>
              {folder && !canWrite && helper && <span>{actingUser} can only read here <button onClick={() => actAs(helper)}>Act as {helper}</button></span>}
              {view === 'icons' && <input type="range" aria-label="Size of the icons" title="Size of the icons" min={40} max={128} step={4} value={iconSize} onChange={(e) => useFilesView.setState({ iconSize: Number(e.target.value) })} />}
            </footer>
          </>
        )}
      </div>
      {details && !inTrash && !blocked && <Details here={here} folder={folder} chosen={inGallery && !chosen.length ? [inGallery] : chosen} as={as} actAs={actAs} open={open} large={view === 'gallery'} />}
      {quick && entry && active && <QuickLook folder={here} entry={entry} as={as} close={closeQuick} open={() => open(entry)} />}
    </div>
  )
}
