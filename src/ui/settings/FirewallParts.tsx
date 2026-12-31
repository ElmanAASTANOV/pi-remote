import type { CSSProperties, ReactNode } from 'react'
import { say } from '../../language'
import { PLACES, type Place, type Way } from '../../probe/firewall'
import { useApp } from '../../store'
import { BoardView } from '../BoardView'
import { Icon, type IconName } from '../icons'
import { Switch } from './parts'

export const PLACE_SIGNS: Record<Place, IconName> = { home: 'home', tailscale: 'mesh', internet: 'network' }

/** A port number: green while somebody may use it, red with a lock while the firewall blocks it, gray where the firewall has no say. */
export function PortLabel({ port, open }: { port: number | string; open: Place[] | null }) {
  const state = open === null ? '' : open.length ? 'open' : 'blocked'
  return <span className={state ? `fw-port is-${state}` : 'fw-port'} role="img" aria-label={say(state === 'open' ? 'firewallParts.portOpen' : state ? 'firewallParts.portBlocked' : 'firewallParts.port', { port })} title={state === 'blocked' ? say('firewallParts.firewallBlocksPort') : undefined}>{state === 'blocked' && <Icon name="lock" size={11} />}{port}</span>
}

/** The connected device at one end, the places that are open at the other, and a gate between them that shows what the switch does. */
function Road({ open }: { open: Place[] }) {
  const model = useApp((s) => s.info?.model ?? null)
  return (
    <div className="fw-mini" aria-hidden="true">
      <span className="fw-end">{open.length ? open.map((p) => <i key={p}><Icon name={PLACE_SIGNS[p]} size={17} /></i>) : <i><Icon name="network" size={17} /></i>}</span>
      <span className="fw-tube"><b /><b /><b /><span className="fw-gate"><u /><u /></span></span>
      <span className="fw-end pi"><BoardView model={model} /></span>
    </div>
  )
}

/** One way, with a large switch. `open` are the places it leads from or to. */
export function Panel({ way, open, text, locked, onSwitch, children }: { way: Way; open: Place[]; text: string; locked?: string; onSwitch?: (to: boolean) => void; children: ReactNode }) {
  const on = open.length > 0
  return (
    <section className={`fw-panel ${way}${on ? ' on' : ''}`}>
      <header>
        <span className="fw-arrow"><Icon name={way === 'in' ? 'enter' : 'leave'} size={19} /></span>
        <p><b>{way === 'in' ? say('firewallParts.in') : say('firewallParts.out')}</b><small>{text}</small></p>
        {onSwitch ? <Switch on={on} label={way === 'in' ? say('firewallParts.in') : say('firewallParts.out')} onChange={onSwitch} /> : <span className="fw-fixed" role="img" aria-label={say('firewallParts.alwaysOpen')} title={locked}><Icon name="lock" size={14} /></span>}
      </header>
      <Road open={open} />
      {children}
    </section>
  )
}

/** A button for each place. */
export const Choices = ({ way, label, places, open, fixed = [], onFlip }: { way: Way; label: string; places: Place[]; open: Place[]; fixed?: Place[]; onFlip: (place: Place, to: boolean) => void }) => (
  <div className="fw-choices" role="group" aria-label={label} style={{ '--places': places.length } as CSSProperties}>
    {places.map((p) => (
      <button key={p} type="button" aria-pressed={open.includes(p)} disabled={fixed.includes(p)} title={fixed.includes(p) ? say('firewallParts.areConnectedWayRight') : PLACES[p][way === 'in' ? 'who' : 'what']} onClick={() => onFlip(p, !open.includes(p))}>
        <i><Icon name={fixed.includes(p) ? 'lock' : PLACE_SIGNS[p]} size={17} /></i><b>{PLACES[p].short}</b>
      </button>
    ))}
  </div>
)
