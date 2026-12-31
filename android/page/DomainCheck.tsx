/** What a visitor from the internet passes on the way to the device, and what is left to do at each of these gates. */
import { useEffect, useState, type ReactNode } from 'react'
import { rich, say } from '../../src/language'
import { lettingIn } from '../../src/firewall'
import { useGates, type Gate } from '../../src/gates'
import type { FlueSettings } from '../../src/probe/flue'
import { openUrl } from '../../src/services'
import { Icon } from '../../src/ui/icons'
import { letIn } from './careful'
import { open } from './nav'
import { buzz, Facts, TextButton } from './parts'

export function DomainCheck({ f, name, safe, fit }: { f: FlueSettings; name: string; safe: boolean; fit: boolean }) {
  const g = useGates(f, name, safe, fit)
  const [chosen, setChosen] = useState<string | null>(null)
  useEffect(() => setChosen(null), [name])
  const home = g.facts?.home
  const more: Partial<Record<Gate['id'], ReactNode>> = {
    domain: <>
      <Facts facts={[[say('domainCheck.type'), 'A'], [say('domainCheck.name'), g.record, true], [say('domainCheck.value'), home ?? say('domainCheck.addressHome'), !!home]]} />
      <small>{say('domainCheck.dnsPageChangeMay', { domain: g.domain })}</small>
    </>,
    router: <>
      <Facts facts={g.ports.map(([from, to]) => [say('domainCheck.tcp', { from }), say('domainCheck.port', { me: g.me, to })])} />
      <small>{say('domainCheck.lookThere')} {home ? rich('domainCheck.shouldShow', { home }) : say('domainCheck.someShare')}</small>
      {g.router && <TextButton onClick={() => openUrl(`http://${g.router}`)}>{say('domainCheck.openRouter')}</TextButton>}
    </>,
    ...(g.shut.length > 0 && { wall: <><small>{say('domainCheck.fromThenEverybodyWorld')}</small><TextButton onClick={() => letIn(...lettingIn(g.shut, name), g.letIn)}>{say('domainCheck.letInternet2')}</TextButton></> }),
    ...(!fit && { lock: <><small>{say('domainCheck.getOneFreeFrom')}</small><TextButton onClick={() => open({ is: 'https' })}>{say('domainCheck.showCertificates2')}</TextButton></> }),
  }
  const shown = chosen ?? (g.facts ? g.gates.find((x) => x.mark !== 'good')?.id : null)
  return (
    <section className="card way-in" aria-label={say('domainCheck.whatVisitorNeedsGet')}>
      <header><p role="status"><b>{g.says}</b><small>{g.problem ?? say('domainCheck.deviceAsksCloudflareWhichAddress')}</small></p>
        <button type="button" className="soft" disabled={!name || g.busy} onClick={() => { buzz(6); void g.check() }}>{g.busy ? <i className="spinner" /> : <Icon name="refresh" size={18} />}{g.facts ? say('users.again') : say('domainCheck.check')}</button></header>
      <ol>{g.gates.map((x) => (
        <li key={x.id} className={`way-gate is-${g.facts ? x.mark : 'unknown'}`}>
          <button type="button" aria-expanded={g.facts && more[x.id] ? shown === x.id : undefined} disabled={!g.facts || !more[x.id]} onClick={() => setChosen(shown === x.id ? '' : x.id)}>
            <i><Icon name={g.facts && x.mark === 'good' ? 'check' : x.icon} size={20} /></i><span className="row-text full"><b>{x.title}</b>{x.text && <small>{x.text}</small>}</span>{g.facts && more[x.id] && <span className={shown === x.id ? 'unfold on' : 'unfold'}><Icon name="chevron" size={18} /></span>}
          </button>
          {g.facts && shown === x.id && more[x.id] && <div>{more[x.id]}</div>}
        </li>
      ))}</ol>
      {g.facts && <p className="way-sure"><Icon name="phone" size={18} /><span>{rich('domainCheck.sureHere', { name: name || say('domainCheck.yourDomain') })}</span></p>}
    </section>
  )
}

/** Where an address shall work. */
export const Where = ({ real, set, disabled }: { real: boolean; set: (real: boolean) => void; disabled: boolean }) => (
  <div className="where" role="radiogroup" aria-label={say('serviceForm.whereShouldWork')}>
    {([[false, 'home', say('homeLocks.atHome'), say('domainCheck.readyOnce')], [true, 'network', say('where.onTheInternet'), say('domainCheck.needsOwnDomain')]] as const).map(([is, icon, title, note]) => (
      <button key={title} type="button" role="radio" aria-checked={real === is} disabled={disabled} onClick={() => { buzz(6); set(is) }}><Icon name={icon} size={28} /><b>{title}</b><small>{note}</small></button>
    ))}
  </div>
)
