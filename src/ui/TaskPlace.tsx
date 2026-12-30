import { useEffect, useRef } from 'react'
import { crumbs, joinPath, opensAs, parentOf } from '../files'
import { usePlaceForm } from '../placeForm'
import { fileName } from '../store'
import { EntryIcon, Icon } from './icons'

/** Chooses the folder on the device, and the name of the file, that hold the tasks. `made` is false while there is no file yet. */
export function TaskPlace({ board, path, usual, as, made, close }: { board: string; path: string; usual: string; as: string | null; made: boolean; close: () => void }) {
  const { fresh, choose, folder, setFolder, name, setName, file, to, busy, save, shown, now, unread, why, off, says, does } = usePlaceForm({ board, path, as, made, close })
  // A click gives a button no focus in Safari's engine, so the sheet takes it, and hears the keys.
  const sheet = useRef<HTMLFormElement>(null)
  useEffect(() => sheet.current?.focus(), [])

  return (
    <div className="tk-veil" onPointerDown={(e) => e.target === e.currentTarget && !busy && close()}>
      <form ref={sheet} tabIndex={-1} className="tk-sheet tk-place" role="dialog" aria-modal="true" aria-label="Where to keep your tasks" onSubmit={(e) => { e.preventDefault(); void save() }} onKeyDown={(e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); close() } }}>
        <h2>{made ? 'Where to keep your tasks' : 'Your task file'}</h2>
        <p>{made ? 'All of them are in one Markdown file on the device.' : 'Make a new Markdown file, or choose one that you have.'}</p>
        {made && (
          <div className="tk-states tk-two" role="radiogroup" aria-label="Which file" style={{ '--at': fresh ? 1 : 0 } as React.CSSProperties}>
            <i />
            <button type="button" role="radio" aria-checked={!fresh} onClick={() => choose(false)}><Icon name="file" size={16} />The file I have</button>
            <button type="button" role="radio" aria-checked={fresh} onClick={() => choose(true)}><Icon name="plus" size={16} />New empty file</button>
          </div>
        )}
        <nav className="tk-way" aria-label="Folder">
          <span>{crumbs(folder).map((c, i, all) => <span key={c.path} style={{ display: 'contents' }}>{i > 1 && <i>/</i>}<button type="button" disabled={i === all.length - 1} onClick={() => setFolder(c.path)}>{c.name}</button></span>)}</span>
          {to !== usual && <button type="button" className="home" onClick={() => { setFolder(parentOf(usual)); setName(fileName(usual).replace(/\.md$/, '')) }}><Icon name="home" size={15} />Usual place</button>}
        </nav>
        <div className="tk-folders">
          {unread ? <p>{unread}</p> : !now ? <p><span className="spinner" />Reading…</p> : !shown.length ? <p>No folders in here</p> : shown.map((e) => {
            const isFolder = opensAs(e) === 'folder'
            return <button key={e.name} type="button" aria-pressed={isFolder ? undefined : e.name === file} onClick={() => (isFolder ? setFolder(joinPath(folder, e.name)) : setName(e.name.replace(/\.md$/i, '')))}><EntryIcon entry={e} /><span>{e.name}</span>{isFolder && <Icon name="chevron" size={13} />}</button>
          })}
        </div>
        <label className="tk-name">File name<input value={name} onChange={(e) => setName(e.target.value)} aria-label="File name" spellCheck={false} autoComplete="off" /><span>.md</span></label>
        <p className={why ? 'tk-says bad' : 'tk-says'} role="status">{says}</p>
        <footer>
          <button type="button" disabled={busy} onClick={close}>Cancel</button>
          <button className="tk-new" disabled={off}>{busy ? 'One moment…' : does}</button>
        </footer>
      </form>
    </div>
  )
}
