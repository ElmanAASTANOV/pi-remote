import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { say } from '../../language'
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

/** "Folder with 3 items", once they are counted. */
export function Inside({ kind, path, as }: { kind: string; path: string; as: string | null }) {
  const folder = useFolder(as, path)
  return folder ? say('preview.folderWith', { kind, n: folder.entries.length }) : kind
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
      <section role="dialog" aria-label={say('preview.quickLook', { name: e.name })} onClick={(x) => x.stopPropagation()} onMouseDown={(x) => x.preventDefault()}>
        <header>
          <button aria-label={say('preview.close')} onClick={close}><Icon name="close" size={14} /></button>
          <b>{e.name}</b>
          {canPeek(e) !== 'picture' && <button className="pill" onClick={() => { close(); open() }}>{isFolder ? say('preview.open') : say('preview.openEditor')}</button>}
        </header>
        <Preview folder={folder} entry={e} as={as} />
        <footer>{isFolder ? <Inside kind={kindOf(e).name} path={joinPath(folder, e.name)} as={as} /> : `${kindOf(e).name}, ${bytes(e.size)}`}</footer>
      </section>
    </div>,
    document.body,
  )
}
