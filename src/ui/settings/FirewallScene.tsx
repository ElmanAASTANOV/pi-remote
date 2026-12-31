import { useEffect, useState } from 'react'
import { count, list, rich, say } from '../../language'
import { askToStart } from '../../firewall'
import { isResting } from '../../rest'
import { inOf, PLACES, placesOf, type Firewall, type NetApp, type Place } from '../../probe/firewall'
import { BoardView } from '../BoardView'
import { Icon } from '../icons'
import { PLACE_SIGNS } from './FirewallParts'

/** One walk, in ms. The same as in firewall.css. */
const WALK = 3000
/** How long the wall takes to rise, in ms. */
const RISE = 1100

/** Somebody on the road: a visitor with the port they ask for, or an app on its way out. */
interface Walker { port: number | null; open: Place[] }

const said = (open: Place[] | null, places: Place[], none: string) => {
  const names = places.filter((p) => open === null || open.includes(p)).map((p) => PLACES[p].short)
  return names.length === 0 ? none : names.length === places.length ? say('firewallScene.everywhere') : list(names)
}

/** Visitors walk up to the wall, each with the port they ask for, and apps walk out. The gate opens for some and not for others. `app` shows one app alone. */
export function Scene({ f, model, app }: { f: Firewall; model: string | null; app: NetApp | null }) {
  const places = placesOf(f)
  const state = f.other ? 'other' : f.on ? 'on' : 'off'
  const [rising, setRising] = useState(true)
  useEffect(() => {
    setRising(true)
    const timer = setTimeout(() => setRising(false), RISE)
    return () => clearTimeout(timer)
  }, [state])
  const apps = app ? [app] : f.apps
  const walkers = apps.flatMap((a): Walker[] => [...a.doors.map((d) => ({ port: d.port, open: f.on ? d.open : places })), ...(app || a.out ? [{ port: null, open: f.on ? (a.out ?? places) : places }] : [])])
  return (
    <section className={`fw-scene is-${state}${rising ? ' rising' : ''}`}>
      <header>
        <div>
          <small>{app ? app.title : say('firewallScene.whoCanComeWhat')}</small>
          <h3>{f.other ? say('firewallScene.isInCharge', { other: f.other }) : !f.on ? say('firewallScene.everybodyEveryPort') : app ? <>{rich('firewallScene.inOut', { app: said(app.doors.length ? inOf(app) : [], places, say('firewallScene.nobody')), out: said(app.out, places, say('firewallScene.nowhere')) })}</> : say('firewallScene.onlyWhatAllow')}</h3>
        </div>
        {f.on && !f.other && f.sentAway !== null && <span className="fw-count" title={say('firewallScene.sinceFirewallStarted')}>{rich('firewallScene.sentAway', { value: count(f.sentAway) })}</span>}
      </header>
      <div className="fw-way">
        <div className="fw-lanes">
          {places.map((place, i) => <Lane key={place} place={place} f={f} walkers={walkers} alone={app !== null} at={i} wait={f.other !== null || (rising && f.on)} />)}
        </div>
        <div className="fw-pi"><BoardView model={model} /><span><Icon name="board" size={24} /></span></div>
      </div>
      {!f.other && <p className="fw-key"><span className="come"><Icon name="enter" size={13} /> {say('firewallScene.comesIn')}</span><span className="go"><Icon name="leave" size={13} /> {say('firewallScene.goesOut')}</span>{f.on && <span className="no"><Icon name="close" size={11} /> {say('firewallScene.heldBack')}</span>}</p>}
      {f.other && <p>{f.other === 'ufw' ? rich('firewallScene.hasUfw') : say('firewallScene.hasAlready')}</p>}
      {state === 'off' && <footer><p>{say('firewallScene.nothingStandsBetweenNetwork')}</p><button className="fw-go" onClick={askToStart}><Icon name="shield" size={16} /> {say('firewallScene.turnFirewall')}</button></footer>}
    </section>
  )
}

function Lane({ place, f, walkers, alone, at, wait }: { place: Place; f: Firewall; walkers: Walker[]; alone: boolean; at: number; wait: boolean }) {
  const [turn, setTurn] = useState(-1)
  const key = walkers.map((w) => w.port ?? 'out').join()
  useEffect(() => {
    // Without motion, the words beside it say the same.
    if (wait || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let timer: ReturnType<typeof setInterval>
    const begin = setTimeout(() => {
      setTurn(0)
      timer = setInterval(() => { if (!document.hidden && !isResting()) setTurn((t) => t + 1) }, WALK)
    }, at * (alone ? 220 : WALK / 3))
    return () => { clearTimeout(begin); clearInterval(timer); setTurn(-1) }
  }, [key, at, wait, alone])
  const ins = walkers.filter((w) => w.port !== null)
  const comes = ins.filter((w) => w.open.includes(place)).length
  const goes = walkers.some((w) => w.port === null && w.open.includes(place))
  // Alone, all lanes show the same one, to compare them. Together, they differ.
  const walker = turn < 0 || walkers.length === 0 ? undefined : walkers[(turn + (alone ? 0 : at * 2)) % walkers.length]
  const passes = walker?.open.includes(place)
  const says = f.other ? PLACES[place].who : !f.on ? (place === 'internet' ? say('firewallScene.ifRouterLets') : say('firewallScene.getsEverywhere'))
    : alone ? (comes && goes ? say('firewallScene.inAndOut') : comes ? say('firewallScene.onlyIn') : goes ? say('firewallScene.onlyOut') : say('firewallScene.closed')) : comes ? say('firewallScene.inAtOfPorts', { comes, n: ins.length }) : say('firewallScene.staysOut')
  return (
    <div className={comes || (alone && goes) ? 'fw-lane' : 'fw-lane shut'}>
      <span className="fw-from" title={place === 'home' ? `${PLACES.home.who}: ${f.home}` : PLACES[place].who}><i><Icon name={PLACE_SIGNS[place]} size={19} /></i><span><b>{PLACES[place].name}</b><small>{says}</small></span></span>
      <div className="fw-road">
        <span className="fw-line" />
        <span className="fw-wall" key={walker ? turn : 'still'} data-gate={walker ? (passes ? 'opens' : 'holds') : undefined}>
          <i /><span><i /><i /><i /></span><i />
        </span>
        {walker && <b key={`${key} ${turn}`} className={`fw-visitor ${walker.port === null ? 'out ' : ''}${passes ? 'goes' : 'stays'}`} aria-hidden="true">{walker.port ?? <Icon name="leave" size={15} />}</b>}
      </div>
    </div>
  )
}
