/** How the files of a folder look: as a list, as icons, or one large with the others in a strip below. */
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { say } from '../../src/language'
import type { GroupKey, Group as Files } from '../../src/arrange'
import type { Entry } from '../../src/backend'
import { opensAs, type SortKey } from '../../src/files'
import { useFilesView, type View } from '../../src/filesView'
import { bytes, deviceTime } from '../../src/format'
import { canPeek, usePeek } from '../../src/preview'
import { useApp } from '../../src/store'
import { EntryIcon, Icon } from '../../src/ui/icons'
import { Chips, IconButton, Segments, Sheet, SwitchRow, usePress } from './parts'
import { useThumb } from './thumbs'

// The phone starts with a list. It shows more names than icons do.
if (!localStorage.getItem('filesView')) useFilesView.setState({ view: 'list', iconSize: 84 })

const day = (e: Entry) => {
  const { info } = useApp.getState()
  return info ? deviceTime(e.modified, info.clock, { day: 'numeric', month: 'short', year: 'numeric' }) : ''
}
export const noteOf = (e: Entry) => [opensAs(e) === 'folder' ? null : bytes(e.size), day(e)].filter(Boolean).join(', ')

export const Ghosts = () => <ul className="ghosts" aria-label={say('fileItems.readingFolder')}>{[62, 44, 71, 38, 55, 66].map((w) => <li key={w}><i /><span style={{ width: `${w}%` }} /></li>)}</ul>
export const Ring = ({ on }: { on: boolean }) => <span className={on ? 'ring-mark on' : 'ring-mark'}>{on && <Icon name="check" size={16} />}</span>

/** The sign of a file, or its picture if it is one. */
export function Thumb({ folder, entry, as }: { folder: string; entry: Entry; as: string | null }) {
  const { box, url } = useThumb(folder, entry, as)
  return <span className="entry-icon" ref={box}>{url ? <img className="thumb-picture" src={url} alt="" draggable={false} decoding="async" /> : <EntryIcon entry={entry} />}</span>
}

export interface Shelf {
  path: string
  as: string | null
  groups: Files[]
  waiting: ReadonlySet<string>
  /** Null while nothing gets marked. */
  marked: ReadonlySet<string> | null
  tap: (e: Entry) => void
  long: (e: Entry) => void
  more: (e: Entry) => void
}

/** Draws the first ones, and more as you come near the end. */
function useMore(total: number) {
  const [most, setMost] = useState(90)
  const end = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (most >= total) return
    const eye = new IntersectionObserver(([now]) => now!.isIntersecting && setMost((n) => n + 120), { rootMargin: '1200px' })
    eye.observe(end.current!)
    return () => eye.disconnect()
  }, [most, total])
  return { most, end: most < total && <span ref={end} className="files-end" /> }
}

export function Items({ shelf, icons }: { shelf: Shelf; icons: boolean }) {
  const { groups, marked } = shelf
  const { most, end } = useMore(groups.reduce((sum, g) => sum + g.entries.length, 0))
  const size = useFilesView((s) => s.iconSize)
  let left = most
  return (
    <div className={icons ? 'as-icons' : 'as-list'} style={icons ? ({ '--icon': `${size}px` } as CSSProperties) : undefined}>
      {groups.map((g) => {
        const some = g.entries.slice(0, Math.max(0, left))
        left -= g.entries.length
        return some.length > 0 && (
          <section key={g.name}>
            {g.name && <h2 className="files-group">{g.name}</h2>}
            <ul className={icons ? 'entries grid' : 'entries card'} role={marked ? 'listbox' : undefined} aria-multiselectable={marked ? true : undefined}>
              {some.map((e) => <Item key={e.name} e={e} shelf={shelf} />)}
            </ul>
          </section>
        )
      })}
      {end}
    </div>
  )
}

function Item({ e, shelf: { path, as, marked, waiting, tap, long, more } }: { e: Entry; shelf: Shelf }) {
  const press = usePress(() => tap(e), () => long(e))
  const on = marked?.has(e.name) ?? false
  return (
    <li className={`${on ? 'on' : ''}${waiting.has(e.name) ? ' waits' : ''}${e.name.startsWith('.') ? ' faint' : ''}`}>
      <button className="entry" {...press} role={marked ? 'option' : undefined} aria-selected={marked ? on : undefined}>
        {marked && <Ring on={on} />}
        <Thumb folder={path} entry={e} as={as} />
        <span className="row-text"><b>{e.name}</b><small>{noteOf(e)}</small></span>
      </button>
      {!marked && <IconButton icon="dots" label={say('store.moreFor', { name: e.name })} onClick={() => more(e)} />}
    </li>
  )
}

// ---- the gallery

