import { rich, say } from '../../language'
import { useWalk } from '../../walk'
import { Icon } from '../icons'

/** Walks through the folders of the Pi until one has an index.html. */
export function PiFolder({ start, use }: { start: string; use: (path: string) => void }) {
  const { wrong, setPath, folder } = useWalk(start)
  if (!folder) return <p className="fl-says" role="status">{wrong ?? say('piFolder.lookingFoldersDevice')}</p>
  const { here, parts, folders, ready } = folder
  return (
    <div className="fl-walk">
      <nav aria-label={say('piFolder.folderDevice')}>
        <button type="button" title={say('piFolder.wholeDevice')} aria-label={say('piFolder.wholeDevice')} onClick={() => setPath('/')}><Icon name="board" size={15} /></button>
        {parts.map((p, i) => <span key={i}><Icon name="chevron" size={10} /><button type="button" aria-current={i === parts.length - 1 ? 'location' : undefined} onClick={() => setPath(`/${parts.slice(0, i + 1).join('/')}`)}>{p}</button></span>)}
      </nav>
      <ul key={here}>
        {folders.map((e) => <li key={e.name}><button type="button" disabled={!e.usable} onClick={() => setPath(`${here === '/' ? '' : here}/${e.name}`)}><Icon name="folder" size={16} /><span>{e.name}</span><Icon name="chevron" size={12} /></button></li>)}
        {folders.length === 0 && <li className="none">{say('piFolder.noFoldersHere')}</li>}
      </ul>
      <footer className={ready ? 'ready' : ''}>
        <p role="status">{wrong ?? (ready ? <><Icon name="check" size={14} /> <span>{rich('piFolder.hasIndexHtml', { value: parts.at(-1) ?? '/' })}</span></> : say('piFolder.openFolderHasIndex'))}</p>
        <button type="button" className="pill" disabled={!ready || !parts.length} onClick={() => use(here)}>{say('piFolder.useFolder')}</button>
      </footer>
    </div>
  )
}
