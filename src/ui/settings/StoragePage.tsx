import { useEffect, useMemo } from 'react'
import { openDisk, useDisks } from '../../disks'
import { bytes, percent } from '../../format'
import type { DeviceInfo, Disk, Volume } from '../../probe/read'
import type { Space } from '../../probe/space'
import { measure, useSpace, type Measured } from '../../space'
import { openApp } from '../../store'
import { openMonitor } from '../../monitor'
import { useTextSize } from '../../textSize'
import { readableTreemap } from '../../treemap'
import { Icon } from '../icons'
import { isCard, Medium, partOf } from '../Medium'
import { DiskView } from './DiskView'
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

  const close = useDisks((s) => s.open)
  if (close) return <DiskView name={close} />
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
          {disks.map((d) => <PhysicalDisk key={d.name} disk={d} volumes={volumes} onManage={() => openDisk(d.name)} />)}
        </>
      )}
    </Page>
  )
}

function MainDisk({ volume: v, disk, measured }: { volume: Volume; disk: Disk | undefined; measured: Measured | undefined }) {
  const part = partOf(v)
  const shares = measured?.space?.shares ?? []
  const full = part >= 0.9
  // Linux holds back about 5 percent for itself, so that it still runs when the disk is full.
  const kept = v.size - v.used - v.free
  return (
    <section className="disk-hero">
      <Medium card={disk ? isCard(disk.name) : isCard(v.source)} part={part} shares={shares} size={disk?.size ?? v.size} />
      <div className="disk-facts">
        <p className="big"><b>{bytes(v.free)}</b><span>free</span></p>
        <p>{disk?.label ?? 'System disk'} of {bytes(disk?.size ?? v.size)}, {percent(part * 100)} in use{full && <em> Almost full. A full disk can stop programs from working.</em>}</p>
        <ul className="share-list">
          {shares.map((s) => <li key={s.id} title={s.about}><i className={`share-${s.id}`} /><span>{s.name}</span><b>{bytes(s.bytes)}</b></li>)}
          {!shares.length && <li><i className="share-used" /><span>In use</span><b>{bytes(v.used)}</b></li>}
          {kept > v.size * 0.01 && <li title="Linux holds this back, so that the system still runs when the disk is full"><i className="share-kept" /><span>Kept back for the system</span><b>{bytes(kept)}</b></li>}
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

/** A map of the folders that take up the most, each tile as large as its folder. Those too small for a tile follow as a list. */
function FolderMap({ space, used }: { space: Space; used: number }) {
  const { scale } = useTextSize()
  const { tiles, small, rest } = useMemo(() => {
    const rest = Math.max(0, used - space.folders.reduce((sum, f) => sum + f.bytes, 0))
    const together = (small: Space['folders']) => ({ path: '', bytes: rest + small.reduce((sum, f) => sum + f.bytes, 0), kind: 'rest' as const })
    // A name takes about 8 points for each letter. Long ones may lose their end.
    const wide = (path: string) => Math.min(130, Math.max(78, (path ? nameOf(path) : 'Smaller ones').length * 8 + 24))
    return { ...readableTreemap(space.folders, (f) => f.bytes, together, WIDE, HIGH, (t) => t.width >= wide(t.item.path) * scale && t.height >= 50 * scale), rest }
  }, [space, used, scale])
  const most = small[0]?.bytes ?? 1
  return (
    <>
      <h3 className="over">What fills the {bytes(used)} in use <small>Click a folder to open it</small></h3>
      <div className="folder-map" style={{ aspectRatio: `${WIDE} / ${HIGH}` }}>
        {tiles.map(({ item: f, x, y, width, height }) => {
          const place = { left: `${(x / WIDE) * 100}%`, top: `${(y / HIGH) * 100}%`, width: `${(width / WIDE) * 100}%`, height: `${(height / HIGH) * 100}%` }
          const roomy = height > 74 * scale && width > 110 * scale
          const words = <><b>{f.path ? nameOf(f.path) : 'Smaller ones'}</b><span>{bytes(f.bytes)}</span>{roomy && <small>{f.path || (small.length > 0 && 'Listed below')}</small>}</>
          return f.path
            ? <button key={f.path} className={`tile-place share-${f.kind}`} style={place} title={`${f.path}, ${bytes(f.bytes)}`} aria-label={`${f.path}, ${bytes(f.bytes)}`} onClick={() => openApp('files', true, f.path)}><span>{words}</span></button>
            : <div key="rest" className="tile-place share-rest" style={place} title={`All smaller folders, ${bytes(f.bytes)}`}><span>{words}</span></div>
        })}
      </div>
      {small.length > 0 && (
        <ul className="group small-folders" aria-label="Smaller folders">
          {small.map((f) => (
            <li key={f.path}>
              <button className={`share-${f.kind}`} title={`Open ${f.path} in Files`} onClick={() => openApp('files', true, f.path)}>
                <i><Icon name="folder" size={16} /></i>
                <span><b>{nameOf(f.path)}</b><small>{f.path}</small></span>
                <em><u style={{ width: `${Math.max(2, (f.bytes / most) * 100)}%` }} /></em>
                <strong>{bytes(f.bytes)}</strong>
              </button>
            </li>
          ))}
          {rest > most * 0.02 && <li className="rest"><span>Files outside these folders, and folders under 1 MB</span><strong>{bytes(rest)}</strong></li>}
        </ul>
      )}
    </>
  )
}
