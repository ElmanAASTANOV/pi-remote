/** Files of the device: one folder per page, a long press to mark, and what you do with the marked ones at the bottom. */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import { createItem, openEntry, putBack, renameItem, saveToMac, sendItems, startUpload, trashItems, type How } from '../../src/actions'
import { backend, toSshError, type Entry, type SshError } from '../../src/backend'
import { crumbs, joinPath, modeText, opensAs, parentOf, sortEntries, type SortKey } from '../../src/files'
import { readFolder, readTrash, useFolder, useTrash } from '../../src/folders'
import { bytes, deviceTime } from '../../src/format'
import { kindOf } from '../../src/kinds'
import { canPeek, usePeek } from '../../src/preview'
import { pinsOf, savePins, usePins } from '../../src/pins'
import { fileName, tell, useApp } from '../../src/store'
import { EntryIcon, Icon, type IconName } from '../../src/ui/icons'
import { askToEmpty } from './careful'
import { RightsSheet } from './Editor'
import { cutTo, open, useBack, useNav } from './nav'
import { Bar, copy, Empty, IconButton, NameSheet, Row, Scroll, Sheet, showActions, Spinner, usePress } from './parts'

type As = string | null
/** Files on their way to another folder: you go there, then put them down. */
const useCarry = create<{ load: { how: How; folder: string; names: string[]; as: As } | null }>(() => ({ load: null }))
/** Android hands its files over one by one, which takes a while for large ones. */
const fromPhone = (folders: boolean, path: string, as: As) =>
  void backend.chooseFiles(folders).then((paths) => (paths.length ? startUpload(paths, path, as) : undefined)).catch((e) => tell({ bad: true, text: toSshError(e).message }))
const drop = () => useCarry.setState({ load: null })
useApp.subscribe((now, before) => now.device !== before.device && drop())

const SORTS: { value: SortKey; name: string }[] = [{ value: 'name', name: 'Name' }, { value: 'modified', name: 'Date' }, { value: 'size', name: 'Size' }, { value: 'kind', name: 'Kind' }]
const LOOK = 'phone-files'
interface Look { sort: SortKey; down: boolean; hidden: boolean; grid: boolean }
const useLook = create<Look>(() => ({ sort: 'name', down: false, hidden: false, grid: false, ...JSON.parse(localStorage.getItem(LOOK) ?? '{}') }))
useLook.subscribe((s) => localStorage.setItem(LOOK, JSON.stringify(s)))

export function FilesHome() {
  const home = useApp((s) => s.home)
  const as = useApp((s) => s.as)
  if (!home) return <><Bar title="Files" /><Spinner text="Looking for your folder…" /></>
  return <Folder path={home} as={as} />
}

const day = (e: Entry) => {
  const { info } = useApp.getState()
  return info ? deviceTime(e.modified, info.clock, { day: 'numeric', month: 'short', year: 'numeric' }) : ''
}
const noteOf = (e: Entry) => [opensAs(e) === 'folder' ? null : bytes(e.size), day(e)].filter(Boolean).join(', ')

function goInto(path: string, as: As) {
  const { stacks, app } = useNav.getState()
  const pages = (app === 'files' && stacks.files) || []
  const at = pages.findIndex((p) => p.is === 'folder' && p.path === path && p.as === as)
  if (app === 'files' && path === useApp.getState().home && as === useApp.getState().as) return cutTo(0)
  if (at >= 0) return cutTo(at + 1)
  open({ is: 'folder', path, as }, 'files')
}

