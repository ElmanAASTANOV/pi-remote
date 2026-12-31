import { useEffect, useMemo, useState } from 'react'
import { say } from '../../language'
import { toSshError } from '../../backend'
import { mounted } from '../../disks'
import { joinPath, opensAs, parentOf, sortEntries } from '../../files'
import { readFolder, useFolder } from '../../folders'
import { fileName, useApp } from '../../store'
import { Icon } from '../icons'

/** Chooses a folder of the device. The one that is open is the one that counts. */
export function FolderBox({ folder, set }: { folder: string; set: (folder: string) => void }) {
  const info = useApp((s) => s.info!)
  const places = [...mounted(info).map((m) => ({ name: m.name, path: m.volume.mount, icon: m.icon })), { name: say('shares.myFolder'), path: info.home, icon: 'folder' as const }].filter((p): p is typeof p & { path: string } => !!p.path)
  const now = useFolder(null, folder || null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (!folder) return
    let over = false
    setProblem(null)
    readFolder(null, folder).catch((e) => !over && setProblem(toSshError(e).message))
    return () => { over = true }
  }, [folder])
  const inside = useMemo(() => sortEntries((now?.entries ?? []).filter((e) => opensAs(e) === 'folder' && e.usable && !e.name.startsWith('.')), 'name', false), [now])
  const top = !folder || places.some((p) => p.path === folder) || parentOf(folder) === '/'
  return (
    <div className="fb">
      <div className="fb-places">{places.map((p) => <button key={p.path} type="button" className="pill" aria-pressed={folder === p.path || folder.startsWith(`${p.path}/`)} onClick={() => set(p.path)}><Icon name={p.icon} size={14} /> {p.name}</button>)}</div>
      {folder && (
        <div className="fb-list">
          <header><button type="button" className="round" aria-label={say('pick.folderAbove')} disabled={top} onClick={() => set(parentOf(folder))}><Icon name="up" size={14} /></button><b>{folder}</b></header>
          {problem ? <p className="fb-none">{problem}</p> : !now ? <p className="fb-none"><span className="spinner" /></p> : !inside.length ? <p className="fb-none">{say('shares.noFoldersInside')}</p>
            : <ul>{inside.map((e) => <li key={e.name}><button type="button" onClick={() => set(joinPath(folder, e.name))}><Icon name="folder" size={15} /><span>{fileName(e.name)}</span><Icon name="chevron" size={10} /></button></li>)}</ul>}
        </div>
      )}
    </div>
  )
}
