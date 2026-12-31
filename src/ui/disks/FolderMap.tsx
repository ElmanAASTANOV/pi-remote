import { useEffect, useMemo } from 'react'
import { say } from '../../language'
import { bytes } from '../../format'
import type { Volume } from '../../probe/read'
import type { Space } from '../../probe/space'
import { measure, useSpace } from '../../space'
import { openApp } from '../../store'
import { useTextSize } from '../../textSize'
import { readableTreemap } from '../../treemap'
import { Icon } from '../icons'

/** What fills the system, once somebody counted it. */
export function WhatFills({ volume: v }: { volume: Volume }) {
  const measured = useSpace((s) => s[v.mount])
  useEffect(() => {
    if (!useSpace.getState()[v.mount]) void measure(v.mount, v.used)
  }, [v.mount])
  if (measured?.busy) return <div className="reading"><span className="spinner" /> {say('storage.countingAllFilesShow')}</div>
  return measured?.space?.folders.length ? <FolderMap space={measured.space} used={v.used} /> : null
}

const [WIDE, HIGH] = [600, 280]
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** A map of the folders that take up the most, each tile as large as its folder. Those too small for a tile follow as a list. */
function FolderMap({ space, used }: { space: Space; used: number }) {
  const { scale } = useTextSize()
  const { tiles, small, rest } = useMemo(() => {
    const rest = Math.max(0, used - space.folders.reduce((sum, f) => sum + f.bytes, 0))
    const together = (small: Space['folders']) => ({ path: '', bytes: rest + small.reduce((sum, f) => sum + f.bytes, 0), kind: 'rest' as const })
    // A name takes about 8 points for each letter. Long ones may lose their end.
    const wide = (path: string) => Math.min(130, Math.max(78, (path ? nameOf(path) : say('storage.smallerOnes')).length * 8 + 24))
    return { ...readableTreemap(space.folders, (f) => f.bytes, together, WIDE, HIGH, (t) => t.width >= wide(t.item.path) * scale && t.height >= 50 * scale), rest }
  }, [space, used, scale])
  const most = small[0]?.bytes ?? 1
  return (
    <>
      <h3 className="over">{say('storage.whatFillsUse', { used: bytes(used) })} <small>{say('storage.clickFolderOpen')}</small></h3>
      <div className="folder-map" style={{ aspectRatio: `${WIDE} / ${HIGH}` }}>
        {tiles.map(({ item: f, x, y, width, height }) => {
          const place = { left: `${(x / WIDE) * 100}%`, top: `${(y / HIGH) * 100}%`, width: `${(width / WIDE) * 100}%`, height: `${(height / HIGH) * 100}%` }
          const roomy = height > 74 * scale && width > 110 * scale
          const words = <><b>{f.path ? nameOf(f.path) : say('storage.smallerOnes')}</b><span>{bytes(f.bytes)}</span>{roomy && <small>{f.path || (small.length > 0 && say('storage.listedBelow'))}</small>}</>
          return f.path
            ? <button key={f.path} className={`tile-place share-${f.kind}`} style={place} title={`${f.path}, ${bytes(f.bytes)}`} aria-label={`${f.path}, ${bytes(f.bytes)}`} onClick={() => openApp('files', true, f.path)}><span>{words}</span></button>
            : <div key="rest" className="tile-place share-rest" style={place} title={say('storage.allSmallerFolders', { bytes: bytes(f.bytes) })}><span>{words}</span></div>
        })}
      </div>
      {small.length > 0 && (
        <ul className="group small-folders" aria-label={say('storage.smallerFolders')}>
          {small.map((f) => (
            <li key={f.path}>
              <button className={`share-${f.kind}`} title={say('storage.openFiles2', { path: f.path })} onClick={() => openApp('files', true, f.path)}>
                <i><Icon name="folder" size={16} /></i>
                <span><b>{nameOf(f.path)}</b><small>{f.path}</small></span>
                <em><u style={{ width: `${Math.max(2, (f.bytes / most) * 100)}%` }} /></em>
                <strong>{bytes(f.bytes)}</strong>
              </button>
            </li>
          ))}
          {rest > most * 0.02 && <li className="rest"><span>{say('storage.filesOutsideTheseFolders')}</span><strong>{bytes(rest)}</strong></li>}
        </ul>
      )}
    </>
  )
}
