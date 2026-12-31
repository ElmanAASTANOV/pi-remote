import { useEffect, useRef, type HTMLAttributes, type ReactNode } from 'react'
import { say } from '../../language'
import { arrange, type Group, type Sort } from '../../arrange'
import type { Entry } from '../../backend'
import { useFilesView } from '../../filesView'
import { crumbs, joinPath, opensAs, type SortKey } from '../../files'
import { readFolder, useFolder } from '../../folders'
import { bytes, deviceTime } from '../../format'
import { kindOf } from '../../kinds'
import { press } from '../../carry'
import { useApp } from '../../store'
import { EntryIcon, Icon, ItemIcon } from '../icons'
import { Preview } from './Preview'

/** What each view needs to show the folder. The window itself decides what a click or a key does. */
export interface Shelf {
  here: string
  as: string | null
  groups: Group[]
  /** Everything an item needs to be marked, opened, dragged and dropped on. */
  props: (e: Entry) => HTMLAttributes<HTMLElement> & { 'data-name': string }
  /** The name, or the box to type a new one. */
  label: (e: Entry) => ReactNode
  /** The box for the name of a new item, and what it will be. */
  fresh: { box: ReactNode; type: 'file' | 'folder' } | null
}

const Head = ({ group }: { group: Group }) => group.name && <h4 className="fs-group">{group.name}<small>{group.entries.length}</small></h4>
const FreshIcon = ({ type }: { type: 'file' | 'folder' }) => <ItemIcon drawing={type === 'folder' ? 'folder' : 'plain'} />

export function Icons({ shelf: { groups, props, label, fresh } }: { shelf: Shelf }) {
  const size = useFilesView((s) => s.iconSize)
  return (
    <div className="fs-icons" style={{ '--icon': `${size}px` } as React.CSSProperties}>
      {fresh && <div className="fs-grid"><div className="fs-cell"><FreshIcon type={fresh.type} />{fresh.box}</div></div>}
      {groups.map((g) => (
        <section key={g.name}>
          <Head group={g} />
          <div className="fs-grid">
            {g.entries.map((e) => {
              const { className, ...rest } = props(e)
              return <div key={e.name} className={`fs-cell ${className}`} {...rest}><EntryIcon entry={e} />{label(e)}</div>
            })}
          </div>
        </section>
      ))}
    </div>
  )
}

export const COLUMNS: { key: SortKey; name: string }[] = [{ key: 'name', name: say('views.name') }, { key: 'modified', name: say('views.changed') }, { key: 'size', name: say('views.size') }, { key: 'kind', name: say('views.kind') }]

export function ListHead({ sort, setSort }: { sort: Sort; setSort: (sort: Sort) => void }) {
  return (
    <div className="fs-head">
      {COLUMNS.map(({ key, name }) => (
        <button key={key} type="button" aria-label={say('views.sortBy', { name })} className={sort.key === key ? 'on' : undefined} onClick={() => setSort({ key, down: sort.key === key ? !sort.down : key === 'modified' || key === 'size' })}>
          {name}{sort.key === key && <i className={sort.down ? 'down' : undefined}><Icon name="chevron" size={11} /></i>}
        </button>
      ))}
    </div>
  )
}

