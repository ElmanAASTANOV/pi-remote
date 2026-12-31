/** Files of the device: favourites, disks and what you opened last, then one page for each folder. */
import { useEffect, useMemo, useRef, useState, type PointerEvent as Touch, type ReactNode } from 'react'
import { openerOf } from '../../src/programs'
import { createItem, openEntry, saveToMac, sendItems, startUpload, trashItems, type How } from '../../src/actions'
import { arrange } from '../../src/arrange'
import { backend, toSshError, type Entry, type SshError } from '../../src/backend'
import { closedParts, ejectByName, mounted, openPart, useDisks } from '../../src/disks'
import { crumbs, joinPath, opensAs, parentOf } from '../../src/files'
import { useFilesView } from '../../src/filesView'
import { readFolder, readTrash, useFolder, useTrash } from '../../src/folders'
import { bytes } from '../../src/format'
import { kindOfName } from '../../src/kinds'
import { addPins, pinName, removePin, reorder, savePins, usualPins } from '../../src/pins'
import type { Volume } from '../../src/probe/read'
import { fileName, tell, useApp } from '../../src/store'
import { Icon, ItemIcon, type IconName } from '../../src/ui/icons'
import { carry, drop, goInto, useCarry, type As } from './carry'
import { duplicate, useItemMenu, usePinsHere } from './FileDetails'
import { Gallery, Ghosts, Items, ViewSheet, type Shelf } from './FileItems'
import { openAgain, useLately } from './lately'
import { cutTo, open, useBack } from './nav'
import { Badge, Bar, buzz, copy, Empty, Group, IconButton, NameSheet, Next, Row, Scroll, showActions, TextButton, type Tint } from './parts'

/** Android hands its files over one by one, which takes a while for large ones. */
const fromPhone = (folders: boolean, path: string, as: As) =>
  void backend.chooseFiles(folders).then((paths) => (paths.length ? startUpload(paths, path, as) : undefined)).catch((e) => tell({ bad: true, text: toSshError(e).message }))

// ---- the first page

const FolderIcon = ({ path, home }: { path: string; home: string | null }) => <span className="fav-icon"><ItemIcon name={path === home ? '~' : fileName(path)} drawing="folder" filled /></span>

export function FilesHome() {
  const as = useApp((s) => s.as)
  const version = useApp((s) => s.filesVersion)
  const device = useApp((s) => s.device?.id ?? '')
  const { pins, home } = usePinsHere()
  const [editing, setEditing] = useState(false)
  useBack(editing, () => setEditing(false))
  const trash = useTrash(as)
  const lately = useLately((s) => s[device])
  const { load } = useCarry()
  useEffect(() => void readTrash(as).catch(() => {}), [as, version])
  return (
    <>
      <Bar title="Files" note={as ? `as ${as}` : undefined} />
      <Scroll>
        <Group title="Favourites" action={<TextButton onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Edit'}</TextButton>}>
          {editing ? <EditPins /> : (
            <div className="fav-tiles">
              {pins.map((p) => <button key={p} className="card" onClick={() => goInto(p, as)}><FolderIcon path={p} home={home} /><b>{p === home ? 'Home' : pinName(p)}</b></button>)}
              {!pins.length && <p className="hint">Tap Edit to choose folders for this place.</p>}
            </div>
          )}
        </Group>
        <Disks as={as} />
        {!!lately?.length && (
          <Group title="Lately">
            <div className="card list">{lately.slice(0, 4).map((o) => (
              <Row key={o.path} lead={<span className="lately-icon"><ItemIcon name={fileName(o.path)} drawing={kindOfName(fileName(o.path)).drawing} /></span>} title={fileName(o.path)} note={`${pinName(parentOf(o.path))}, ${when(o.at)}`} onClick={() => void openAgain(o)} />
            ))}</div>
          </Group>
        )}
        <div className="card list after-map"><Row lead={<Badge icon="trash" tint="slate" />} title="Trash" note={!trash ? undefined : trash.length ? `${trash.length} ${trash.length === 1 ? 'item' : 'items'}` : 'Empty'} end={<Next />} onClick={() => open({ is: 'trash' })} /></div>
      </Scroll>
      {load && <PutDown note="Choose a folder" />}
    </>
  )
}

/** By the phone's clock, since it was this phone that opened it. */
function when(at: number) {
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000 + 0.5)
  return days < 1 ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(at) : days === 1 ? 'yesterday' : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(at)
}

