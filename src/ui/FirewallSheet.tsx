import { useState } from 'react'
import { say } from '../language'
import { dontStart, start, useFirewall } from '../firewall'
import { spareDoors } from '../probe/firewall'
import { Icon } from './icons'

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
      <h2 id="fw-title">{say('firewall.turnFirewall')}</h2>
      <ul>
        <li className="yes"><Icon name="check" size={15} /><p><b>{say('firewall.appsKeepWorking')}</b><small>{say(f.tailscale ? 'firewall.homeTailscaleCanUse' : 'firewall.homeCanUse')}</small><span className="chips">{stays.map((d) => <span key={d.port}>{d.title} <b>{d.port}</b></span>)}</span></p></li>
        <li className="no"><Icon name="close" size={13} /><p><b>{say('firewall.internetStaysOut')}</b><small>{say('firewall.evenIfRouterLets')}</small></p></li>
        <li className="yes"><Icon name="lock" size={14} /><p><b>{say('firewall.cantLockYourselfOut')}</b><small>{say('firewall.sshStaysOpenIf')}</small></p></li>
      </ul>
      {spare.map(({ app, spare: s, front }) => (
        <label key={s.port} className="fw-check"><input type="checkbox" checked={shut.includes(s.port)} onChange={(e) => setShut(e.target.checked ? [...shut, s.port] : shut.filter((p) => p !== s.port))} />
          <span>{say('firewall.closePort', { port: s.port })}<small>{say('firewall.visitorsUsePort', { title: app.title, port: front.port })}</small></span></label>
      ))}
      <div className="buttons"><button type="button" onClick={dontStart}>{say('firewall.cancel')}</button><button className="primary" autoFocus>{say('firewall.turnOn')}</button></div>
    </form>
  )
}
