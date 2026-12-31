import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { say } from '../../language'
import type { NetworkCard } from '../../probe/read'
import { Icon, square, type IconName } from '../icons'

export type Tint = 'teal' | 'blue' | 'indigo' | 'green' | 'amber' | 'berry' | 'slate' | 'orange' | 'brick' | 'lime' | 'mint'

/** A sign on a small coloured plate. */
export const Tile = ({ icon, tint, size = 26 }: { icon: IconName; tint: Tint; size?: number }) => (
  <span className={`tile ${tint}`} style={{ ...square(size), borderRadius: '27%' }}><Icon name={icon} size={size * 0.64} /></span>
)

/** One page of the settings, with its name and colour on top. */
export function Page({ icon, tint, title, about, actions, children }: { icon: IconName; tint: Tint; title: string; about: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className={`page settings-page ${tint}`}>
      <header className="page-top">
        <Tile icon={icon} tint={tint} size={46} />
        <div><h2>{title}</h2><p>{about}</p></div>
        {actions}
      </header>
      {children}
    </div>
  )
}

/** A row that is left out when the device gave no value for it. */
export function Row({ name, children }: { name: ReactNode; children: ReactNode }) {
  if (children === null || children === undefined || children === '' || children === false) return null
  return <div className="row"><dt>{name}</dt><dd>{children}</dd></div>
}

export function Meter({ part, label }: { part: number; label: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, part)) * 100)
  return (
    <div className={percent >= 90 ? 'meter full' : 'meter'} role="meter" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${percent}%` }} />
    </div>
  )
}

export function Copy({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button type="button" className="copy" title={copied ? say('parts.copied') : say('parts.copy', { text })} aria-label={say('parts.copy', { text })}
      onClick={() => void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200) })}>
      <Icon name={copied ? 'check' : 'copy'} size={14} />
    </button>
  )
}

/** The addresses that few people need, behind a click. */
export function MoreAddresses({ card }: { card: NetworkCard }) {
  const [more, setMore] = useState(false)
  if (!card.mac && card.ipv6.length === 0 && card.ipv4.length < 2) return null
  return (
    <>
      <button className="link" aria-expanded={more} onClick={() => setMore(!more)}>{more ? say('parts.fewerAddresses') : say('parts.moreAddresses')}</button>
      {more && (
        <dl className="small-facts">
          {card.ipv4.slice(1).map((a) => <div key={a}><dt>{'IP'}</dt><dd>{a}<Copy text={a} /></dd></div>)}
          {card.ipv6.map((a) => <div key={a}><dt>{'IPv6'}</dt><dd>{a}<Copy text={a} /></dd></div>)}
          {card.mac && <div><dt>{say('parts.hardware')}</dt><dd>{card.mac}<Copy text={card.mac} /></dd></div>}
        </dl>
      )}
    </>
  )
}

export const State = ({ good, children }: { good: boolean; children: ReactNode }) => <span className={good ? 'state good' : 'state'}><i />{children}</span>

export function Switch({ on, label, disabled, onChange }: { on: boolean; label: string; disabled?: boolean; onChange: (on: boolean) => void }) {
  return <button type="button" className="switch" role="switch" aria-checked={on} aria-label={label} title={label} disabled={disabled} onClick={() => onChange(!on)}><i /></button>
}

/** Lies over the whole app, not only over its window. */
export const OverAll = ({ children }: { children: ReactNode }) => createPortal(<div className="veil">{children}</div>, document.body)
