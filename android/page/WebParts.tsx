/** What the pages about web addresses share: the cards that show which address opens what, and the signs in them. */
import { useUpdateOf } from '../../src/shop'
import { useEffect, type ReactNode } from 'react'
import { useMonitor } from '../../src/monitor'
import { gapsIn, leaveFlue, openFlue, useFlue } from '../../src/flue'
import { setPorts } from '../../src/firewall'
import { list as allOf, say } from '../../src/language'
import { placesOf } from '../../src/probe/firewall'
import { paceText, type FlueSettings } from '../../src/probe/flue'
import type { Runner, Service } from '../../src/probe/services'
import { useServices } from '../../src/services'
import { useApp } from '../../src/store'
import { FlueSign } from '../../src/ui/FlueSign'
import { Icon, type IconName } from '../../src/ui/icons'
import { SiteTile } from '../../src/ui/manager/WebParts'
import { useWall } from '../../src/ui/ServiceReach'
import { open } from './nav'
import { Badge, buzz } from './parts'

export const FlueBadge = () => <span className="badge flue-badge"><FlueSign size={23} /></span>
export const SiteBadge = () => <SiteTile size={42} />
export const AppBadge = ({ runner }: { runner: Runner }) => <Badge icon={runner === 'node' ? 'node' : 'program'} tint={runner === 'node' ? 'green' : 'amber'} />

/** The apps on the device, without Flue itself. */
export const useApps = () => (useServices((s) => s.list)?.services ?? []).filter((s) => s.name !== 'flue')

/** Follows what Flue does, as long as the page is in sight. */
export function useFlueLive(mayPause = false) {
  const live = useApp((s) => s.live && !s.away)
  const { every, paused } = useMonitor()
  const rests = useFlue((s) => mayPause && paused && !!s.status)
  useEffect(() => {
    if (!live || rests) return
    void openFlue()
    return leaveFlue
  }, [live, every, rests])
}

/** Stays until the new version is on the device. */
export function UpdateStrip() {
  const { flue, doing } = useFlue()
  const newer = useUpdateOf('flue')
  if (!flue?.version || !newer) return null
  if (doing) return <p className="strip" role="status"><i className="spinner" /><span>{doing.step}…</span></p>
  return <div className="strip"><p><b>{say('webParts.flueHere', { version: newer.version })}</b><small>{say('webParts.deviceHasNobodyNotices', { version: flue.version })}</small></p><button className="soft" onClick={() => open({ is: 'store-app', id: 'flue' }, 'store')}>{say('dockApps.show')}</button></div>
}

/** What the firewall should do about Flue. With `only`, it looks just at those ports. */
export function WallHints({ f, apps, only }: { f: FlueSettings; apps: Service[]; only?: number[] }) {
  const wall = useWall(JSON.stringify([f.site, f.forward]))
  if (!wall?.on) return null
  const { shut, past } = gapsIn(wall, f, apps, only)
  return (
    <>
      {shut.length > 0 && <div className="problem" role="alert">{say('web.firewallKeepsVisitorsAway', { n: shut.length, ports: allOf(shut) })}<button className="soft" onClick={() => void setPorts(shut.map((port) => ({ port, open: placesOf(wall).filter((p) => p !== 'internet') })))}>{say('flue.openHome')}</button></div>}
      {past.length > 0 && <div className="strip"><p>{say('web.visitorsCanStillGet', { n: past.length, ports: allOf(past) })}</p><button className="soft" onClick={() => void setPorts(past.map((port) => ({ port, open: [] })))}>{past.length === 1 ? say('firewall.closeIt') : say('serviceReach.closeThem')}</button></div>}
    </>
  )
}

export interface Way { key: string; name: ReactNode; note: string; safe: boolean; icon: IconName; pace?: number; dead?: boolean; run?: () => void }
/** Addresses on top, what they open below, and a line that leads down. Dots run along it, faster the more goes on. */
export function Linked({ ways, blank, off = false, loose = false, label, children }: { ways: Way[]; /** Stands in for an address where there is none. */ blank?: { text: string; note: string; run?: () => void }; off?: boolean; /** The address opens nothing yet. */ loose?: boolean; label?: string; children: ReactNode }) {
  const pace = ways.reduce((n, w) => n + (w.dead ? 0 : (w.pace ?? 0)), 0)
  const dead = ways.length > 0 && ways.every((w) => w.dead)
  const inside = (w: Way) => (
    <>
      <span className={w.safe ? 'leads-sign safe' : 'leads-sign'}><Icon name={w.icon} size={20} /></span>
      <span className="row-text"><b>{w.name}</b><small>{w.note}</small></span>
      {(w.dead || w.pace !== undefined) && <span className={w.dead ? 'leads-pace bad' : w.pace ? 'leads-pace on' : 'leads-pace'}>{w.dead ? say('bluetooth.noAnswer') : w.pace ? paceText(w.pace) : say('webParts.quiet')}</span>}
    </>
  )
  return (
    <article className={`card leads${off ? ' off' : ''}${loose || !ways.length ? ' loose' : ''}${dead ? ' dead' : ''}`} aria-label={label}>
      <span className="leads-rail" aria-hidden="true">{pace > 0 && <i style={{ animationDuration: `${Math.max(0.35, 1.5 - Math.log2(1 + pace) / 4)}s` }} />}</span>
      {ways.map((w) => w.run ? <button type="button" key={w.key} className="row" onClick={() => { buzz(6); w.run!() }}>{inside(w)}</button> : <div key={w.key} className="row">{inside(w)}</div>)}
      {!ways.length && blank && (blank.run
        ? <button type="button" className="row" onClick={blank.run}><span className="leads-sign none"><Icon name="plus" size={20} /></span><span className="row-text"><b>{blank.text}</b><small>{blank.note}</small></span></button>
        : <div className="row"><span className="leads-sign none"><Icon name="network" size={20} /></span><span className="row-text"><b>{blank.text}</b><small>{blank.note}</small></span></div>)}
      {children}
    </article>
  )
}
/** The lower end of such a card. */
export const Target = ({ lead, title, note, onClick }: { lead: ReactNode; title: string; note: ReactNode; onClick?: () => void }) => {
  const inside = <>{lead}<span className="row-text"><b>{title}</b><small>{note}</small></span>{onClick && <Icon name="dots" size={20} />}</>
  return onClick ? <button type="button" className="row target" onClick={onClick}>{inside}</button> : <div className="row target">{inside}</div>
}
