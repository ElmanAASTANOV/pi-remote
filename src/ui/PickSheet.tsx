import { useEffect, useRef } from 'react'
import { crumbs, joinPath, opensAs } from '../files'
import { usePick, usePicking } from '../pick'
import { EntryIcon, Icon } from './icons'

/** Chooses a file on the device for an app, or a folder and a name for a new one. */
export function PickSheet() {
  const asked = usePicking((s) => s.asked)
  return asked && <Pick key={`${asked.title} ${asked.path}`} asked={asked} />
}

function Pick({ asked }: { asked: Parameters<typeof usePick>[0] }) {
  const { folder, setFolder, file, name, setName, bare, now, off, bad, shown, unread, says, does, only, ending, save, close } = usePick(asked)
  // A click gives a button no focus in Safari's engine, so the sheet takes it, and hears the keys.
  const sheet = useRef<HTMLFormElement>(null)
  useEffect(() => sheet.current?.focus(), [])
  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <form ref={sheet} tabIndex={-1} className="sheet pk" role="dialog" aria-modal="true" aria-label={asked.title} onSubmit={(e) => { e.preventDefault(); save() }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
        <h2>{asked.title}</h2>
        <nav className="pk-way" aria-label="Folder">
          {crumbs(folder).map((c, i, all) => <span key={c.path}>{i > 1 && <i>/</i>}<button type="button" disabled={i === all.length - 1} onClick={() => setFolder(c.path)}>{c.name}</button></span>)}
        </nav>
        <div className="pk-list">
          {unread ? <p>{unread}</p> : !now ? <p><span className="spinner" />Reading…</p> : !shown.length ? <p>{only ? 'No such file in here' : 'No folders in here'}</p> : shown.map((e) => {
            const isFolder = opensAs(e) === 'folder'
            return <button key={e.name} type="button" aria-pressed={isFolder ? undefined : e.name === file} onClick={() => (isFolder ? setFolder(joinPath(folder, e.name)) : setName(bare(e.name)))}><EntryIcon entry={e} /><span>{e.name}</span>{isFolder && <Icon name="chevron" size={13} />}</button>
          })}
        </div>
        {!only && <label className="pk-name">File name<input value={name} onChange={(e) => setName(e.target.value)} aria-label="File name" spellCheck={false} autoComplete="off" /><span>{ending}</span></label>}
        <p className={bad ? 'hint bad' : 'hint'} role="status">{says}</p>
        <div className="buttons"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={off}>{does}</button></div>
      </form>
    </div>
  )
}
