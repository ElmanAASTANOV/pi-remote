import { useState } from 'react'
import { dontStart, start, useFirewall } from '../firewall'
import { spareDoors } from '../probe/firewall'
import { Icon } from './icons'
import { COMPUTER } from '../system'

/** Says what changes before the firewall is turned on. */
export function FirewallSheet() {
  const { starting, firewall } = useFirewall()
  return starting && firewall ? <div className="veil"><Start /></div> : null
}

function Start() {
  const f = useFirewall((s) => s.firewall)!
  const spare = spareDoors(f)
  const [shut, setShut] = useState(() => spare.map((s) => s.spare.port))
  const stays = f.apps.flatMap((a) => a.doors.filter((d) => !shut.includes(d.port) && d.open.length > 0).map((d) => ({ title: a.title, port: d.port })))
  return (
    <form className="sheet small fw-start" role="dialog" aria-labelledby="fw-title" onKeyDown={(e) => e.key === 'Escape' && dontStart()} onSubmit={(e) => { e.preventDefault(); void start(shut) }}>
      <span className="fw-badge" aria-hidden="true"><i /><i /><Icon name="shield" size={34} /></span>
      <h2 id="fw-title">Turn on the firewall</h2>
      <ul>
        <li className="yes"><Icon name="check" size={15} /><p><b>Your apps keep working</b><small>Your home network{f.tailscale ? ' and Tailscale' : ''} can still use</small><span className="chips">{stays.map((d) => <span key={d.port}>{d.title} <b>{d.port}</b></span>)}</span></p></li>
        <li className="no"><Icon name="close" size={13} /><p><b>The internet stays out</b><small>Even if your router lets somebody through</small></p></li>
        <li className="yes"><Icon name="lock" size={14} /><p><b>You can't lock yourself out</b><small>SSH stays open. If this {COMPUTER} can't reach the device for 30 seconds, the device goes back to how it was.</small></p></li>
      </ul>
      {spare.map(({ app, spare: s, front }) => (
        <label key={s.port} className="fw-check"><input type="checkbox" checked={shut.includes(s.port)} onChange={(e) => setShut(e.target.checked ? [...shut, s.port] : shut.filter((p) => p !== s.port))} />
          <span>Close port {s.port}<small>Visitors of {app.title} use port {front.port}</small></span></label>
      ))}
      <div className="buttons"><button type="button" onClick={dontStart}>Cancel</button><button className="primary" autoFocus>Turn on</button></div>
    </form>
  )
}
