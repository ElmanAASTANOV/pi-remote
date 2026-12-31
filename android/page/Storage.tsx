/** How full everything is. What can be done about it is in an app of its own, see Disks.tsx. */
import { useEffect } from 'react'
import { rich, say } from '../../src/language'
import { fillOf, loadDisks, loadHealth, useDisks, warningsOf } from '../../src/disks'
import { bytes, percent } from '../../src/format'
import { measure, useSpace } from '../../src/space'
import { useApp } from '../../src/store'
import { AppSign } from './apps'
import { DiskRow } from './Disks'
import { openApp, openMonitor } from './nav'
import { Bar, IconButton, Next, Row, Scroll, Spinner, TextButton } from './parts'

export function StoragePage() {
  const { volumes, disks } = useApp((s) => s.info!)
  const main = volumes.find((v) => v.mount === '/') ?? volumes[0]
  const { facts, health } = useDisks()
  const measured = useSpace((s) => (main ? s[main.mount] : undefined))
  useEffect(() => { if (main && !useSpace.getState()[main.mount]) void measure(main.mount, main.used) }, [main?.mount])
  useEffect(() => void loadDisks().then(() => loadHealth()), [])
  const again = () => (main ? measure(main.mount, main.used) : Promise.resolve())
  const part = main ? main.used / Math.max(1, main.used + main.free) : 0
  // Linux holds back about 5 percent for itself, so that it still runs when the disk is full.
  const kept = main ? main.size - main.used - main.free : 0
  const shares: { id: string; name: string; bytes: number }[] = main ? [
    ...(measured?.space?.shares ?? [{ id: 'used', name: say('storage.inUse'), bytes: main.used }]),
    ...(kept > main.size * 0.01 ? [{ id: 'kept', name: say('storage.keptBackSystem'), bytes: kept }] : []), { id: 'free', name: say('storage.free2'), bytes: main.free },
  ] : []
  return (
    <>
      <Bar title={say('find.storageDisks')}><IconButton icon="gauge" label={say('storage.showActivity')} onClick={() => openMonitor('storage')} /></Bar>
      <Scroll onRefresh={again}>
        {main && (
          <section className="card room">
            <p className="room-free">{rich('storage.free3', { free: bytes(main.free) })}<small>{say(part >= 0.9 ? 'storage.ofAlmostFull' : 'storage.ofInUse', { size: bytes(main.size), percent: percent(part * 100) })}</small></p>
            <div className="shares" aria-hidden="true">{shares.filter((s) => s.bytes > 0).map((s) => <i key={s.id} className={`share-${s.id}`} style={{ flexGrow: s.bytes / main.size }} />)}</div>
            <ul>{shares.map((s) => <li key={s.id}><i className={`share-${s.id}`} />{s.name}<b>{bytes(s.bytes)}</b></li>)}</ul>
            {measured?.busy ? <Spinner text={say('storage.countingAllFiles')} /> : measured?.problem ? <TextButton onClick={again}>{say('storage.notCountedTryAgain2')}</TextButton>
              : measured?.partial ? <TextButton onClick={() => void measure(main.mount, main.used, true)}>{say('storage.countFilesOthersToo')}</TextButton> : null}
          </section>
        )}
        {disks.length > 0 && (
          <div className="card list after-map">{disks.map((d) => {
            const details = facts?.disks.find((x) => x.name === d.name)
            return <DiskRow key={d.name} name={d.name} kind={d.kind} label={d.label} size={d.size} fill={fillOf(d, volumes)} wrong={details && warningsOf(details, health)[0]} />
          })}</div>
        )}
        <div className="card list after-map"><Row lead={<span className="sign-small"><AppSign app="disks" /></span>} title={say('storage.openDisks')} note={say('storage.moreInDisksText')} end={<Next />} onClick={() => openApp('disks')} /></div>
      </Scroll>
    </>
  )
}
