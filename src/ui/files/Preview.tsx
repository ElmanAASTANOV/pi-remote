import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Entry } from '../../backend'
import { opensAs } from '../../files'
import { useFolder } from '../../folders'
import { joinPath } from '../../files'
import { bytes } from '../../format'
import { kindOf } from '../../kinds'
import { canPeek, usePeek } from '../../preview'
import { EntryIcon, Icon } from '../icons'

/** A picture, the first lines of a text, or a large icon if there is nothing to see. */
export function Preview({ folder, entry, as }: { folder: string; entry: Entry; as: string | null }) {
  const peek = usePeek(folder, entry, as)
  /** Not every picture is one that this Mac can read. */
  const [broken, setBroken] = useState<string | null>(null)
  if (peek.is === 'picture' && peek.url !== broken) return <div className="fs-preview"><img src={peek.url} alt={entry.name} draggable={false} onError={() => setBroken(peek.url)} /></div>
  if (peek.is === 'text') return <div className="fs-preview"><pre>{peek.text}{peek.more && '\n…'}</pre></div>
  return (
    <div className="fs-preview icon">
      <EntryIcon entry={entry} />
      {peek.is === 'loading' && <span className="spinner" />}
    </div>
  )
}

export function Inside({ path, as }: { path: string; as: string | null }) {
  const folder = useFolder(as, path)
  return folder && <> with {folder.entries.length} {folder.entries.length === 1 ? 'item' : 'items'}</>
}

/** A quick look at the marked item, over everything. The space bar opens and closes it, and the arrow keys go on in the list. */
export function QuickLook({ folder, entry: e, as, close, open }: { folder: string; entry: Entry; as: string | null; close: () => void; open: () => void }) {
  useEffect(() => {
    const onKey = (k: KeyboardEvent) => {
      if (k.key !== 'Escape' && k.key !== ' ') return
      k.preventDefault()
      k.stopPropagation()
      close()
    }
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
  }, [close])
  const isFolder = opensAs(e) === 'folder'
  return createPortal(
    <div className="fs-quick" onClick={close} onContextMenu={(x) => x.preventDefault()}>
      <section role="dialog" aria-label={`Quick look at ${e.name}`} onClick={(x) => x.stopPropagation()} onMouseDown={(x) => x.preventDefault()}>
        <header>
          <button aria-label="Close" onClick={close}><Icon name="close" size={14} /></button>
          <b>{e.name}</b>
          {canPeek(e) !== 'picture' && <button className="pill" onClick={() => { close(); open() }}>{isFolder ? 'Open' : 'Open in the editor'}</button>}
        </header>
        <Preview folder={folder} entry={e} as={as} />
        <footer>{kindOf(e).name}{isFolder ? <Inside path={joinPath(folder, e.name)} as={as} /> : `, ${bytes(e.size)}`}</footer>
      </section>
    </div>,
    document.body,
  )
}
