import type { ReactNode } from 'react'
import type { Entry, Folder } from '../../backend'
import { joinPath, mountOf, opensAs } from '../../files'
import { bytes, deviceTime } from '../../format'
import { kindOf } from '../../kinds'
import { canPeek } from '../../preview'
import { fileName, useApp } from '../../store'
import { EntryIcon, ItemIcon } from '../icons'
import { Permissions } from '../Permissions'
import { Inside, Preview } from './Preview'

const Fact = ({ name, children }: { name: string; children: ReactNode }) => <div><dt>{name}</dt><dd>{children}</dd></div>

/** The panel on the right: what the marked item is, or the folder itself if nothing is marked. It keeps its place, so the list never jumps. */
export function Details({ here, folder, chosen, as, actAs, open, large }: { /** The gallery shows the item already. */ large: boolean; here: string; folder: Folder | null; chosen: Entry[]; as: string | null; actAs: (who: string) => void; open: (e: Entry) => void }) {
  const info = useApp((s) => s.info!)
  const disk = info.volumes.find((v) => v.mount === mountOf(here, info.volumes.map((x) => x.mount)))
  const when = (at: number) => deviceTime(at, info.clock, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  const files = (all: Entry[]) => bytes(all.reduce((sum, e) => sum + (opensAs(e) === 'folder' ? 0 : e.size), 0))

  if (chosen.length === 1) {
    const e = chosen[0]!
    const isFolder = opensAs(e) === 'folder'
    return (
      <aside className="info fs-details" aria-label="Details" key={e.name}>
        {!large && <Preview folder={here} entry={e} as={as} />}
        <h3>{e.name}</h3>
        <p>{kindOf(e).name}{isFolder ? <Inside path={joinPath(here, e.name)} as={as} /> : `, ${bytes(e.size)}`}</p>
        <button className="pill" onClick={() => open(e)}>{isFolder ? 'Open' : canPeek(e) === 'picture' ? 'Quick look' : 'Edit'}</button>
        <dl>
          <Fact name="Changed">{when(e.modified)}</Fact>
          {e.kind === 'link' && <Fact name="Points to">{e.target}</Fact>}
          <Fact name="Owner">{e.owner}</Fact>
        </dl>
        <Permissions key={`${here}/${e.name}/${e.mode}`} entry={e} path={joinPath(here, e.name)} as={as} actAs={actAs} />
      </aside>
    )
  }
  if (chosen.length > 1) {
    const folders = chosen.filter((e) => opensAs(e) === 'folder').length
    return (
      <aside className="info fs-details" aria-label="Details">
        <div className="fs-pile">{chosen.slice(0, 3).map((e) => <EntryIcon key={e.name} entry={e} />).reverse()}</div>
        <h3>{chosen.length} items</h3>
        <p>{[folders && `${folders} ${folders === 1 ? 'folder' : 'folders'}`, chosen.length > folders && `${files(chosen)} in files`].filter(Boolean).join(' and ')}</p>
      </aside>
    )
  }
  const hidden = folder?.entries.filter((e) => e.name.startsWith('.')).length ?? 0
  return (
    <aside className="info fs-details" aria-label="Details">
      <div className="fs-preview icon"><ItemIcon name={here === info.home ? '~' : fileName(here)} drawing="folder" filled={!!folder?.entries.length} /></div>
      <h3>{fileName(here) || info.host}</h3>
      {folder && <p>{folder.entries.length} {folder.entries.length === 1 ? 'item' : 'items'}{hidden > 0 && `, ${hidden} hidden`}</p>}
      <dl>
        <Fact name="Place">{here}</Fact>
        {folder && <Fact name="In files">{files(folder.entries)}</Fact>}
        {disk && <Fact name="Free">{bytes(disk.free)} of {bytes(disk.size)}</Fact>}
      </dl>
      {disk && <div className="meter"><i style={{ width: `${(disk.used / disk.size) * 100}%` }} /></div>}
    </aside>
  )
}
