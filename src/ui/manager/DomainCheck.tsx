import { useEffect, useState, type ReactNode } from 'react'
import { careful } from '../../firewall'
import { closeSite } from '../../flue'
import { useGates, type Gate } from '../../gates'
import { goToPage } from '../../manager'
import type { FlueSettings } from '../../probe/flue'
import { openUrl } from '../../services'
import { Icon } from '../icons'
import { Copy } from '../settings/parts'

/** What lies between a visitor on the internet and the Pi, and which gates are open. */
export function DomainCheck({ f, name, safe, fit }: { f: FlueSettings; name: string; safe: boolean; fit: boolean }) {
  const { facts, problem, busy, check, gates: all, good, record, domain, ports, me, router, shut, shutText, letIn, says } = useGates(f, name, safe, fit)
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => setOpen(null), [name])
  const more: Partial<Record<Gate['id'], ReactNode>> = {
    domain: <>
      <dl className="nm-type"><div><dt>Type</dt><dd>A</dd></div><div><dt>Name</dt><dd>{record}<Copy text={record} /></dd></div><div><dt>Value</dt><dd>{facts?.home ? <>{facts.home}<Copy text={facts.home} /></> : 'the address of your home'}</dd></div></dl>
      <small>That is the DNS page of {domain}. A change may take an hour to reach everybody. If your provider gives you a new address from time to time, turn on DynDNS in your router.</small>
    </>,
    router: <>
      <dl className="nm-type two">{ports.map(([from, to]) => <div key={from}><dt>TCP {from}</dt><dd>{me}, port {to}<Copy text={me} /></dd></div>)}</dl>
      <small>Look there for “port forwarding” or “port sharing”. {facts?.home ? <>Your router should show <b>{facts.home}</b> as its own address on the internet. If it shows another one, your provider shares it between several homes, and nobody gets in this way.</> : 'Some providers share one address between several homes. Then nobody gets in this way.'}</small>
      {router && <button type="button" className="pill" onClick={() => openUrl(`http://${router}`)}><Icon name="open" size={13} /> Open the router</button>}
    </>,
    ...(shut.length > 0 && { wall: <><small>From then on, everybody in the world can knock here. Make sure your app asks for a password.</small><button type="button" className="pill" onClick={() => careful(shutText, name || 'it', letIn)}><Icon name="shield" size={13} /> Let the internet in…</button></> }),
    ...(!fit && { lock: <><small>You get one for free from Let’s Encrypt, or where you bought the domain.</small><button type="button" className="pill" onClick={() => { closeSite(); goToPage('certs') }}><Icon name="lock" size={13} /> Show Certificates</button></> }),
  }
  const gates = all.map((g) => ({ ...g, more: more[g.id] }))
  // A visitor gets as far as the first gate that is shut for sure. https only decides what the browser says.
  const stops = gates.findIndex((g) => g.mark === 'open')
  const shown = open ?? gates.find((g) => g.mark !== 'good')?.id
  return (
    <section className="nm-check" aria-label="What a visitor needs to get in">
      <div className={`nm-road${busy ? ' busy' : ''}`} aria-hidden="true">
        <span className="nm-end"><Icon name="phone" size={18} /></span>
        {gates.map((g, i) => <span key={g.id} className={`nm-gate ${g.mark}${stops >= 0 && i > stops ? ' far' : ''}`}><i /><b><Icon name={g.mark === 'good' ? 'check' : g.icon} size={15} /></b><small>{g.short}</small></span>)}
        <span className={`nm-end pi${stops >= 0 ? ' far' : ''}`}><i /><b><Icon name="board" size={18} /></b></span>
        {facts && !busy && <u key={`${stops} ${good}`} className={stops >= 0 ? 'stays' : ''} style={{ ['--part' as string]: ((stops >= 0 ? stops : gates.length) + 0.5) / (gates.length + 1) }} />}
      </div>
      <header>
        <p role="status"><b>{says}</b><small>{problem ?? 'The device asks Cloudflare which address your home has on the internet.'}</small></p>
        <button type="button" className="pill" disabled={!name || busy} onClick={() => void check()}><Icon name="refresh" size={13} /> {facts ? 'Check again' : 'Check now'}</button>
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
      {facts && <p className="nm-sure"><Icon name="phone" size={15} /><span>To be sure, turn off Wi-Fi on your phone and open <b>{name || 'your domain'}</b>. From home, nobody can tell for certain.</span></p>}
    </section>
  )
}