const TINTS: Partial<Record<IconName, Tint>> = { board: 'amber', usb: 'violet', storage: 'teal' }
function Disks({ as }: { as: As }) {
  const info = useApp((s) => s.info!)
  const busy = useDisks((s) => s.busy)
  const main = info.volumes.find((v) => v.mount === '/')
  const disk = (v: Volume, name: string, icon: IconName, eject: string | null) => (
    <div key={v.mount} className="disk-row">
      <button className="row" onClick={() => goInto(v.mount, as)}>
        <Badge icon={icon} tint={TINTS[icon] ?? 'teal'} />
        <span className="disk-room"><span><b>{name}</b><small>{bytes(v.free)} free of {bytes(v.size)}</small></span><span className={v.used / v.size > 0.9 ? 'meter high' : 'meter'}><i style={{ width: `${Math.min(100, (v.used / v.size) * 100)}%` }} /></span></span>
      </button>
      {eject && (busy?.name === eject ? <i className="spinner" /> : <IconButton icon="eject" label={`Eject ${name}`} className="round" onClick={() => void ejectByName(eject)} />)}
    </div>
  )
  return (
    <Group title="Disks">
      <div className="card list">
        {main && disk(main, info.host, 'board', null)}
        {mounted(info).map((d) => disk(d.volume, d.name, d.icon, d.eject))}
        {closedParts(info).map((p) => (
          <div key={p.name} className="row"><Badge icon="usb" tint="slate" /><span className="row-text"><b>{p.label || p.name}</b><small>Plugged in, but closed</small></span>
            <button className="soft" disabled={!!busy} onClick={() => void openPart(p.name).then((path) => path && goInto(path, as))}>{busy?.name === p.name && <i className="spinner" />}Open</button></div>
        ))}
      </div>
    </Group>
  )
}

/** Take favourites away, hold the lines on the right to move one, or add what is offered below. */
function EditPins() {
  const device = useApp((s) => s.device!.id)
  const { pins, own, home } = usePinsHere()
  const [drag, setDrag] = useState<{ from: number; to: number; y: number; high: number } | null>(null)
  const start = useRef(0)
  const offers = [...new Set([...usualPins(home), ...(home ? ['Documents', 'Downloads', 'Pictures'].map((n) => joinPath(home, n)) : [])])].filter((p) => !pins.includes(p))
  const grip = (from: number) => ({
    onPointerDown: (e: Touch<HTMLElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      start.current = e.clientY
      buzz(12)
      setDrag({ from, to: from, y: 0, high: e.currentTarget.parentElement!.offsetHeight })
    },
    onPointerMove: (e: Touch) => setDrag((d) => {
      if (!d) return d
      const y = e.clientY - start.current
      const to = Math.max(0, Math.min(pins.length - 1, from + Math.round(y / d.high)))
      if (to !== d.to) buzz(5)
      return { ...d, y, to }
    }),
    onPointerUp: () => { if (drag && drag.to !== drag.from) savePins(device, reorder(pins, drag.from, drag.to)); setDrag(null) },
    onPointerCancel: () => setDrag(null),
  })
  const shift = (i: number) => (!drag ? 0 : i === drag.from ? drag.y : i > drag.from && i <= drag.to ? -drag.high : i < drag.from && i >= drag.to ? drag.high : 0)
  const row = (path: string, sign: ReactNode, end?: ReactNode, i = -1) => (
    <div key={path} className={i >= 0 && drag?.from === i ? 'pin-row held' : 'pin-row'} style={i >= 0 && shift(i) ? { transform: `translateY(${shift(i)}px)` } : undefined}>
      {sign}<FolderIcon path={path} home={home} /><span className="row-text"><b>{path === home ? 'Home' : pinName(path)}</b><small>{path}</small></span>{end}
    </div>
  )
  return (
    <>
      <div className={drag ? 'card list pin-list moving' : 'card list pin-list'}>
        {pins.map((p, i) => row(p, <button className="pin-less" aria-label={`Remove ${pinName(p)}`} onClick={() => removePin(p)}><i /></button>, <span className="pin-grip" aria-hidden="true" {...grip(i)}><Icon name="list" size={20} /></span>, i))}
      </div>
      {offers.length > 0 && <div className="card list pin-list">{offers.map((p) => row(p, <button className="pin-more" aria-label={`Add ${pinName(p)}`} onClick={() => addPins([p])}><Icon name="plus" size={16} /></button>))}</div>}
      <p className="hint fav-hint">Any folder can go here: open its menu and tap Add to favourites.</p>
      {own && <TextButton onClick={() => savePins(device, null)}>Back to the usual ones</TextButton>}
    </>
  )
}

// ---- one folder

