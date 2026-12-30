/** What was deleted. A tap marks, and two buttons at the bottom bring the marked ones back or delete them for good. */
import { useEffect, useState } from 'react'
import { putBack } from '../../src/actions'
import { toSshError, type TrashItem } from '../../src/backend'
import { parentOf } from '../../src/files'
import { readTrash, useTrash } from '../../src/folders'
import { kindOfName } from '../../src/kinds'
import { pinName } from '../../src/pins'
import { fileName, tell, useApp } from '../../src/store'
import { Icon, ItemIcon } from '../../src/ui/icons'
import { askToEmpty } from './careful'
import { Ghosts, Ring } from './FileItems'
import { useBack } from './nav'
import { Bar, buzz, Empty, Scroll } from './parts'

/** The device wrote its own time, without a zone. So only the day matters here. */
const dayOf = (i: TrashItem) => {
  const at = new Date(`${i.deleted.slice(0, 10)}T00:00:00Z`)
  return Number.isNaN(at.getTime()) ? '' : `, ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(at)}`
}

export function TrashPage() {
  const as = useApp((s) => s.as)
  const version = useApp((s) => s.filesVersion)
  const items = useTrash(as)
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set())
  const chosen = items?.filter((i) => marked.has(i.trashName)) ?? []
  useBack(chosen.length > 0, () => setMarked(new Set()))
  const read = () => readTrash(as).catch((e) => tell({ bad: true, text: `Can't read the Trash. ${toSshError(e).message}` }))
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` is new each time
  useEffect(() => void read(), [as, version])
  const toggle = (name: string) => {
    buzz(6)
    setMarked((old) => { const next = new Set(old); if (!next.delete(name)) next.add(name); return next })
  }
  const all = chosen.length === items?.length
  return (
    <>
      <Bar title="Trash" note={chosen.length ? `${chosen.length} of ${items!.length} marked` : items?.length ? `${items.length} ${items.length === 1 ? 'item' : 'items'}` : undefined}>
        {!!items?.length && <button className="text-button" onClick={() => setMarked(new Set(all ? [] : items.map((i) => i.trashName)))}>{all ? 'None' : 'All'}</button>}
        {!!items?.length && !chosen.length && <button className="text-button bad" onClick={() => askToEmpty(null, items.length, as)}>Empty</button>}
      </Bar>
      <Scroll onRefresh={read} className="files">
        {!items && <Ghosts />}
        {items?.length === 0 && <Empty icon="trash" title="The Trash is empty" />}
        {!!items?.length && (
          <ul className="entries card">
            {items.map((i) => (
              <li key={i.trashName} className={marked.has(i.trashName) ? 'on' : undefined}>
                <button className="entry" role="checkbox" aria-checked={marked.has(i.trashName)} onClick={() => toggle(i.trashName)}>
                  <Ring on={marked.has(i.trashName)} />
                  <span className="entry-icon"><ItemIcon name={fileName(i.from)} drawing={i.isFolder ? 'folder' : kindOfName(fileName(i.from)).drawing} filled={i.isFolder} /></span>
                  <span className="row-text"><b>{fileName(i.from)}</b><small>From {pinName(parentOf(i.from))}{dayOf(i)}</small></span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {!!items?.length && <p className="footnote">Tap to mark. What you delete here is gone for good.</p>}
      </Scroll>
      {chosen.length > 0 && (
        <div className="two-ways">
          <button className="strong" onClick={() => { void putBack(chosen, as); setMarked(new Set()) }}><Icon name="putBack" size={20} />Put {chosen.length} back</button>
          <button className="harm" onClick={() => askToEmpty(chosen, chosen.length, as)}><Icon name="trash" size={20} />Delete {chosen.length}</button>
        </div>
      )}
    </>
  )
}
