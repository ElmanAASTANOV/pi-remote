import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { arrange, type Sort } from '../arrange'
import type { Entry } from '../backend'
import { joinPath, opensAs, parentOf } from '../files'
import { flipHidden, useFilesView, type View } from '../filesView'
import { keyName } from '../keys'
import { usePick, usePicking } from '../pick'
import { fileName, useApp } from '../store'
import { isCommand, keysHere } from '../system'
import { beside, More, PathBar, SearchBox, ViewSwitch } from './files/bar'
import { Sidebar } from './files/Sidebar'
import { Icons, List, ListHead, type Shelf } from './files/views'
import { Icon, ItemIcon } from './icons'

const FIRST = 300

/** Chooses a file on the device for an app, or a folder and a name for a new one. It looks and works as Files does. */
export function PickSheet() {
  const asked = usePicking((s) => s.asked)
  return asked && <Pick key={`${asked.title} ${asked.path}`} asked={asked} />
}

function Pick({ asked }: { asked: Parameters<typeof usePick>[0] }) {
  const { as, endings } = asked
  const { folder, setFolder, file, name, setName, bare, now, off, bad, fits, others, unread, says, does, only, ending, save, close } = usePick(asked)
  const host = useApp((s) => s.info!.host)
  const home = useApp((s) => (s.as === as ? s.home : as === null ? s.info!.home : null))
  const { foldersFirst, hidden } = useFilesView()
  // As Files was left, but what you change here stays here.
  const [view, setView] = useState<View>(() => (useFilesView.getState().view === 'icons' ? 'icons' : 'list'))
  const [sort, setSort] = useState<Sort>(() => useFilesView.getState().sort)
  const [trail, setTrail] = useState({ paths: [folder], at: 0 })
  const [needle, setNeedle] = useState('')
  const [most, setMost] = useState(FIRST)
  /** The folder that is marked. A marked file is the one whose name is chosen. */
  const [marked, setMarked] = useState<string | null>(null)
  const way = useRef('')
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const focus = () => list.current?.focus({ preventScroll: true })
  // A click gives a button no focus in Safari's engine, so the list takes it, and hears the keys.
  useEffect(focus, [folder])

  const enter = (path: string, mark: string | null) => {
    way.current = path.startsWith(folder === '/' ? folder : `${folder}/`) ? 'deeper' : 'back'
    setFolder(path); setNeedle(''); setMarked(mark); setMost(FIRST)
    if (only) setName('')
  }
  const go = (path: string, mark: string | null = null) => {
    if (path === folder) return
    enter(path, mark)
    setTrail(({ paths, at }) => ({ paths: [...paths.slice(0, at + 1), path], at: at + 1 }))
  }
  const step = (by: number) => {
    const path = trail.paths[trail.at + by]
    if (path === undefined) return
    enter(path, null)
    setTrail({ ...trail, at: trail.at + by })
  }
  const up = () => folder !== '/' && go(parentOf(folder), fileName(folder))

  const shown = useMemo(() => {
    const word = needle.trim().toLowerCase()
    return arrange(word ? fits.filter((e) => e.name.toLowerCase().includes(word)) : fits, sort, 'none', foldersFirst, 0, 0)[0]!.entries
  }, [fits, needle, sort, foldersFirst])
  const at = marked ?? file
  const mark = (e: Entry) => {
    const isFolder = opensAs(e) === 'folder'
    setMarked(isFolder ? e.name : null)
    if (!isFolder) setName(bare(e.name))
    else if (only) setName('')
  }
  const open = (e: Entry) => (opensAs(e) === 'folder' ? go(joinPath(folder, e.name)) : save())
  const inside = marked !== null && shown.some((e) => e.name === marked) ? joinPath(folder, marked) : null
  const act = () => (inside ? go(inside) : save())
  useEffect(() => {
    const row = shown.findIndex((e) => e.name === at)
    if (row >= most) setMost(row + 100)
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [at, shown, view, most])

  function onKey(e: KeyboardEvent) {
    const key = keyName(e)
    const actions: Record<string, () => unknown> = {
      Escape: () => (needle ? setNeedle('') : close()),
      'cmd+f': () => search.current?.focus(),
      'cmd+1': () => setView('icons'),
      'cmd+2': () => setView('list'),
      'cmd+shift+.': flipHidden,
      'cmd+shift+h': () => home && go(home),
      'cmd+shift+d': () => home && go(joinPath(home, 'Desktop')),
      'cmd+ArrowUp': up,
      'cmd+ArrowDown': act,
      'cmd+o': act,
      'cmd+[': () => step(-1),
      'cmd+]': () => step(1),
    }
    if (actions[key]) {
      e.preventDefault(); e.stopPropagation()
      return actions[key]()
    }
    if ((e.target as Element).closest('input') || isCommand(e) || e.altKey) return
    const from = shown.findIndex((i) => i.name === at)
    const to = (n: number) => shown.length && mark(shown[Math.max(0, Math.min(n, shown.length - 1))]!)
    if (e.key.startsWith('Arrow')) {
      e.preventDefault()
      const down = e.key === 'ArrowDown'
      const sideways = e.key === 'ArrowLeft' || e.key === 'ArrowRight'
      if (view === 'icons' && !sideways && from >= 0) {
        const next = beside(list.current!, shown[from]!.name, e.key)
        return void (next && to(shown.findIndex((i) => i.name === next)))
      }
      if (view === 'list' && sideways) return
      return void to(from < 0 ? (down || e.key === 'ArrowRight' ? 0 : shown.length - 1) : from + (down || e.key === 'ArrowRight' ? 1 : -1))
    }
    if (e.key === 'Enter' && !(e.target as Element).closest('button')) {
      e.preventDefault()
      return act()
    }
    if (e.key.length !== 1 || e.key === ' ' || e.ctrlKey) return
    typed.current = { text: (e.timeStamp - typed.current.at < 900 ? typed.current.text : '') + e.key.toLowerCase(), at: e.timeStamp }
    to(Math.max(0, shown.findIndex((i) => i.name.toLowerCase().startsWith(typed.current.text))))
  }

  const shelf: Shelf = {
    here: folder, as, groups: [{ name: null, entries: shown.slice(0, most) }], fresh: null,
    props: (e) => ({
      role: 'option', title: e.name, 'aria-selected': e.name === at, 'data-name': e.name, className: e.name.startsWith('.') ? 'faint' : '',
      onClick: (ev: MouseEvent) => { ev.stopPropagation(); mark(e) },
      onDoubleClick: () => open(e),
    }),
    label: (e) => <span className="name"><span>{e.name}</span></span>,
  }
  const kinds = endings.length > 1 ? `${endings.slice(0, -1).join(', ')} or ${endings.at(-1)}` : ending
  return (
    <div className="veil pk-veil" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <form className="sheet pk" role="dialog" aria-modal="true" aria-label={asked.title} onSubmit={(e) => { e.preventDefault(); act() }} onKeyDown={onKey}>
        <header><h2>{asked.title}</h2><small>on {host}</small></header>
        <div className="split files">
          <Sidebar here={folder} home={home} as={as} go={go} trash={false} />
          <div className="files-main">
            <div className="toolbar fs-bar">
              <button type="button" aria-label="Back" title={`Back (${keysHere('⌘[')})`} disabled={trail.at === 0} onClick={() => step(-1)}><Icon name="back" /></button>
              <button type="button" aria-label="Forward" title={`Forward (${keysHere('⌘]')})`} disabled={trail.at === trail.paths.length - 1} onClick={() => step(1)}><Icon name="chevron" /></button>
              <button type="button" aria-label="Folder above" title={`Folder above (${keysHere('⌘↑')})`} disabled={folder === '/'} onClick={up}><Icon name="up" /></button>
              <span className="fs-busy">{!now && !unread && <span className="spinner" />}</span>
              <ViewSwitch view={view} setView={setView} most={2} />
              <button type="button" aria-label="Show hidden files" title={`Show hidden files (${keysHere('⇧⌘.')})`} aria-pressed={hidden} onClick={flipHidden}><Icon name="eye" /></button>
              <SearchBox box={search} needle={needle} setNeedle={setNeedle} leave={focus} />
            </div>
            {view === 'list' && <ListHead sort={sort} setSort={setSort} />}
            <div className={`fs-room as-${view} list`} role="listbox" aria-label={`Files in ${folder}`} tabIndex={0} ref={list} onClick={() => { setMarked(null); if (only) setName('') }}>
              <div key={`${folder}:${view}`} className={`fs-view ${way.current}`}>{view === 'icons' ? <Icons shelf={shelf} /> : <List shelf={shelf} />}</div>
              {unread ? <div className="fs-empty" role="alert"><ItemIcon drawing="folder" /><h3>This folder can’t be read</h3><p>{unread}</p></div>
                : !now ? <div className="reading"><span className="spinner" /> Reading {fileName(folder) || 'the top folder'}…</div>
                : !shown.length && (
                  <div className="fs-empty">
                    {needle ? <><Icon name="search" size={34} /><h3>Nothing here is called “{needle}”</h3><p>The search looks at the names in this folder.</p></>
                      : <><ItemIcon drawing="folder" /><h3>{others ? `No ${kinds} file in here` : 'This folder is empty'}</h3>{others > 0 && <p>{others === 1 ? 'One other file is' : `${others} other files are`} here, but this app can’t use {others === 1 ? 'it' : 'them'}.</p>}</>}
                  </div>
                )}
              {shown.length > most && <More show={() => setMost((n) => n + 500)} />}
              {now?.more && <p className="empty">Only the first {now.entries.length} items are shown.</p>}
            </div>
            <PathBar here={folder} home={home} as={as} go={go} />
          </div>
        </div>
        <footer>
          {!only && <label className="pk-name">File name<input value={name} onChange={(e) => { setName(e.target.value); setMarked(null) }} aria-label="File name" spellCheck={false} autoComplete="off" /><span>{ending}</span></label>}
          <p className={bad && !inside ? 'hint bad' : 'hint'} role="status">{only && (inside || off) ? `Shows folders and ${kinds} files` : says}</p>
          <div className="buttons"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={!inside && off}>{inside ? 'Open folder' : does}</button></div>
        </footer>
      </form>
    </div>
  )
}
