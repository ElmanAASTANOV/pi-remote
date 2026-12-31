import { useEffect } from 'react'
import { say } from '../../language'
import { fillOf, goToDisks, loadDisks, loadHealth, useDisks, warningsOf } from '../../disks'
import { bytes } from '../../format'
import { loadShares, useShares } from '../../shares'
import { useApp } from '../../store'
import { Icon } from '../icons'
import { Tile } from '../settings/parts'
import { DiskSign } from './DiskSign'
import { DiskView } from './DiskView'
import { SetUp } from './SetUp'
import { Shares } from './Shares'

/** All that has to do with storage: the disks at the left, and what can be done with them at the right. */
export function Disks() {
  const { disks, volumes } = useApp((s) => s.info!)
  const { facts, place, health } = useDisks()
  const shared = useShares((s) => s.facts?.ours.length ?? 0)
  // A disk that somebody plugged in shows up as the device gets read again.
  const plugged = disks.map((d) => d.name).join()
  useEffect(() => { void loadDisks().then(() => loadHealth()) }, [plugged])
  useEffect(() => void loadShares(), [])
  const all = facts?.disks ?? disks
  const first = all.find((d) => d.parts.some((p) => p.mount === '/')) ?? all[0]
  const shown = place.at === 'disk' ? (place.name ?? first?.name) : null
  return (
    <div className="split settings disks">
      <nav className="sidebar">
        <div>
          <h4>{say('apps.disks')}</h4>
          {all.map((d) => {
            const fill = fillOf(d, volumes)
            const details = facts?.disks.find((x) => x.name === d.name)
            return (
              <button key={d.name} className="dk-side" aria-current={d.name === shown ? 'page' : undefined} onClick={() => goToDisks({ at: 'disk', name: d.name })}>
                <DiskSign kind={d.kind} />
                <span><b>{d.label}</b><small>{fill ? say('storage.freeOf', { free: bytes(fill.free), size: bytes(d.size) }) : bytes(d.size)}</small><em className={fill && fill.part >= 0.9 ? 'full' : undefined}><i style={{ transform: `scaleX(${fill?.part ?? 0})` }} /></em></span>
                {details && warningsOf(details, health).length > 0 && <Icon name="warning" size={15} />}
              </button>
            )
          })}
        </div>
        <div>
          <button aria-current={place.at === 'shares' ? 'page' : undefined} onClick={() => goToDisks({ at: 'shares' })}><Tile icon="network" tint="blue" size={23} /> {say('shares.sharedFolders')}{shared > 0 && <small>{shared}</small>}</button>
          <button aria-current={place.at === 'setup' ? 'page' : undefined} onClick={() => goToDisks({ at: 'setup', name: null })}><Tile icon="plus" tint="green" size={23} /> {say('setUp.setUpNewDisk')}</button>
        </div>
      </nav>
      {place.at === 'shares' ? <Shares folder={place.folder} /> : place.at === 'setup' ? <SetUp name={place.name} /> : shown ? <DiskView key={shown} name={shown} /> : <p className="empty">{say('storage.disksDevice')}</p>}
    </div>
  )
}
