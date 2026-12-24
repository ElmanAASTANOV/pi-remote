import { useEffect, useMemo } from 'react'
import { bytes, percent } from '../../format'
import type { DeviceInfo, Disk, Volume } from '../../probe/read'
import type { Space } from '../../probe/space'
import { measure, useSpace, type Measured } from '../../space'
import { openApp } from '../../store'
import { openMonitor } from '../../monitor'
import { useTextSize } from '../../textSize'
import { treemap } from '../../treemap'
import { isCard, Medium, partOf } from '../Medium'
import { Page } from './parts'
import { PhysicalDisk, placeName } from './PhysicalDisk'


export function StoragePage({ info }: { info: DeviceInfo }) {
  const { volumes, disks } = info
  const main = volumes.find((v) => v.mount === '/') ?? volumes[0]
  const others = volumes.filter((v) => v !== main)
  const disk = main && disks.find((d) => main.source.startsWith(`/dev/${d.name}`))
  const measured = useSpace((s) => (main ? s[main.mount] : undefined))
  useEffect(() => {
    if (main && !useSpace.getState()[main.mount]) void measure(main.mount, main.used)
  }, [main?.mount])

  return (
    <Page icon="storage" tint="amber" title="Storage" about={main ? `${bytes(main.free)} free of ${bytes(main.size)}` : 'The disks of this device'}
      actions={<button className="pill" onClick={() => openMonitor('storage')}>Show activity</button>}>
      {main && <MainDisk volume={main} disk={disk} measured={measured} />}
      {main && measured?.space && measured.space.folders.length > 0 && <FolderMap space={measured.space} used={main.used} />}
      {others.length > 0 && (
        <>
          <h3 className="over">Other places</h3>
          <div className="cards-wide">
            {others.map((v) => (
              <button className="net-card volume-card" key={v.mount} title={`Open ${v.mount} in Files`} onClick={() => openApp('files', true, v.mount)}>
                <Medium small card={isCard(v.source)} part={partOf(v)} />
                <span><h3>{placeName(v.mount)}</h3><small>{v.mount}</small><b>{bytes(v.free)}</b><small>free of {bytes(v.size)}, {percent(partOf(v) * 100)} in use</small></span>
              </button>
            ))}
          </div>
        </>
      )}
      {disks.length > 0 && (
        <>
          <h3 className="over">Physical disks <small>What is plugged in, and how it is divided</small></h3>
          {disks.map((d) => <PhysicalDisk key={d.name} disk={d} volumes={volumes} />)}
        </>
      )}
    </Page>
  )
}

function MainDisk({ volume: v, disk, measured }: { volume: Volume; disk: Disk | undefined; measured: Measured | undefined }) {
  const part = partOf(v)
  const shares = measured?.space?.shares ?? []
  const full = part >= 0.9
  return (
    <section className="disk-hero">
      <Medium card={disk ? isCard(disk.name) : isCard(v.source)} part={part} shares={shares} size={disk?.size ?? v.size} />
      <div className="disk-facts">
        <p className="big"><b>{bytes(v.free)}</b><span>free</span></p>
        <p>{disk?.label ?? 'System disk'} of {bytes(disk?.size ?? v.size)}, {percent(part * 100)} in use{full && <em> Almost full. A full disk can stop programs from working.</em>}</p>
        <ul className="share-list">
          {shares.map((s) => <li key={s.id} title={s.about}><i className={`share-${s.id}`} /><span>{s.name}</span><b>{bytes(s.bytes)}</b></li>)}
          {!shares.length && <li><i className="share-used" /><span>In use</span><b>{bytes(v.used)}</b></li>}
          <li><i className="share-free" /><span>Free</span><b>{bytes(v.free)}</b></li>
        </ul>
        <div className="measure">
          {measured?.busy ? <><span className="spinner" /> Counting all files, to show what takes up the space…</>
            : measured?.problem ? <>Not counted. {measured.problem} <button className="link" onClick={() => void measure(v.mount, v.used)}>Try again</button></>
              : measured?.partial ? <>Files of other users count as Other. <button className="link" onClick={() => void measure(v.mount, v.used, true)}>Count them too</button></>
                : <button className="link" onClick={() => void measure(v.mount, v.used)}>Count again</button>}
        </div>
      </div>
    </section>
  )
}

const [WIDE, HIGH] = [600, 280]
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** A map of the folders that take up the most. Each tile is as large as its folder. */
function FolderMap({ space, used }: { space: Space; used: number }) {
  const rest = Math.max(0, used - space.folders.reduce((sum, f) => sum + f.bytes, 0))
  const tiles = useMemo(() => treemap([...space.folders, { path: '', bytes: rest, kind: 'rest' as const }], (f) => f.bytes, WIDE, HIGH), [space, rest])
  const { scale } = useTextSize()
  return (
    <>
      <h3 className="over">What is where <small>Click a tile to open the folder</small></h3>
      <div className="folder-map" style={{ aspectRatio: `${WIDE} / ${HIGH}` }}>
        {tiles.map(({ item: f, x, y, width, height }) => {
          const place = { left: `${(x / WIDE) * 100}%`, top: `${(y / HIGH) * 100}%`, width: `${(width / WIDE) * 100}%`, height: `${(height / HIGH) * 100}%` }
          const room = width > 62 * scale && height > 34 * scale
          const words = room && <><b>{f.path ? nameOf(f.path) : 'Smaller ones'}</b><span>{bytes(f.bytes)}</span>{height > 74 * scale && width > 110 * scale && f.path && <small>{f.path}</small>}</>
          return f.path
            ? <button key={f.path} className={`tile-place share-${f.kind}`} style={place} title={`${f.path}, ${bytes(f.bytes)}`} aria-label={`${f.path}, ${bytes(f.bytes)}`} onClick={() => openApp('files', true, f.path)}><span>{words}</span></button>
            : <div key="rest" className="tile-place share-rest" style={place} title={`All smaller folders, ${bytes(f.bytes)}`}><span>{words}</span></div>
        })}
      </div>
    </>
  )
}
