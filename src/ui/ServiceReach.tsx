import { useEffect } from 'react'
import { say, sentences } from '../language'
import { askToStart, flipPort, hasFirewall, loadFirewall, setOut, setPorts, useFirewall } from '../firewall'
import { doorsIn, PLACES, placesOf, toggled, whoIn, type Firewall, type Place, type Way } from '../probe/firewall'
import { useKnown } from '../flue'
import { waysTo } from '../probe/flue'
import { copyPorts, type Service } from '../probe/services'
import { openSettings } from '../store'
import { Icon } from './icons'
import { PLACE_SIGNS } from './settings/FirewallParts'
import { Switch } from './settings/parts'

/** Reads the firewall while a service is on screen. Null where there is none to change. */
export function useWall(again: unknown = null) {
  const firewall = useFirewall((s) => s.firewall)
  useEffect(() => { if (hasFirewall()) void loadFirewall() }, [again])
  return firewall && !firewall.other ? firewall : null
}

/** Asks who may use the port of a new service, and if it may go out itself. `inner` is the port behind it, if something passes visitors on. */
export function AskReach({ port, inner, open, set, out, setOut }: { port: number; inner: number | null; open: Place[]; set: (open: Place[]) => void; out: boolean; setOut: (to: boolean) => void }) {
  const f = useWall()
  if (!f) return null
  const places = placesOf(f)
  if (!f.on) return port ? <div className="fw-ask"><p className="fw-say"><Icon name="shield" size={16} /><span>{say('serviceReach.firewallOffSoEverybody', { port })}</span><button type="button" className="pill" onClick={askToStart}>{say('serviceReach.turnItOn')}</button></p></div> : null
  return (
    <div className="fw-ask">
      {port > 0 && (
        <>
          <p><Icon name="enter" size={17} /> {say('serviceReach.whoMayUsePort', { port })}</p>
          <div role="group" aria-label={say('serviceReach.whoMayUsePort2', { port })}>
            {places.map((p) => (
              <button key={p} type="button" aria-pressed={open.includes(p)} onClick={() => set(toggled(open, p, !open.includes(p)))}>
                <i><Icon name={PLACE_SIGNS[p]} size={20} /></i><b>{PLACES[p].name}</b><small>{PLACES[p].who}</small>
              </button>
            ))}
          </div>
          <p className="fw-say">{sentences(`${whoIn(open, places)}.`, inner !== null && say('serviceReach.portBehindStaysClosed', { inner }))}</p>
        </>
      )}
      {!f.noLimits && <div className="fw-out"><Icon name="leave" size={17} /><p><b>{say('serviceReach.mayGoOutInternet')}</b><small>{out ? say('serviceReach.updatesEmailOrOther') : say('serviceReach.canOnlyAnswerVisitors')}</small></p><Switch on={out} label={say('serviceReach.mayGoOutInternet')} onChange={setOut} /></div>}
    </div>
  )
}

/** Small buttons for each place, one way. */
const Buttons = ({ f, way, name, open, flip }: { f: Firewall; way: Way; name: string; open: Place[]; flip: (place: Place, to: boolean) => void }) => (
  <span className={`fw-reach ${way}`} role="group" aria-label={name}>
    {placesOf(f).map((p) => {
      const on = open.includes(p)
      return <button key={p} aria-pressed={on} title={say(on ? 'serviceReach.openClick' : 'serviceReach.closedClick', { who: PLACES[p][way === 'in' ? 'who' : 'what'] })} onClick={() => flip(p, !on)}><Icon name={PLACE_SIGNS[p]} size={14} />{PLACES[p].short}</button>
    })}
  </span>
)

/** Beside an address: who may use its port. */
export function Reach({ port }: { port: number }) {
  const f = useFirewall((s) => s.firewall)
  const door = f && doorsIn(f).find((d) => d.port === port)
  if (!f || f.other || !door) return null
  if (!f.on) return <button className="link" title={say('serviceReach.firewallOff')} onClick={() => openSettings('firewall')}>{say('serviceReach.openAll')}</button>
  return <Buttons f={f} way="in" name={say('serviceReach.whoMayUsePort2', { port })} open={door.open} flip={(p, to) => flipPort(port, p, to)} />
}

/** Where a service may go, and a port behind a forward if others can still get to it past the front door. */
export function OtherWays({ service: s }: { service: Service }) {
  const f = useWall(s.pid)
  const app = f?.on && f.apps.find((a) => a.service === s.name)
  const settings = useKnown()
  if (!app) return null
  const behind = [...new Set([...s.forward.map((x) => x.to), ...(settings ? copyPorts(s).filter((p) => waysTo(settings, [p]).length > 0) : [])])]
  const spare = behind.filter((p) => app.doors.some((d) => d.port === p && d.open.length > 0))
  return (
    <>
      {spare.length > 0 && <li className="fw-extra"><Icon name="warning" size={15} /><span>{spare.length === 1 ? say('serviceReach.portOpenToo', { spare: spare[0] }) : say('serviceReach.portsAreOpenToo', { value: spare.join(', ') })}</span><button className="pill" onClick={() => void setPorts(spare.map((port) => ({ port, open: [] })))}>{spare.length === 1 ? say('serviceReach.closeIt') : say('serviceReach.closeThem')}</button></li>}
      {app.out && <li><Icon name="leave" size={15} /><span>{say('serviceReach.mayGoOut')}</span><Buttons f={f} way="out" name={say('serviceReach.mayGoOut')} open={app.out} flip={(p, to) => void setOut(app.group!, toggled(app.out!, p, to))} /></li>}
    </>
  )
}
