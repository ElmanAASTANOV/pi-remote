import type { ReactNode } from 'react'
import { list, say } from '../../language'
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
      <aside className="info fs-details" aria-label={say('details.details')} key={e.name}>
        {!large && <Preview folder={here} entry={e} as={as} />}
        <h3>{e.name}</h3>
        <p>{isFolder ? <Inside kind={kindOf(e).name} path={joinPath(here, e.name)} as={as} /> : `${kindOf(e).name}, ${bytes(e.size)}`}</p>
        <button className="pill" onClick={() => open(e)}>{isFolder ? say('details.open') : canPeek(e) === 'picture' ? say('details.quickLook') : say('details.edit')}</button>
        <dl>
          <Fact name={say('details.changed')}>{when(e.modified)}</Fact>
          {e.kind === 'link' && <Fact name={say('details.pointsTo')}>{e.target}</Fact>}
          <Fact name={say('details.owner')}>{e.owner}</Fact>
        </dl>
        <Permissions key={`${here}/${e.name}/${e.mode}`} entry={e} path={joinPath(here, e.name)} as={as} actAs={actAs} />
      </aside>
    )
  }
  if (chosen.length > 1) {
    const folders = chosen.filter((e) => opensAs(e) === 'folder').length
    return (
      <aside className="info fs-details" aria-label={say('details.details')}>
        <div className="fs-pile">{chosen.slice(0, 3).map((e) => <EntryIcon key={e.name} entry={e} />).reverse()}</div>
        <h3>{say('details.items', { n: chosen.length })}</h3>
        <p>{list([folders && say('details.folders', { n: folders }), chosen.length > folders && say('details.inFiles', { size: files(chosen) })].filter((x) => !!x) as string[])}</p>
      </aside>
    )
  }
  const hidden = folder?.entries.filter((e) => e.name.startsWith('.')).length ?? 0
  return (
    <aside className="info fs-details" aria-label={say('details.details')}>
      <div className="fs-preview icon"><ItemIcon name={here === info.home ? '~' : fileName(here)} drawing="folder" filled={!!folder?.entries.length} /></div>
      <h3>{fileName(here) || info.host}</h3>
      {folder && <p>{say('files.items', { n: folder.entries.length })}{hidden > 0 && `, ${say('details.hidden', { hidden })}`}</p>}
      <dl>
        <Fact name={say('details.place')}>{here}</Fact>
        {folder && <Fact name={say('details.inFiles2')}>{files(folder.entries)}</Fact>}
        {disk && <Fact name={say('details.free')}>{say('details.of', { free: bytes(disk.free), size: bytes(disk.size) })}</Fact>}
      </dl>
      {disk && <div className="meter"><i style={{ width: `${(disk.used / disk.size) * 100}%` }} /></div>}
    </aside>
  )
}
