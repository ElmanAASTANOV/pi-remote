import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { LOCALE, say } from '../language'
import { askToEmpty, putBack } from '../actions'
import { toSshError } from '../backend'
import { howFrom, NOTHING, parentOf, pick, type Picked } from '../files'
import { readTrash, useTrash } from '../folders'
import { fileName, showMenu, useApp } from '../store'
import { Icon } from './icons'
import { plainKey } from '../system'

/** Says the device's own time as it is, without turning it into this Mac's. */
const when = (text: string) => {
  const at = Date.parse(`${text}Z`)
  return Number.isNaN(at) ? '' : new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(at)
}

export function Trash({ as, active }: { as: string | null; active: boolean }) {
  const version = useApp((s) => s.filesVersion)
  const items = useTrash(as)
  const [problem, setProblem] = useState<string | null>(null)
  const [picked, setPicked] = useState<Picked>(NOTHING)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let current = true
    readTrash(as).then(
      () => current && setProblem(null),
      (e) => current && setProblem(say('trash.cantReadTrash', { message: toSshError(e).message })),
    )
    return () => void (current = false)
  }, [as, version])
  useEffect(() => {
    if (active) list.current?.focus()
  }, [active])

  const order = items?.map((i) => i.trashName) ?? []
  const chosen = items?.filter((i) => picked.names.has(i.trashName)) ?? []

  function onKey(e: KeyboardEvent) {
    const move = (by: number) => {
      const at = picked.at === null ? -1 : order.indexOf(picked.at)
      const next = order[Math.max(0, Math.min(at + by, order.length - 1))]
      if (next) setPicked(pick(order, picked, next, e.shiftKey ? 'range' : 'one'))
    }
    if (e.key === 'ArrowDown') move(1)
    else if (e.key === 'ArrowUp') move(-1)
    else if (plainKey(e) === 'cmd+a') setPicked({ names: new Set(order), from: null, at: null })
    else if (plainKey(e) === 'cmd+Backspace') chosen.length && void putBack(chosen, as) // as in Finder
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <>
      <div className="trash-bar">
        <button disabled={!chosen.length} onClick={() => void putBack(chosen, as)}><Icon name="putBack" size={15} /> {say('trash.putBack')}</button>
        <button disabled={!chosen.length} onClick={() => askToEmpty(chosen, chosen.length, as)}>{say('trash.deleteGood')}</button>
        <button className="end" disabled={!items?.length} onClick={() => askToEmpty(null, items!.length, as)}>{say('trash.emptyTrash')}</button>
      </div>
      {problem && <p className="problem strip" role="alert">{problem}</p>}
      <div className="list" role="listbox" aria-multiselectable aria-label={say('trash.itemsTrash')} tabIndex={0} ref={list} onKeyDown={onKey} onClick={() => setPicked(NOTHING)}>
        {items?.map((i) => (
          <div key={i.trashName} role="option" aria-selected={picked.names.has(i.trashName)} className="entry trashed"
            onClick={(e) => { e.stopPropagation(); setPicked(pick(order, picked, i.trashName, howFrom(e))) }}
            onContextMenu={(e) => {
              const all = picked.names.has(i.trashName) ? chosen : [i]
              if (all.length < 2) setPicked(pick(order, NOTHING, i.trashName, 'one'))
              showMenu(e, [{ label: say('trash.putBack'), run: () => void putBack(all, as) }, null, { label: say('trash.deleteGood'), run: () => askToEmpty(all, all.length, as) }])
            }}>
            <Icon name={i.isFolder ? 'folder' : 'file'} />
            <span className="name">{fileName(i.from)}</span>
            <span title={i.from}>{say('trash.from', { from: parentOf(i.from) })}</span>
            <span>{when(i.deleted)}</span>
          </div>
        ))}
        {!items && !problem && <div className="reading"><span className="spinner" /> {say('trash.readingTrash')}</div>}
        {items?.length === 0 && <p className="empty">{say('trash.trashEmpty')}</p>}
      </div>
    </>
  )
}
