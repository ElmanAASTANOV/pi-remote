import { say } from '../language'
import { openPublic, showStats, useTunnel } from '../tunnel'
import { sayName } from '../tunnelWords'
import { Choice } from './Monitor'
import { TrafficStats } from './Traffic'

/** How much one public address is used. */
export function StatsSheet() {
  const { stats, tunnel: t, traffic, titles } = useTunnel()
  const n = t?.names.find((o) => o.name === stats)
  if (!t || !n || !traffic?.counts) return null
  const close = () => showStats(null)
  return (
    <div className="veil">
      <section className="sheet tn-stats" role="dialog" aria-labelledby="stats-title" onKeyDown={(e) => { if (e.key === 'Escape') close() }}>
        <header><h2 id="stats-title">{n.name}</h2><small>{sayName(n, t, titles[n.port] ?? t.ports.find((p) => p.port === n.port)?.program)}</small></header>
        <TrafficStats key={n.name} traffic={traffic} name={n} names={t.names} Choice={Choice} />
        <div className="buttons">
          <button type="button" disabled={!n.on || t.state === 'off'} onClick={() => openPublic(n.name)}>{say('tunnel.open')}</button>
          <button type="button" className="primary" autoFocus onClick={close}>{say('traffic.close')}</button>
        </div>
      </section>
    </div>
  )
}