/** One file large. Swipe for the next one, or tap one in the strip below. Only the one in the middle is fetched. */
export function Gallery({ path, as, groups, tap, more }: Shelf) {
  const all = groups.flatMap((g) => g.entries)
  const [at, setAt] = useState(0)
  const here = Math.min(at, all.length - 1)
  const stage = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(rest.current), [])
  useEffect(() => {
    const e = strip.current?.children[here] as HTMLElement | undefined
    if (e) strip.current!.scrollTo({ left: e.offsetLeft - (strip.current!.clientWidth - e.clientWidth) / 2, behavior: 'smooth' })
  }, [here])
  const settle = () => {
    clearTimeout(rest.current)
    rest.current = setTimeout(() => stage.current && setAt(Math.round(stage.current.scrollLeft / Math.max(1, stage.current.clientWidth))), 90)
  }
  const e = all[here]
  if (!e) return null
  const near = (i: number) => Math.abs(i - here) < 2
  return (
    <div className="gallery">
      <div className="gallery-stage" ref={stage} onScroll={settle}>
        {all.map((x, i) => <button key={x.name} aria-label={say('localNames.open', { name: x.name })} tabIndex={i === here ? 0 : -1} onClick={() => tap(x)}>{near(i) && <Large folder={path} entry={x} as={as} fetch={i === here} />}</button>)}
      </div>
      <div className="gallery-name"><span className="row-text"><b>{e.name}</b><small>{say('fileItems.of', { here: here + 1, n: all.length, noteOf: noteOf(e) })}</small></span><IconButton icon="dots" label={say('store.moreFor', { name: e.name })} onClick={() => more(e)} /></div>
      <div className="gallery-strip" ref={strip}>
        {all.map((x, i) => (
          <button key={x.name} aria-label={x.name} aria-current={i === here ? 'true' : undefined} onClick={() => stage.current!.scrollTo({ left: i * stage.current!.clientWidth, behavior: Math.abs(i - here) < 4 ? 'smooth' : 'instant' })}>
            <Thumb folder={path} entry={x} as={as} />
          </button>
        ))}
      </div>
    </div>
  )
}

function Large({ folder, entry, as, fetch }: { folder: string; entry: Entry; as: string | null; fetch: boolean }) {
  const peek = usePeek(folder, fetch ? entry : null, as)
  const [broken, setBroken] = useState(false)
  if (peek.is === 'picture' && !broken) return <img src={peek.url} alt="" draggable={false} decoding="async" onError={() => setBroken(true)} />
  if (peek.is === 'text') return <pre>{peek.text.slice(0, 2400)}</pre>
  return <><Thumb folder={folder} entry={entry} as={as} />{peek.is === 'loading' && canPeek(entry) === 'picture' && <i className="spinner" />}</>
}

// ---- how to show them

const VIEWS: { value: View; name: string }[] = [{ value: 'list', name: say('processes.list') }, { value: 'icons', name: say('bar.icons') }, { value: 'gallery', name: say('bar.gallery') }]
const SORTS: { value: SortKey; name: string }[] = [{ value: 'name', name: say('bluetooth.name') }, { value: 'modified', name: say('fileItems.date') }, { value: 'size', name: say('files.size') }, { value: 'kind', name: say('files.kind') }]
const GROUPS: { value: GroupKey; name: string }[] = [{ value: 'none', name: say('fileDetails.nothing') }, { value: 'modified', name: say('fileItems.date') }, { value: 'kind', name: say('files.kind') }, { value: 'size', name: say('files.size') }]
const [LEAST, MOST] = [56, 148]

export function ViewSheet({ onClose }: { onClose: () => void }) {
  const { view, sort, group, foldersFirst, hidden, iconSize } = useFilesView()
  return (
    <Sheet label={say('fileItems.showAs')} onClose={onClose}>
      <div className="sheet-form view-form">
        <h2>{say('fileItems.showAs')}</h2>
        <Segments label={say('fileItems.showAs')} value={view === 'columns' ? 'list' : view} options={VIEWS} onChange={(to) => useFilesView.setState({ view: to })} />
        {view === 'icons' && (
          <label className="slide"><Icon name="icons" size={16} /><input type="range" min={LEAST} max={MOST} step={4} value={iconSize} aria-label={say('fileItems.iconSize')} style={{ ['--part' as string]: `${((iconSize - LEAST) / (MOST - LEAST)) * 100}%` }} onChange={(e) => useFilesView.setState({ iconSize: Number(e.target.value) })} /><Icon name="icons" size={24} /></label>
        )}
        <div><p className="label">{say('files.sortBy')}</p>
          <div className={sort.down ? 'sort-chips down' : 'sort-chips'}><Chips label={say('files.sortBy')} value={sort.key} options={SORTS.map((s) => (s.value === sort.key ? { ...s, icon: 'up' as const } : s))}
            onChange={(key) => useFilesView.setState({ sort: { key, down: key === sort.key ? !sort.down : key === 'modified' || key === 'size' } })} /></div>
        </div>
        <div><p className="label">{say('files.groupBy')}</p><Chips label={say('files.groupBy')} value={group} options={GROUPS} onChange={(to) => useFilesView.setState({ group: to })} /></div>
        <div className="card list">
          <SwitchRow title={say('files.foldersFirst')} on={foldersFirst} onChange={(on) => useFilesView.setState({ foldersFirst: on })} />
          <SwitchRow title={say('desktopItems.showHiddenFiles')} on={hidden} onChange={(on) => useFilesView.setState({ hidden: on })} />
        </div>
      </div>
    </Sheet>
  )
}
