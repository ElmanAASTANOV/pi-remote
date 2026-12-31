import { useEffect, useMemo } from 'react'
import { say } from '../../src/language'
import { bytes } from '../../src/format'
import type { Volume } from '../../src/probe/read'
import type { Space } from '../../src/probe/space'
import { measure, useSpace } from '../../src/space'
import { readableTreemap } from '../../src/treemap'
import { Icon } from '../../src/ui/icons'
import { goTo } from './Disks'
import { Group, Row, Spinner } from './parts'

/** What fills the system, once somebody counted it. */
export function WhatFills({ volume: v }: { volume: Volume }) {
  const measured = useSpace((s) => s[v.mount])
  useEffect(() => { if (!useSpace.getState()[v.mount]) void measure(v.mount, v.used) }, [v.mount])
  if (measured?.busy) return <Spinner text={say('storage.countingAllFiles')} />
  return measured?.space?.folders.length ? <FolderMap space={measured.space} used={v.used} /> : null
}

const [WIDE, HIGH] = [360, 330]
const last = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** The folders that take up the most, each tile as large as its folder. Those too small to tap follow as a list. */
function FolderMap({ space, used }: { space: Space; used: number }) {
  const { tiles, small } = useMemo(() => {
    const rest = Math.max(0, used - space.folders.reduce((sum, f) => sum + f.bytes, 0))
    const together = (few: Space['folders']) => ({ path: '', bytes: rest + few.reduce((sum, f) => sum + f.bytes, 0), kind: 'rest' as const })
    const wide = (path: string) => Math.min(124, Math.max(84, (path ? last(path) : say('storage.smaller')).length * 9 + 24))
    return readableTreemap(space.folders, (f) => f.bytes, together, WIDE, HIGH, (t) => t.width >= wide(t.item.path) && t.height >= 58)
  }, [space, used])
  return (
    <Group title={say('storage.largestFolders')} note={say('storage.tapOneOpen')}>
      <div className="map" style={{ aspectRatio: `${WIDE} / ${HIGH}` }}>
        {tiles.map(({ item: f, x, y, width, height }) => {
          const place = { left: `${(x / WIDE) * 100}%`, top: `${(y / HIGH) * 100}%`, width: `${(width / WIDE) * 100}%`, height: `${(height / HIGH) * 100}%` }
          const words = <span><b>{f.path ? last(f.path) : say('storage.smaller')}</b>{bytes(f.bytes)}</span>
          return f.path ? <button key={f.path} className={`share-${f.kind}`} style={place} aria-label={`${f.path}, ${bytes(f.bytes)}`} onClick={() => goTo(f.path)}>{words}</button> : <div key="rest" className="share-rest" style={place}>{words}</div>
        })}
      </div>
      {small.length > 0 && <div className="card list after-map">{small.slice(0, 12).map((f) => <Row key={f.path} lead={<span className={`row-sign share-${f.kind}`}><Icon name="folder" size={20} /></span>} title={last(f.path)} note={f.path} end={<b>{bytes(f.bytes)}</b>} onClick={() => goTo(f.path)} />)}</div>}
    </Group>
  )
}
