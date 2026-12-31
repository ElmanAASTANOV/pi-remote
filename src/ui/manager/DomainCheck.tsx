import { useEffect, useState, type ReactNode } from 'react'
import { rich, say } from '../../language'
import { careful, lettingIn } from '../../firewall'
import { closeSite } from '../../flue'
import { useGates, type Gate } from '../../gates'
import { goToPage } from '../../manager'
import type { FlueSettings } from '../../probe/flue'
import { openUrl } from '../../services'
import { Icon } from '../icons'
import { Copy } from '../settings/parts'

/** What lies between a visitor on the internet and the Pi, and which gates are open. */
export function DomainCheck({ f, name, safe, fit }: { f: FlueSettings; name: string; safe: boolean; fit: boolean }) {
  const { facts, problem, busy, check, gates: all, good, record, domain, ports, me, router, shut, letIn, says } = useGates(f, name, safe, fit)
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => setOpen(null), [name])
  const more: Partial<Record<Gate['id'], ReactNode>> = {
    domain: <>
      <dl className="nm-type"><div><dt>{say('domainCheck.type')}</dt><dd>A</dd></div><div><dt>{say('domainCheck.name')}</dt><dd>{record}<Copy text={record} /></dd></div><div><dt>{say('domainCheck.value')}</dt><dd>{facts?.home ? <>{facts.home}<Copy text={facts.home} /></> : say('domainCheck.addressHome')}</dd></div></dl>
      <small>{say('domainCheck.dnsPageChangeMay', { domain })}</small>
    </>,
    router: <>
      <dl className="nm-type two">{ports.map(([from, to]) => <div key={from}><dt>{say('domainCheck.tcp', { from })}</dt><dd>{say('domainCheck.port', { me, to })}<Copy text={me} /></dd></div>)}</dl>
      <small>{say('domainCheck.lookThere')} {facts?.home ? rich('domainCheck.shouldShow', { home: facts.home }) : say('domainCheck.someShare')}</small>
      {router && <button type="button" className="pill" onClick={() => openUrl(`http://${router}`)}><Icon name="open" size={13} /> {say('domainCheck.openRouter')}</button>}
    </>,
    ...(shut.length > 0 && { wall: <><small>{say('domainCheck.fromThenEverybodyWorld')}</small><button type="button" className="pill" onClick={() => careful(...lettingIn(shut, name), letIn)}><Icon name="shield" size={13} /> {say('domainCheck.letInternet')}</button></> }),
    ...(!fit && { lock: <><small>{say('domainCheck.getOneFreeFrom')}</small><button type="button" className="pill" onClick={() => { closeSite(); goToPage('certs') }}><Icon name="lock" size={13} /> {say('domainCheck.showCertificates')}</button></> }),
  }
  const gates = all.map((g) => ({ ...g, more: more[g.id] }))
  // A visitor gets as far as the first gate that is shut for sure. https only decides what the browser says.
  const stops = gates.findIndex((g) => g.mark === 'open')
  const shown = open ?? gates.find((g) => g.mark !== 'good')?.id
  return (
    <section className="nm-check" aria-label={say('domainCheck.whatVisitorNeedsGet')}>
      <div className={`nm-road${busy ? ' busy' : ''}`} aria-hidden="true">
        <span className="nm-end"><Icon name="phone" size={18} /></span>
        {gates.map((g, i) => <span key={g.id} className={`nm-gate ${g.mark}${stops >= 0 && i > stops ? ' far' : ''}`}><i /><b><Icon name={g.mark === 'good' ? 'check' : g.icon} size={15} /></b><small>{g.short}</small></span>)}
        <span className={`nm-end pi${stops >= 0 ? ' far' : ''}`}><i /><b><Icon name="board" size={18} /></b></span>
        {facts && !busy && <u key={`${stops} ${good}`} className={stops >= 0 ? 'stays' : ''} style={{ ['--part' as string]: ((stops >= 0 ? stops : gates.length) + 0.5) / (gates.length + 1) }} />}
      </div>
      <header>
        <p role="status"><b>{says}</b><small>{problem ?? say('domainCheck.deviceAsksCloudflareWhich')}</small></p>
        <button type="button" className="pill" disabled={!name || busy} onClick={() => void check()}><Icon name="refresh" size={13} /> {facts ? say('domainCheck.checkAgain') : say('domainCheck.checkNow')}</button>
      </header>
      {facts && <ol>
        {gates.map((g) => (
          <li key={g.id} className={g.mark}>
            <button type="button" aria-expanded={g.more ? shown === g.id : undefined} disabled={!g.more} onClick={() => setOpen(shown === g.id ? '' : g.id)}>
              <i><Icon name={g.mark === 'good' ? 'check' : g.mark === 'open' ? 'close' : g.mark === 'soft' ? 'lock' : 'dots'} size={12} /></i><span><b>{g.title}</b><small>{g.text}</small></span>{g.more && <Icon name="chevron" size={13} />}
            </button>
            {g.more && shown === g.id && <div>{g.more}</div>}
          </li>
        ))}
      </ol>}
      {facts && <p className="nm-sure"><Icon name="phone" size={15} /><span>{rich('domainCheck.sure', { name: name || say('domainCheck.yourDomain') })}</span></p>}
    </section>
  )
}
