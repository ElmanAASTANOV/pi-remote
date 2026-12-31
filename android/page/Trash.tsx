/** What was deleted. A tap marks, and two buttons at the bottom bring the marked ones back or delete them for good. */
import { useEffect, useState } from 'react'
import { dates, say } from '../../src/language'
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

const DAY = dates({ day: 'numeric', month: 'short', timeZone: 'UTC' })
/** The device wrote its own time, without a zone. So only the day matters here. */
const dayOf = (i: TrashItem) => {
  const at = new Date(`${i.deleted.slice(0, 10)}T00:00:00Z`)
  return Number.isNaN(at.getTime()) ? null : DAY.format(at)
}
const sayFrom = (i: TrashItem) => {
  const [folder, day] = [pinName(parentOf(i.from)), dayOf(i)]
  return day ? say('trash.fromFolderDay', { folder, day }) : say('trash.fromFolder', { folder })
}

export function TrashPage() {
  const as = useApp((s) => s.as)
  const version = useApp((s) => s.filesVersion)
  const items = useTrash(as)
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set())
  const chosen = items?.filter((i) => marked.has(i.trashName)) ?? []
  useBack(chosen.length > 0, () => setMarked(new Set()))
  const read = () => readTrash(as).catch((e) => tell({ bad: true, text: say('trash.cantReadTrash', { message: toSshError(e).message }) }))
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` is new each time
  useEffect(() => void read(), [as, version])
  const toggle = (name: string) => {
    buzz(6)
    setMarked((old) => { const next = new Set(old); if (!next.delete(name)) next.add(name); return next })
  }
  const all = chosen.length === items?.length
  return (
    <>
      <Bar title={say('desktop.trash')} note={chosen.length ? say('trash.ofMarked', { n: chosen.length, n2: items!.length }) : items?.length ? say('files.items', { n: items.length }) : undefined}>
        {!!items?.length && <button className="text-button" onClick={() => setMarked(new Set(all ? [] : items.map((i) => i.trashName)))}>{all ? say('trash.none') : say('processes.all')}</button>}
        {!!items?.length && !chosen.length && <button className="text-button bad" onClick={() => askToEmpty(null, items.length, as)}>{say('views.empty')}</button>}
      </Bar>
      <Scroll onRefresh={read} className="files">
        {!items && <Ghosts />}
        {items?.length === 0 && <Empty icon="trash" title={say('trash.trashEmpty2')} />}
        {!!items?.length && (
          <ul className="entries card">
            {items.map((i) => (
              <li key={i.trashName} className={marked.has(i.trashName) ? 'on' : undefined}>
                <button className="entry" role="checkbox" aria-checked={marked.has(i.trashName)} onClick={() => toggle(i.trashName)}>
                  <Ring on={marked.has(i.trashName)} />
                  <span className="entry-icon"><ItemIcon name={fileName(i.from)} drawing={i.isFolder ? 'folder' : kindOfName(fileName(i.from)).drawing} filled={i.isFolder} /></span>
                  <span className="row-text"><b>{fileName(i.from)}</b><small>{sayFrom(i)}</small></span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {!!items?.length && <p className="footnote">{say('trash.tapMarkWhatDelete')}</p>}
      </Scroll>
      {chosen.length > 0 && (
        <div className="two-ways">
          <button className="strong" onClick={() => { void putBack(chosen, as); setMarked(new Set()) }}><Icon name="putBack" size={20} />{say('trash.putBack2', { n: chosen.length })}</button>
          <button className="harm" onClick={() => askToEmpty(chosen, chosen.length, as)}><Icon name="trash" size={20} />{say('trash.delete', { n: chosen.length })}</button>
        </div>
      )}
    </>
  )
}
