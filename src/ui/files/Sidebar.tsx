import type { ReactNode } from 'react'
import { say } from '../../language'
import { askToEmpty } from '../../actions'
import { closedParts, ejectByName, mounted, openPart, useDisks } from '../../disks'
import { mountOf, TRASH } from '../../files'
import { useTrash } from '../../folders'
import { bytes } from '../../format'
import type { Volume } from '../../probe/read'
import { showMenu, useApp, type MenuItem } from '../../store'
import { usePins, usualPins } from '../../pins'
import { Icon, type IconName } from '../icons'
import { Favourites } from './Favourites'

export function Sidebar({ here, home, as, go, trash = true }: { here: string; home: string | null; as: string | null; go: (path: string) => void; trash?: boolean }) {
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
    <button key={path ?? name} type="button" aria-current={lit === path ? 'page' : undefined} title={path ?? undefined} disabled={path === null}
      data-drop={path ?? undefined} data-as={as ?? undefined} data-opens="" onClick={() => path && go(path)}
      onContextMenu={(e) => path && showMenu(e, [{ label: say('sidebar.open'), run: () => go(path) }, ...menu])}>
      <Icon name={icon} /><span>{name}</span>{extra}
    </button>
  )
  const main = info.volumes.find((v) => v.mount === '/')
  const room = (v: Volume) => <em className={v.used / v.size > 0.9 ? 'full' : undefined} title={say('sidebar.ofFree', { free: bytes(v.free), size: bytes(v.size) })}><i style={{ transform: `scaleX(${Math.min(1, v.used / v.size)})` }} /></em>

  return (
    <nav className="sidebar fs-side" aria-label={say('sidebar.places')}>
      <Favourites here={here} home={home} place={place} />
      <h4>{say('sidebar.disks')}</h4>
      {place(info.host, 'board', '/', main && room(main))}
      {disks.map(({ volume: v, name, icon, eject }) => (
        <div key={v.mount} className="fs-disk">
          {place(name, icon, v.mount, room(v), eject ? [{ label: say('sidebar.eject'), run: () => void ejectByName(eject) }] : [])}
          {eject && (busy?.name === eject ? <span className="spinner" /> : <button type="button" className="fs-eject" aria-label={say('sidebar.eject2', { name })} title={say('sidebar.eject2', { name })} onClick={() => void ejectByName(eject)}><Icon name="eject" size={14} /></button>)}
        </div>
      ))}
      {closedParts(info).map((p) => (
        <button key={p.name} type="button" className="fs-closed" title={say('sidebar.deviceSeesDiskBut')} disabled={!!busy} onClick={() => void openPart(p.name).then((path) => path && go(path))}>
          <Icon name="usb" /><span>{p.label || p.name}</span>{busy?.name === p.name ? <span className="spinner" /> : <small>{say('sidebar.open')}</small>}
        </button>
      ))}
      {trash && <button type="button" className="fs-trash" aria-current={lit === TRASH ? 'page' : undefined} data-trash="" onClick={() => go(TRASH)}
        onContextMenu={(e) => showMenu(e, [{ label: say('sidebar.open'), run: () => go(TRASH) }, null, { label: say('sidebar.emptyTrash'), disabled: !inTrash, run: () => askToEmpty(null, inTrash, as) }])}>
        <Icon name="trash" /><span>{say('sidebar.trash')}</span>{inTrash > 0 && <small>{inTrash}</small>}
      </button>}
    </nav>
  )
}
