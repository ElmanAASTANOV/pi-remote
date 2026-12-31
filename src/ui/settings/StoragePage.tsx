import { useEffect } from 'react'
import { rich, say } from '../../language'
import { fillOf, loadDisks, loadHealth, openDisks, useDisks, warningsOf } from '../../disks'
import { bytes, percent } from '../../format'
import type { DeviceInfo, Disk, Volume } from '../../probe/read'
import { measure, useSpace, type Measured } from '../../space'
import { openMonitor } from '../../monitor'
import { AppIcon, Icon } from '../icons'
import { isCard, Medium, partOf } from '../Medium'
import { DiskSign, placeName } from '../disks/DiskSign'
import { Meter, Page } from './parts'

/** How full everything is. What can be done about it is in the window of its own, see ../disks. */
export function StoragePage({ info }: { info: DeviceInfo }) {
  const { volumes, disks } = info
  const main = volumes.find((v) => v.mount === '/') ?? volumes[0]
  const disk = main && disks.find((d) => main.source.startsWith(`/dev/${d.name}`))
  const measured = useSpace((s) => (main ? s[main.mount] : undefined))
  const facts = useDisks((s) => s.facts)
  useEffect(() => {
    if (main && !useSpace.getState()[main.mount]) void measure(main.mount, main.used)
  }, [main?.mount])
  useEffect(() => void loadDisks().then(() => loadHealth()), [])
  // Places that no disk of the device holds, such as a folder of another computer.
  const far = volumes.filter((v) => v !== main && !v.source.startsWith('/dev/'))
  return (
    <Page icon="storage" tint="amber" title={say('storage.storage')} about={main ? say('storage.freeOf', { free: bytes(main.free), size: bytes(main.size) }) : say('storage.disksDevice')}
      actions={<button className="pill" onClick={() => openMonitor('storage')}>{say('storage.showActivity')}</button>}>
      {main && <MainDisk volume={main} disk={disk} measured={measured} />}
      {disks.length + far.length > 0 && (
        <section className="group st-disks">
          {disks.map((d) => {
            const fill = fillOf(d, volumes)
            const details = facts?.disks.find((x) => x.name === d.name)
            const wrong = details && warningsOf(details)[0]
            return (
              <button key={d.name} type="button" className="row" title={say('storage.openInDisks', { name: d.label })} onClick={() => openDisks({ at: 'disk', name: d.name })}>
                <DiskSign kind={d.kind} />
                <span className="st-text">
                  <b>{d.label}</b>
                  <small className={wrong ? 'bad' : undefined}>{wrong ?? (fill ? say('storage.freeOf', { free: bytes(fill.free), size: bytes(d.size) }) : say('storage.notOpen', { size: bytes(d.size) }))}</small>
                  {fill && <Meter part={fill.part} label={say('physicalDisk.inUse', { percent: percent(fill.part * 100) })} />}
                </span>
                <Icon name="chevron" size={12} />
              </button>
            )
          })}
          {far.map((v) => <div key={v.mount} className="row"><DiskSign kind="disk" /><span className="st-text"><b>{placeName(v.mount)}</b><small>{say('storage.freeOf', { free: bytes(v.free), size: bytes(v.size) })}</small><Meter part={partOf(v)} label={say('physicalDisk.inUse', { percent: percent(partOf(v) * 100) })} /></span></div>)}
        </section>
      )}
      <section className="st-open">
        <AppIcon app="disks" />
        <p><b>{say('storage.moreInDisks')}</b><small>{say('storage.moreInDisksText')}</small></p>
        <button className="pill go" onClick={() => openDisks()}>{say('storage.openDisks')}</button>
      </section>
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
        <p className="big"><b>{bytes(v.free)}</b><span>{say('storage.free')}</span></p>
        <p>{say('storage.inUseOf', { label: disk?.label ?? say('storage.systemDisk'), size: bytes(disk?.size ?? v.size), part: percent(part * 100) })}{full && <em> {say('storage.almostFull')}</em>}</p>
        <ul className="share-list">
          {shares.map((s) => <li key={s.id} title={s.about}><i className={`share-${s.id}`} /><span>{s.name}</span><b>{bytes(s.bytes)}</b></li>)}
          {!shares.length && <li><i className="share-used" /><span>{say('storage.inUse')}</span><b>{bytes(v.used)}</b></li>}
          {kept > v.size * 0.01 && <li title={say('storage.linuxHoldsBackSo')}><i className="share-kept" /><span>{say('storage.keptBackSystem')}</span><b>{bytes(kept)}</b></li>}
          <li><i className="share-free" /><span>{say('storage.free2')}</span><b>{bytes(v.free)}</b></li>
        </ul>
        <div className="measure">
          {measured?.busy ? <><span className="spinner" /> {say('storage.countingAllFilesShow')}</>
            : measured?.problem ? <>{rich('storage.notCountedTryAgain', { problem: measured.problem, link: (words) => <button className="link" onClick={() => void measure(v.mount, v.used)}>{words}</button> })}</>
              : measured?.partial ? <>{rich('storage.filesOtherUsersCount', { link: (words) => <button className="link" onClick={() => void measure(v.mount, v.used, true)}>{words}</button> })}</>
                : <button className="link" onClick={() => void measure(v.mount, v.used)}>{say('storage.countAgain')}</button>}
        </div>
      </div>
    </section>
  )
}
