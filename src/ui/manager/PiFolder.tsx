import { useEffect, useState } from 'react'
import { backend, toSshError, type Folder } from '../../backend'
import { onDevice } from '../../store'
import { Icon } from '../icons'

/** Walks through the folders of the Pi until one has an index.html. */
export function PiFolder({ start, use }: { start: string; use: (path: string) => void }) {
  const [path, setPath] = useState(start)
  const [folder, setFolder] = useState<Folder | null>(null)
  const [wrong, setWrong] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    onDevice(null, (on) => backend.listFolder(on, path)).then(
      (f) => { if (current) { setFolder(f); setWrong(null) } },
      (e) => { if (current) setWrong(toSshError(e).message) },
    )
    return () => { current = false }
  }, [path])
  if (!folder) return <p className="fl-says" role="status">{wrong ?? 'Looking at the folders of the Pi…'}</p>
  const here = folder.path
  const parts = here.split('/').filter(Boolean)
  const folders = folder.entries.filter((e) => (e.kind === 'folder' || e.targetKind === 'folder') && !e.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name))
  const ready = folder.entries.some((e) => e.name === 'index.html')
  return (
    <div className="fl-walk">
      <nav aria-label="Folder on the Pi">
        <button type="button" title="The whole Pi" aria-label="The whole Pi" onClick={() => setPath('/')}><Icon name="board" size={15} /></button>
        {parts.map((p, i) => <span key={i}><Icon name="chevron" size={10} /><button type="button" aria-current={i === parts.length - 1 ? 'location' : undefined} onClick={() => setPath(`/${parts.slice(0, i + 1).join('/')}`)}>{p}</button></span>)}
      </nav>
      <ul key={here}>
        {folders.map((e) => <li key={e.name}><button type="button" disabled={!e.usable} onClick={() => setPath(`${here === '/' ? '' : here}/${e.name}`)}><Icon name="folder" size={16} /><span>{e.name}</span><Icon name="chevron" size={12} /></button></li>)}
        {folders.length === 0 && <li className="none">No folders in here</li>}
      </ul>
      <footer className={ready ? 'ready' : ''}>
        <p role="status">{wrong ?? (ready ? <><Icon name="check" size={14} /> <span><b>{parts.at(-1) ?? '/'}</b> has an index.html</span></> : 'Open the folder that has your index.html')}</p>
        <button type="button" className="pill" disabled={!ready || !parts.length} onClick={() => use(here)}>Use this folder</button>
      </footer>
    </div>
  )
}