export function Folder({ path, as }: { path: string; as: As }) {
  const folder = useFolder(as, path)
  const version = useApp((s) => s.filesVersion)
  const user = useApp((s) => s.info?.user)
  const home = useApp((s) => s.home)
  const look = useLook()
  const { load } = useCarry()
  const [problem, setProblem] = useState<SshError | null>(null)
  const [marked, setMarked] = useState<ReadonlySet<string> | null>(null)
  const [words, setWords] = useState<string | null>(null)
  const [sheet, setSheet] = useState<'places' | 'file' | 'folder' | { rename: Entry } | { rights: Entry } | null>(null)
  useBack(marked !== null, () => setMarked(null))
  useBack(words !== null && marked === null, () => setWords(null))

  const read = () => readFolder(as, path).then(() => setProblem(null), (e) => setProblem(toSshError(e)))
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` is new each time
  useEffect(() => void read(), [as, path, version])

  const entries = useMemo(() => {
    const find = words?.trim().toLowerCase()
    const all = (folder?.entries ?? []).filter((e) => (look.hidden || !e.name.startsWith('.')) && (!find || e.name.toLowerCase().includes(find)))
    return sortEntries(all, look.sort, look.down)
  }, [folder, look.hidden, look.sort, look.down, words])
  const chosen = marked ? entries.filter((e) => marked.has(e.name)) : []
  const names = chosen.map((e) => e.name)

  const toggle = (e: Entry) => setMarked((old) => {
    const next = new Set(old)
    if (!next.delete(e.name)) next.add(e.name)
    return next.size ? next : null
  })
  const tap = (e: Entry) => {
    if (marked) return toggle(e)
    if (e.usable && opensAs(e) === 'file') return open({ is: 'file', folder: path, entry: e, as })
    openEntry(path, e, as, (to) => goInto(to, as))
  }
  const carry = (how: How, which: string[]) => { useCarry.setState({ load: { how, folder: path, names: which, as } }); setMarked(null) }
  const more = (e: Entry) => showActions({
    title: e.name, note: noteOf(e), lead: <span className="sheet-icon"><EntryIcon entry={e} /></span>,
    items: [
      { label: 'Save to this phone', icon: 'download', run: () => void saveToMac(path, [e], as) },
      { label: 'Copy to…', icon: 'copy', run: () => carry('copy', [e.name]) },
      { label: 'Move to…', icon: 'folder', run: () => carry('move', [e.name]) },
      { label: 'Rename', icon: 'edit', run: () => setSheet({ rename: e }) },
      ...(e.kind === 'link' ? [] : [{ label: 'Rights', icon: 'lock' as const, note: modeText(e.mode), run: () => setSheet({ rights: e }) }]),
      { label: 'Copy its path', icon: 'link', run: () => copy(joinPath(path, e.name), 'Path copied') },
      { label: 'Mark several', icon: 'check', run: () => setMarked(new Set([e.name])) },
      null,
      { label: 'Move to the Trash', icon: 'trash', bad: true, run: () => void trashItems(path, [e.name], as) },
    ],
  })
  const add = () => showActions({
    title: 'Add here', note: path,
    items: [
      { label: 'New folder', icon: 'newFolder', run: () => setSheet('folder') },
      { label: 'New file', icon: 'newFile', run: () => setSheet('file') },
      { label: 'Upload files', icon: 'upload', note: 'From this phone', run: () => fromPhone(false, path, as) },
      { label: 'Upload a folder', icon: 'upload', note: 'From this phone', run: () => fromPhone(true, path, as) },
    ],
  })
  const view = () => showActions({
    title: 'Show',
    items: [
      { label: look.grid ? 'As a list' : 'As pictures', icon: look.grid ? 'list' : 'icons', run: () => useLook.setState({ grid: !look.grid }) },
      { label: look.hidden ? 'Hide hidden files' : 'Show hidden files', icon: 'eye', run: () => useLook.setState({ hidden: !look.hidden }) },
      { label: 'Mark several', icon: 'check', disabled: !entries.length, run: () => setMarked(new Set()) },
      { label: 'Read again', icon: 'refresh', run: () => void read() },
      null,
      { label: 'Trash', icon: 'trash', run: () => open({ is: 'trash' }) },
    ],
  })
  const here = load && !(load.folder === path && load.how === 'move') && !load.names.some((n) => path.startsWith(joinPath(load.folder, n)))
  const title = path === home ? 'Files' : fileName(path) || 'Whole device'

  return (
    <>
      {marked ? (
        <header className="bar marking">
          <IconButton icon="close" label="Stop marking" onClick={() => setMarked(null)} />
          <div className="bar-title"><h1>{marked.size} marked</h1></div>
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
          <IconButton icon="dots" label="View and more" onClick={view} />
        </Bar>
      )}
      <nav className="crumbs" aria-label="Where you are">
        <button className="places-button" onClick={() => setSheet('places')} aria-label="Favourites and disks"><Icon name="tree" size={18} /> Places</button>
        <Crumbs path={path} as={as} />
      </nav>
      <Scroll className="files" onRefresh={read}>
        {problem && (
          <div className="problem" role="alert">
            <b>{problem.kind === 'denied' ? 'You may not look in here' : "Can't read this folder"}</b><p>{problem.message}</p>
            {problem.kind === 'denied' && as !== 'root' && <button className="soft" onClick={() => open({ is: 'folder', path, as: problem.helper ?? 'root' })}>Open as {problem.helper ?? 'root'}</button>}
          </div>
        )}
        {!folder && !problem && <Ghosts />}
        {!!folder?.entries.length && <Sorter />}
        {folder && !entries.length && !problem && <Empty icon={words ? 'search' : 'folder'} title={words ? 'Nothing matches' : 'Nothing in here'} text={words ? undefined : 'Tap + to add something.'} />}
        <ul className={look.grid ? 'entries grid' : 'entries'} role={marked ? 'listbox' : undefined} aria-multiselectable={marked ? true : undefined}>
          {entries.map((e) => <Item key={e.name} entry={e} waits={folder!.waiting.has(e.name)} on={marked ? marked.has(e.name) : null} tap={() => tap(e)} long={() => toggle(e)} more={() => more(e)} />)}
        </ul>
        {folder?.more && <p className="footnote">This folder holds more than the app shows.</p>}
      </Scroll>
      {!marked && !load && folder?.writable && <button className="fab" aria-label="Add here" onClick={add}><Icon name="plus" size={28} /></button>}
      {marked && (
        <div className="tools" role="toolbar" aria-label="With the marked files">
          {chosen.length === 1 && <Tool icon="dots" name="More" off={false} run={() => more(chosen[0]!)} />}
          <Tool icon="copy" name="Copy" off={!names.length} run={() => carry('copy', names)} />
          <Tool icon="folder" name="Move" off={!names.length} run={() => carry('move', names)} />
          <Tool icon="download" name="Save" off={!names.length} run={() => { void saveToMac(path, chosen, as); setMarked(null) }} />
          <Tool icon="trash" name="Trash" off={!names.length} bad run={() => { void trashItems(path, names, as); setMarked(null) }} />
        </div>
      )}
      {load && !marked && (
        <div className="putdown">
          <span><b>{load.names.length === 1 ? load.names[0] : `${load.names.length} items`}</b><small>{here ? `Put ${load.names.length === 1 ? 'it' : 'them'} into ${title}` : 'Go to another folder'}</small></span>
          <button className="soft" onClick={drop}>Cancel</button>
          <button className="strong" disabled={!here || !folder?.writable} onClick={() => { void sendItems(load.how, load.folder, load.names, path, load.as); drop() }}>{load.how === 'move' ? 'Move here' : 'Copy here'}</button>
        </div>
      )}
      {sheet === 'places' && <Places as={as} here={path} onClose={() => setSheet(null)} />}
      {(sheet === 'file' || sheet === 'folder') && <NameSheet title={sheet === 'file' ? 'New file' : 'New folder'} button="Create" onClose={() => setSheet(null)} check={(n) => createItem(path, sheet, n, as)} />}
      {sheet && typeof sheet === 'object' && 'rights' in sheet && <RightsSheet entry={sheet.rights} path={joinPath(path, sheet.rights.name)} as={as} onClose={() => setSheet(null)} />}
      {sheet && typeof sheet === 'object' && 'rename' in sheet && <NameSheet title={`Rename ${opensAs(sheet.rename) === 'folder' ? 'the folder' : 'the file'}`} start={sheet.rename.name} button="Rename" onClose={() => setSheet(null)} check={(n) => renameItem(path, sheet.rename.name, n, as)} />}
    </>
  )
}

const Tool = ({ icon, name, run, off, bad }: { icon: IconName; name: string; run: () => void; off: boolean; bad?: boolean }) => (
  <button className={bad ? 'bad' : ''} disabled={off} onClick={run}><Icon name={icon} size={24} />{name}</button>
)

function Item({ entry: e, on, waits, tap, long, more }: { entry: Entry; on: boolean | null; waits: boolean; tap: () => void; long: () => void; more: () => void }) {
  const press = usePress(tap, long)
  return (
    <li className={`${on ? 'on' : ''}${waits ? ' waits' : ''}${e.name.startsWith('.') ? ' faint' : ''}`}>
      <button className="entry" {...press} role={on === null ? undefined : 'option'} aria-selected={on ?? undefined}>
        <span className="entry-icon">{on ? <span className="tick"><Icon name="check" size={24} /></span> : <EntryIcon entry={e} />}</span>
        <span className="row-text"><b>{e.name}</b><small>{noteOf(e)}</small></span>
      </button>
      {on === null && <IconButton icon="dots" label={`More for ${e.name}`} onClick={more} />}
    </li>
  )
}

function Sorter() {
  const { sort, down } = useLook()
  return (
    <div className="sorter">
      <button onClick={() => showActions({ title: 'Sort by', items: SORTS.map((s) => ({ label: s.name, icon: s.value === sort ? 'check' : 'list', run: () => useLook.setState({ sort: s.value, down: s.value !== 'name' && s.value !== 'kind' }) })) })}>{SORTS.find((s) => s.value === sort)!.name}</button>
      <button className={down ? 'turn down' : 'turn'} aria-label={down ? 'Largest or newest first. Turn around' : 'Smallest or oldest first. Turn around'} onClick={() => useLook.setState({ down: !down })}><Icon name="up" size={18} /></button>
    </div>
  )
}

/** The path, the folder you are in at the right end, in sight. */
function Crumbs({ path, as }: { path: string; as: As }) {
  const all = crumbs(path)
  return (
    <ol ref={(box) => { if (box) box.scrollLeft = box.scrollWidth }}>
      {all.map((c, i) => <li key={c.path}>{i > 1 && <i>/</i>}<button aria-current={i === all.length - 1 ? 'page' : undefined} onClick={() => i < all.length - 1 && goInto(c.path, as)}>{c.name}</button></li>)}
    </ol>
  )
}

const Ghosts = () => <ul className="ghosts" aria-label="Reading the folder">{[62, 44, 71, 38, 55, 66].map((w) => <li key={w}><i /><span style={{ width: `${w}%` }} /></li>)}</ul>

function Places({ as, here, onClose }: { as: As; here: string; onClose: () => void }) {
  const { device, home, info } = useApp()
  usePins()
  const pins = pinsOf(device!.id, home)
  const go = (path: string) => { onClose(); goInto(path, as) }
  const isPin = pins.includes(here)
  const row = (path: string, icon: IconName, title: string, note?: string, end?: ReactNode) => <Row key={path} lead={<span className="row-sign"><Icon name={icon} size={22} /></span>} title={title} note={note} end={end} onClick={() => go(path)} />
  return (
    <Sheet label="Places" onClose={onClose}>
      <header className="sheet-head"><div><h2>Places</h2></div>
        <button className="text-button" onClick={() => savePins(device!.id, isPin ? pins.filter((p) => p !== here) : [...pins, here])}>{isPin ? 'Remove this folder' : 'Add this folder'}</button>
      </header>
      <div className="actions">
        {pins.map((p) => row(p, p === home ? 'home' : p.endsWith('/Desktop') ? 'desktop' : 'folder', p === home ? 'Home' : fileName(p) || p, p))}
        <hr />
        {info!.volumes.map((v) => row(v.mount, v.mount === '/' ? 'board' : 'storage', v.mount === '/' ? 'Whole device' : fileName(v.mount), `${bytes(v.free)} free of ${bytes(v.size)}`))}
      </div>
    </Sheet>
  )
}

// ---- one file

export function FilePage({ folder, entry, as }: { folder: string; entry: Entry; as: As }) {
  const version = useApp((s) => s.filesVersion)
  const [rights, setRights] = useState(false)
  // It may have changed since, for example in the editor.
  const e = useFolder(as, folder)?.entries.find((x) => x.name === entry.name) ?? entry
  useEffect(() => void readFolder(as, folder).catch(() => {}), [as, folder, version])
  const peek = usePeek(folder, e, as)
  const path = joinPath(folder, e.name)
  const kind = kindOf(e)
  return (
    <>
      <Bar title={e.name} note={kind.name}>
        {(peek.is === 'text' || e.size === 0) && <IconButton icon="edit" label="Edit" onClick={() => open({ is: 'editor', path, as })} />}
        <IconButton icon="download" label="Save to this phone" onClick={() => void saveToMac(folder, [e], as)} />
      </Bar>
      <Scroll className="file-page">
        {peek.is === 'picture' && <img className="shown-picture" src={peek.url} alt={e.name} />}
        {peek.is === 'text' && <pre className="shown-text">{peek.text}{peek.more && '\n…'}</pre>}
        {peek.is === 'loading' && <div className="shown-wait"><Spinner text="Fetching it…" /></div>}
        {peek.is === 'failed' && <p className="problem">{peek.why}</p>}
        {(peek.is === 'none' || !canPeek(e)) && <div className="shown-icon"><EntryIcon entry={e} /><p>The app can't show this kind of file. Save it to your phone to open it there.</p></div>}
        <dl className="facts">
          <div><dt>Size</dt><dd>{bytes(e.size)}</dd></div>
          <div><dt>Changed</dt><dd>{day(e)}</dd></div>
          <div><dt>Owner</dt><dd>{e.owner}</dd></div>
          <div><dt>Rights</dt><dd><button className="link" onClick={() => setRights(true)}><code>{modeText(e.mode)}</code></button></dd></div>
          <div><dt>Folder</dt><dd><button className="link" onClick={() => copy(path, 'Path copied')}>{parentOf(path)}</button></dd></div>
        </dl>
        {!peek.is.match(/text|loading/) && e.size < 1_000_000 && <button className="text-button" onClick={() => open({ is: 'editor', path, as })}>Open as text</button>}
      </Scroll>
      {rights && <RightsSheet entry={e} path={path} as={as} onClose={() => setRights(false)} />}
    </>
  )
}

// ---- the Trash

export function TrashPage() {
  const as = useApp((s) => s.as)
  const version = useApp((s) => s.filesVersion)
  const items = useTrash(as)
  const read = () => readTrash(as).catch((e) => tell({ bad: true, text: `Can't read the Trash. ${toSshError(e).message}` }))
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` is new each time
  useEffect(() => void read(), [as, version])
  return (
    <>
      <Bar title="Trash" note={items?.length ? `${items.length} ${items.length === 1 ? 'item' : 'items'}` : undefined}>
        {!!items?.length && <button className="text-button bad" onClick={() => askToEmpty(null, items.length, as)}>Empty</button>}
      </Bar>
      <Scroll onRefresh={read}>
        {!items && <Ghosts />}
        {items?.length === 0 && <Empty icon="trash" title="The Trash is empty" />}
        <ul className="entries">
          {items?.map((i) => (
            <li key={i.trashName}>
              <button className="entry" onClick={() => showActions({ title: fileName(i.from), note: `from ${parentOf(i.from)}`, items: [
                { label: 'Put back', icon: 'putBack', run: () => void putBack([i], as) },
                { label: 'Delete for good', icon: 'trash', bad: true, run: () => askToEmpty([i], 1, as) },
              ] })}>
                <span className="row-sign"><Icon name={i.isFolder ? 'folder' : 'file'} size={24} /></span>
                <span className="row-text"><b>{fileName(i.from)}</b><small>from {parentOf(i.from)}</small></span>
              </button>
              <IconButton icon="putBack" label={`Put ${fileName(i.from)} back`} onClick={() => void putBack([i], as)} />
            </li>
          ))}
        </ul>
      </Scroll>
    </>
  )
}
