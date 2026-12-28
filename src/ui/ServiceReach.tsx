import { useEffect } from 'react'
import { askToStart, flipPort, hasFirewall, loadFirewall, setOut, setPorts, useFirewall } from '../firewall'
import { doorsIn, PLACES, placesOf, toggled, whoIn, type Firewall, type Place, type Way } from '../probe/firewall'
import { useFlue } from '../flue'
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
  if (!f.on) return port ? <div className="fw-ask"><p className="fw-say"><Icon name="shield" size={16} /><span>The firewall is off, so everybody who gets as far as the Pi can use port {port}.</span><button type="button" className="pill" onClick={askToStart}>Turn it on…</button></p></div> : null
  return (
    <div className="fw-ask">
      {port > 0 && (
        <>
          <p><Icon name="enter" size={17} /> Who may use port {port}?</p>
          <div role="group" aria-label={`Who may use port ${port}`}>
            {places.map((p) => (
              <button key={p} type="button" aria-pressed={open.includes(p)} onClick={() => set(toggled(open, p, !open.includes(p)))}>
                <i><Icon name={PLACE_SIGNS[p]} size={20} /></i><b>{PLACES[p].name}</b><small>{PLACES[p].who}</small>
              </button>
            ))}
          </div>
          <p className="fw-say">{whoIn(open, places)}.{inner !== null && ` Port ${inner} behind it stays closed, nobody needs it.`}</p>
        </>
      )}
      {!f.noLimits && <div className="fw-out"><Icon name="leave" size={17} /><p><b>It may go out to the internet</b><small>{out ? 'For updates, email or other services. Turn it off for an app you do not trust.' : 'It can only answer visitors and reach devices at home.'}</small></p><Switch on={out} label="It may go out to the internet" onChange={setOut} /></div>}
    </div>
  )
}

/** Small buttons for each place, one way. */
const Buttons = ({ f, way, name, open, flip }: { f: Firewall; way: Way; name: string; open: Place[]; flip: (place: Place, to: boolean) => void }) => (
  <span className={`fw-reach ${way}`} role="group" aria-label={name}>
    {placesOf(f).map((p) => {
      const on = open.includes(p)
      return <button key={p} aria-pressed={on} title={`${on ? 'Open' : 'Closed'}: ${PLACES[p][way === 'in' ? 'who' : 'what'].toLowerCase()}. Click to ${on ? 'close' : 'open'} it`} onClick={() => flip(p, !on)}><Icon name={PLACE_SIGNS[p]} size={14} />{PLACES[p].short}</button>
    })}
  </span>
)

/** Beside an address: who may use its port. */
export function Reach({ port }: { port: number }) {
  const f = useFirewall((s) => s.firewall)
  const door = f && doorsIn(f).find((d) => d.port === port)
  if (!f || f.other || !door) return null
  if (!f.on) return <button className="link" title="The firewall is off" onClick={() => openSettings('firewall')}>open to all</button>
  return <Buttons f={f} way="in" name={`Who may use port ${port}`} open={door.open} flip={(p, to) => flipPort(port, p, to)} />
}

/** Where a service may go, and a port behind a forward if others can still get to it past the front door. */
export function OtherWays({ service: s }: { service: Service }) {
  const f = useWall(s.pid)
  const app = f?.on && f.apps.find((a) => a.service === s.name)
  const settings = useFlue((x) => x.settings)
  if (!app) return null
  const behind = [...new Set([...s.forward.map((x) => x.to), ...(settings ? copyPorts(s).filter((p) => waysTo(settings, [p]).length > 0) : [])])]
  const spare = behind.filter((p) => app.doors.some((d) => d.port === p && d.open.length > 0))
  return (
    <>
      {spare.length > 0 && <li className="fw-extra"><Icon name="warning" size={15} /><span>{spare.length === 1 ? `Port ${spare[0]} is open too` : `Ports ${spare.join(', ')} are open too`}</span><button className="pill" onClick={() => void setPorts(spare.map((port) => ({ port, open: [] })))}>{spare.length === 1 ? 'Close it' : 'Close them'}</button></li>}
      {app.out && <li><Icon name="leave" size={15} /><span>May go out to</span><Buttons f={f} way="out" name="May go out to" open={app.out} flip={(p, to) => void setOut(app.group!, toggled(app.out!, p, to))} /></li>}
    </>
  )
}
