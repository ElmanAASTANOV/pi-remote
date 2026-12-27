import type { ReactNode } from 'react'
import { askToEmpty } from '../../actions'
import { ejectByName, openPart, useDisks } from '../../disks'
import { mountOf, TRASH } from '../../files'
import { useTrash } from '../../folders'
import { bytes } from '../../format'
import type { DeviceInfo, Volume } from '../../probe/read'
import { fileName, showMenu, useApp, type MenuItem } from '../../store'
import { usePins, usualPins } from '../../pins'
import { Icon, type IconName } from '../icons'
import { Favourites } from './Favourites'

interface Mounted { volume: Volume; name: string; icon: IconName; /** The disk to eject. */ eject: string | null }

/** Each disk under the name its owner gave it. The part that only starts the system stays out: it is a folder of the main disk. */
export function mounted(info: DeviceInfo): Mounted[] {
  return info.volumes.filter((v) => v.mount !== '/' && !v.mount.startsWith('/boot')).map((volume) => {
    const disk = info.disks.find((d) => d.parts.some((p) => p.mount === volume.mount) || volume.source === `/dev/${d.name}`)
    const label = disk?.parts.find((p) => p.mount === volume.mount)?.label
    // The disk that the system runs from stays.
    const loose = disk && !disk.parts.some((p) => p.mount === '/' || p.mount?.startsWith('/boot'))
    return { volume, name: label || fileName(volume.mount), icon: loose ? 'usb' : 'storage', eject: loose ? disk.name : null }
  })
}

/** Parts of plugged in disks that nobody opened yet. */
const closed = (info: DeviceInfo) => info.disks.filter((d) => d.kind !== 'card' && !d.parts.some((p) => p.mount === '/' || p.mount?.startsWith('/boot'))).flatMap((d) => d.parts.filter((p) => p.type && !p.mount && p.type !== 'swap'))

export function Sidebar({ here, home, as, go }: { here: string; home: string | null; as: string | null; go: (path: string) => void }) {
  const info = useApp((s) => s.info!)
  const device = useApp((s) => s.device?.id ?? '')
  const busy = useDisks((s) => s.busy)
  const inTrash = useTrash(as)?.length ?? 0
  const disks = mounted(info)
  const own = usePins((s) => s.all[device])
  // Only the closest place is lit, so that Home stays lit in the folders below it.
  const places = ['/', ...(own ?? usualPins(home)), ...disks.map((d) => d.volume.mount)]
  const lit = here === TRASH ? TRASH : mountOf(here, places)

  const place = (name: string, icon: IconName, path: string | null, extra?: ReactNode, menu: MenuItem[] = []) => (
    <button key={path ?? name} aria-current={lit === path ? 'page' : undefined} title={path ?? undefined} disabled={path === null}
      data-drop={path ?? undefined} data-as={as ?? undefined} data-opens="" onClick={() => path && go(path)}
      onContextMenu={(e) => path && showMenu(e, [{ label: 'Open', run: () => go(path) }, ...menu])}>
      <Icon name={icon} /><span>{name}</span>{extra}
    </button>
  )
  const main = info.volumes.find((v) => v.mount === '/')
  const room = (v: Volume) => <em className={v.used / v.size > 0.9 ? 'full' : undefined} title={`${bytes(v.free)} of ${bytes(v.size)} free`}><i style={{ transform: `scaleX(${Math.min(1, v.used / v.size)})` }} /></em>

  return (
    <nav className="sidebar fs-side" aria-label="Places">
      <Favourites here={here} home={home} place={place} />
      <h4>Disks</h4>
      {place(info.host, 'board', '/', main && room(main))}
      {disks.map(({ volume: v, name, icon, eject }) => (
        <div key={v.mount} className="fs-disk">
          {place(name, icon, v.mount, room(v), eject ? [{ label: 'Eject', run: () => void ejectByName(eject) }] : [])}
          {eject && (busy?.name === eject ? <span className="spinner" /> : <button className="fs-eject" aria-label={`Eject ${name}`} title={`Eject ${name}`} onClick={() => void ejectByName(eject)}><Icon name="eject" size={14} /></button>)}
        </div>
      ))}
      {closed(info).map((p) => (
        <button key={p.name} className="fs-closed" title="The device sees this disk but has not opened it. Click to open it." disabled={!!busy} onClick={() => void openPart(p.name).then((path) => path && go(path))}>
          <Icon name="usb" /><span>{p.label || p.name}</span>{busy?.name === p.name ? <span className="spinner" /> : <small>Open</small>}
        </button>
      ))}
      <button className="fs-trash" aria-current={lit === TRASH ? 'page' : undefined} data-trash="" onClick={() => go(TRASH)}
        onContextMenu={(e) => showMenu(e, [{ label: 'Open', run: () => go(TRASH) }, null, { label: 'Empty Trash…', disabled: !inTrash, run: () => askToEmpty(null, inTrash, as) }])}>
        <Icon name="trash" /><span>Trash</span>{inTrash > 0 && <small>{inTrash}</small>}
      </button>
    </nav>
  )
}