export function List({ shelf: { groups, props, label, fresh } }: { shelf: Shelf }) {
  const clock = useApp((s) => s.info!.clock)
  return (
    <div className="fs-list">
      {fresh && <div className="fs-row"><FreshIcon type={fresh.type} />{fresh.box}</div>}
      {groups.map((g) => (
        <section key={g.name}>
          <Head group={g} />
          {g.entries.map((e) => {
            const { className, ...rest } = props(e)
            return (
              <div key={e.name} className={`fs-row ${className}`} {...rest}>
                <EntryIcon entry={e} />{label(e)}
                <span>{deviceTime(e.modified, clock, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                <span>{opensAs(e) === 'folder' ? '–' : bytes(e.size)}</span>
                <span>{kindOf(e).name}</span>
              </div>
            )
          })}
        </section>
      ))}
    </div>
  )
}

/** A folder beside the one you are in: one of those above it, or the marked one inside. */
function Side({ path, as, sort, lit, pick, open }: { path: string; as: string | null; sort: Sort; lit: string | null; pick: (e: Entry) => void; open: (e: Entry) => void }) {
  const folder = useFolder(as, path)
  const hidden = useFilesView((s) => s.hidden)
  const foldersFirst = useFilesView((s) => s.foldersFirst)
  const version = useApp((s) => s.filesVersion)
  useEffect(() => {
    // A short rest, so that the arrow keys don't ask for each folder on their way.
    const timer = setTimeout(() => void readFolder(as, path).catch(() => {}), 150)
    return () => clearTimeout(timer)
  }, [as, path, version])
  const entries = arrange((folder?.entries ?? []).filter((e) => hidden || !e.name.startsWith('.') || e.name === lit), sort, 'none', foldersFirst, 0, 0)[0]!.entries
  return (
    <div className="fs-col list" data-drop={path} data-as={as ?? undefined} data-opens="">
      {entries.map((e) => {
        const isFolder = opensAs(e) === 'folder'
        return (
          <div key={e.name} className={`fs-row${e.name === lit ? ' lit' : ''}${e.name.startsWith('.') ? ' faint' : ''}`} title={e.name}
            data-drop={isFolder && e.usable ? joinPath(path, e.name) : undefined} data-as={as ?? undefined} data-opens={isFolder ? '' : undefined}
            onPointerDown={(ev) => press(ev, () => (e.usable ? { folder: path, entries: [e], as } : null))} onClick={() => pick(e)} onDoubleClick={() => open(e)}>
            <EntryIcon entry={e} /><span className="name">{e.name}</span>{isFolder && <Icon name="chevron" size={12} />}
          </div>
        )
      })}
      {!folder && <span className="spinner" />}
      {folder && !entries.length && <p>{say('views.empty')}</p>}
    </div>
  )
}

/** One column for each folder on the way down. `root` is where the way starts, such as the home folder or a disk. */
export function Columns({ shelf: { here, as, groups, props, label, fresh }, root, sort, inside, go, open }: {
  shelf: Shelf; root: string; sort: Sort; inside: string | null; go: (path: string, mark?: string) => void; open: (folder: string, e: Entry) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const above = crumbs(here).map((c) => c.path).filter((p) => p !== here && (root === '/' || p === root || p.startsWith(`${root}/`)))
  useEffect(() => {
    box.current!.scrollTo({ left: box.current!.scrollWidth, behavior: 'smooth' })
  }, [here, inside])
  return (
    <div className="fs-columns" ref={box}>
      {above.map((path, i) => {
        const next = above[i + 1] ?? here
        return <Side key={path} path={path} as={as} sort={sort} lit={next.slice(next.lastIndexOf('/') + 1)} pick={(e) => go(path, e.name)} open={(e) => open(path, e)} />
      })}
      <div className="fs-col list now" data-drop={here} data-as={as ?? undefined}>
        {fresh && <div className="fs-row"><FreshIcon type={fresh.type} />{fresh.box}</div>}
        {groups.map((g) => (
          <section key={g.name}>
            <Head group={g} />
            {g.entries.map((e) => {
              const { className, ...rest } = props(e)
              return <div key={e.name} className={`fs-row ${className}`} {...rest}><EntryIcon entry={e} />{label(e)}{opensAs(e) === 'folder' && <Icon name="chevron" size={12} />}</div>
            })}
          </section>
        ))}
      </div>
      {inside && <Side key={inside} path={inside} as={as} sort={sort} lit={null} pick={(e) => go(inside, e.name)} open={(e) => open(inside, e)} />}
    </div>
  )
}

/** One item large, and all of them in a strip below. */
export function Gallery({ shelf: { here, as, groups, props, label, fresh }, shown, open }: { shelf: Shelf; shown: Entry | null; open: (e: Entry) => void }) {
  return (
    <div className="fs-gallery">
      <div className="fs-stage" onDoubleClick={() => shown && open(shown)}>
        {shown && <Preview key={shown.name} folder={here} entry={shown} as={as} />}
        {shown && <h3>{shown.name}</h3>}
      </div>
      <div className="fs-strip">
        {fresh && <div className="fs-cell"><FreshIcon type={fresh.type} />{fresh.box}</div>}
        {groups.flatMap((g) => g.entries).map((e) => {
          const { className, ...rest } = props(e)
          return <div key={e.name} className={`fs-cell ${className}${e === shown ? ' shown' : ''}`} {...rest}><EntryIcon entry={e} />{label(e)}</div>
        })}
      </div>
    </div>
  )
}