export function Folder({ path, as }: { path: string; as: As }) {
  const folder = useFolder(as, path)
  const version = useApp((s) => s.filesVersion)
  const info = useApp((s) => s.info)
  const look = useFilesView()
  const { pins, home } = usePinsHere()
  const { load } = useCarry()
  const [problem, setProblem] = useState<SshError | null>(null)
  const [marked, setMarked] = useState<ReadonlySet<string> | null>(null)
  const [words, setWords] = useState<string | null>(null)
  const [sheet, setSheet] = useState<'file' | 'folder' | 'view' | null>(null)
  useBack(marked !== null, () => setMarked(null))
  useBack(words !== null && marked === null, () => setWords(null))

  const read = () => readFolder(as, path).then(() => setProblem(null), (e) => setProblem(toSshError(e)))
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` is new each time
  useEffect(() => void read(), [as, path, version])

  const clock = info?.clock
  const groups = useMemo(() => {
    const find = words?.trim().toLowerCase()
    const some = (folder?.entries ?? []).filter((e) => (look.hidden || !e.name.startsWith('.')) && (!find || e.name.toLowerCase().includes(find)))
    return some.length ? arrange(some, look.sort, look.group, look.foldersFirst, clock?.now ?? Date.now(), clock?.offsetMinutes ?? 0) : []
    // eslint-disable-next-line react-hooks/exhaustive-deps -- each reading brings a new clock, but no new order
  }, [folder, look.hidden, look.sort, look.group, look.foldersFirst, words])
  const entries = useMemo(() => groups.flatMap((g) => g.entries), [groups])
  const chosen = marked ? entries.filter((e) => marked.has(e.name)) : []
  const names = chosen.filter((e) => e.usable).map((e) => e.name)

  const toggle = (e: Entry) => { buzz(6); setMarked((old) => {
    const next = new Set(old)
    if (!next.delete(e.name)) next.add(e.name)
    return next.size ? next : null
  }) }
  const openIt = (e: Entry) => {
    if (e.usable && opensAs(e) === 'file' && !openerOf(e.name)) return open({ is: 'file', folder: path, entry: e, as })
    openEntry(path, e, as, (to) => goInto(to, as))
  }
  const tap = (e: Entry) => (marked ? toggle(e) : openIt(e))
  const { menu, sheet: naming } = useItemMenu(path, as, { openIt, mark: toggle, details: true })
  const away = (how: How) => { carry(how, path, names, as); setMarked(null) }
  const add = () => showActions({
    title: 'Add here', note: path,
    items: [
      { label: 'New folder', icon: 'newFolder', run: () => setSheet('folder') },
      { label: 'New file', icon: 'newFile', run: () => setSheet('file') },
      { label: 'Upload files', icon: 'upload', note: 'From this phone', run: () => fromPhone(false, path, as) },
      { label: 'Upload a folder', icon: 'upload', note: 'From this phone', run: () => fromPhone(true, path, as) },
    ],
  })
  const isPin = pins.includes(path)
  const user = info?.user
  const more = () => showActions({
    title: fileName(path) || 'Whole device', note: folder ? `${folder.entries.length} ${folder.entries.length === 1 ? 'item' : 'items'}` : undefined,
    items: [
      { label: 'Mark several', icon: 'check', disabled: !entries.length, run: () => setMarked(new Set()) },
      { label: isPin ? 'Remove from favourites' : 'Add to favourites', icon: isPin ? 'close' : 'plus', run: () => (isPin ? removePin(path) : addPins([path])) },
      { label: 'Copy its path', icon: 'link', run: () => copy(path, 'Path copied') },
      { label: 'Read again', icon: 'refresh', run: () => void read() },
      ...((as ?? user) !== 'root' ? [{ label: 'Act as root here', icon: 'shield' as const, note: 'You may change everything, so take care', run: () => open({ is: 'folder', path, as: 'root' }) }] : as ? [{ label: `Act as ${user} here`, icon: 'person' as const, run: () => open({ is: 'folder', path, as: null }) }] : []),
    ],
  })
  const here = load && !(load.folder === path && load.how === 'move') && !load.names.some((n) => path === joinPath(load.folder, n) || path.startsWith(`${joinPath(load.folder, n)}/`))
  const title = path === home ? 'Home' : pinName(path) === '/' ? 'Whole device' : pinName(path)
  const shelf: Shelf = { path, as, groups, waiting: folder?.waiting ?? new Set(), marked, tap, long: toggle, more: menu }
  const gallery = look.view === 'gallery' && !marked

  return (
    <>
      {marked ? (
        <header className="bar marking">
          <IconButton icon="close" label="Stop marking" onClick={() => setMarked(null)} />
          <div className="bar-title"><h1>{marked.size} marked</h1><small>{bytes(chosen.reduce((sum, e) => sum + (opensAs(e) === 'folder' ? 0 : e.size), 0))} in files</small></div>
          <button className="text-button" onClick={() => setMarked(marked.size === entries.length ? new Set() : new Set(entries.map((e) => e.name)))}>{marked.size === entries.length ? 'None' : 'All'}</button>
        </header>
      ) : words !== null ? (
        <header className="bar">
          <IconButton icon="back" label="Stop searching" onClick={() => setWords(null)} />
          <input className="bar-search" autoFocus type="search" enterKeyHint="search" placeholder={`Search in ${title}`} aria-label={`Search in ${title}`} value={words} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setWords(e.target.value)} />
        </header>
      ) : (
        <Bar title={title} note={as && as !== user ? `as ${as}` : undefined}>
          <IconButton icon="search" label="Search" onClick={() => setWords('')} />
          <IconButton icon={look.view === 'gallery' ? 'gallery' : look.view === 'icons' ? 'icons' : 'list'} label="Show it as" onClick={() => setSheet('view')} />
          <IconButton icon="dots" label="More" onClick={more} />
        </Bar>
      )}
      <nav className="crumbs" aria-label="Where you are">
        <button className="places-button" onClick={() => cutTo(0)} aria-label="Favourites and disks"><Icon name="home" size={18} /> Files</button>
        <Crumbs path={path} as={as} />
      </nav>
      <Scroll className={gallery ? 'files as-gallery' : 'files'} onRefresh={gallery ? undefined : read}>
        {problem && (
          <div className="problem" role="alert">
            <b>{problem.kind === 'denied' ? 'You may not look in here' : "Can't read this folder"}</b><p>{problem.message}</p>
            {problem.kind === 'denied' && as !== 'root' && <button className="soft" onClick={() => open({ is: 'folder', path, as: problem.helper ?? 'root' })}>Open as {problem.helper ?? 'root'}</button>}
          </div>
        )}
        {!folder && !problem && <Ghosts />}
        {folder && !entries.length && !problem && <Empty icon={words ? 'search' : 'folder'} title={words ? 'Nothing matches' : 'Nothing in here'} text={words ? undefined : 'Tap + to add something.'} />}
        {entries.length > 0 && (gallery ? <Gallery {...shelf} /> : <Items shelf={shelf} icons={look.view === 'icons' || look.view === 'gallery'} />)}
        {folder?.more && !gallery && <p className="footnote">This folder holds more than the app shows.</p>}
      </Scroll>
      {!marked && !load && !gallery && folder?.writable && <button className="fab" aria-label="Add here" onClick={add}><Icon name="plus" size={28} /></button>}
      {marked && (
        <div className="tools" role="toolbar" aria-label="With the marked files">
          <Tool icon="copy" name="Copy" off={!names.length} run={() => away('copy')} />
          <Tool icon="cut" name="Move" off={!names.length} run={() => away('move')} />
          <Tool icon="newFile" name="Duplicate" off={!names.length || !folder?.writable} run={() => { duplicate(path, names, as); setMarked(null) }} />
          <Tool icon="download" name="Save" off={!names.length} run={() => { void saveToMac(path, chosen, as); setMarked(null) }} />
          <Tool icon="trash" name="Trash" off={!names.length} bad run={() => { void trashItems(path, names, as); setMarked(null) }} />
        </div>
      )}
      {load && !marked && <PutDown note={here ? `Put ${load.names.length === 1 ? 'it' : 'them'} into ${title}` : 'Go to another folder'} off={!here || !folder?.writable} put={() => { void sendItems(load.how, load.folder, load.names, path, load.as); drop() }} />}
      {sheet === 'view' && <ViewSheet onClose={() => setSheet(null)} />}
      {(sheet === 'file' || sheet === 'folder') && <NameSheet title={sheet === 'file' ? 'New file' : 'New folder'} button="Create" onClose={() => setSheet(null)} check={(n) => createItem(path, sheet, n, as)} />}
      {naming}
    </>
  )
}

/** Stays at the bottom while files are on their way, so you can look for the place. */
function PutDown({ note, off = true, put }: { note: string; off?: boolean; put?: () => void }) {
  const { load } = useCarry()
  return load && (
    <div className="putdown">
      <span><b>{load.names.length === 1 ? load.names[0] : `${load.names.length} items`}</b><small>{note}</small></span>
      <button className="soft" onClick={drop}>Cancel</button>
      {put && <button className="strong" disabled={off} onClick={put}>{load.how === 'move' ? 'Move here' : 'Copy here'}</button>}
    </div>
  )
}

const Tool = ({ icon, name, run, off, bad }: { icon: IconName; name: string; run: () => void; off: boolean; bad?: boolean }) => (
  <button className={bad ? 'bad' : ''} disabled={off} onClick={run}><Icon name={icon} size={24} />{name}</button>
)

/** The path, the folder you are in at the right end, in sight. */
function Crumbs({ path, as }: { path: string; as: As }) {
  const all = crumbs(path)
  return (
    <ol ref={(box) => { if (box) box.scrollLeft = box.scrollWidth }}>
      {all.map((c, i) => <li key={c.path}>{i > 1 && <i>/</i>}<button aria-current={i === all.length - 1 ? 'page' : undefined} onClick={() => i < all.length - 1 && goInto(c.path, as)}>{c.name}</button></li>)}
    </ol>
  )
}
