import { say } from '../../language'
import { getHealthProgram, loadHealth, useDisks } from '../../disks'
import type { DiskDetails } from '../../probe/disks'
import { Icon } from '../icons'
import { healthWords } from './words'

/** How a disk is, as far as it tells. */
export function HealthCard({ d }: { d: DiskDetails }) {
  const disks = useDisks()
  const { mood, title, text, warnings, numbers, offer } = healthWords(d, disks)
  return (
    <section className={`dk-panel dk-health ${mood ?? 'unknown'}`}>
      <header>
        <span className="dk-beat"><Icon name={mood === 'failing' || mood === 'aging' ? 'warning' : 'heart'} size={19} /></span>
        <div><h3>{title}</h3><small>{text}</small></div>
        {disks.asking && <span className="spinner" />}
        {offer && <button className="pill" onClick={offer === 'install' ? getHealthProgram : () => void loadHealth(true)}>{say(offer === 'install' ? 'health.install' : offer === 'again' ? 'health.askAgain' : 'health.check')}</button>}
      </header>
      {warnings.map((w) => <p key={w} className={mood === 'failing' ? 'dk-warn bad' : 'dk-warn'}><Icon name="warning" size={15} /><span>{w}</span></p>)}
      {numbers.length > 0 && <dl>{numbers.map(([name, value, bad]) => <div key={name}><dt>{name}</dt><dd className={bad ? 'bad' : undefined}>{value}</dd></div>)}</dl>}
    </section>
  )
}
