/** What a visitor from the internet passes on the way to the device, and what is left to do at each of these gates. */
import { useEffect, useState, type ReactNode } from 'react'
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
      <Facts facts={[['Type', 'A'], ['Name', g.record, true], ['Value', home ?? 'the address of your home', !!home]]} />
      <small>That is the DNS page of {g.domain}. A change may take an hour to reach everybody. If your provider gives you a new address from time to time, turn on DynDNS in your router.</small>
    </>,
    router: <>
      <Facts facts={g.ports.map(([from, to]) => [`TCP ${from}`, `${g.me}, port ${to}`])} />
      <small>Look there for “port forwarding” or “port sharing”. {home ? <>Your router should show <b>{home}</b> as its own address on the internet. If it shows another one, your provider shares it between several homes, and nobody gets in this way.</> : 'Some providers share one address between several homes. Then nobody gets in this way.'}</small>
      {g.router && <TextButton onClick={() => openUrl(`http://${g.router}`)}>Open the router</TextButton>}
    </>,
    ...(g.shut.length > 0 && { wall: <><small>From then on, everybody in the world can knock here. Make sure your app asks for a password.</small><TextButton onClick={() => letIn(...lettingIn(g.shut, name), g.letIn)}>Let the internet in</TextButton></> }),
    ...(!fit && { lock: <><small>You get one for free from Let’s Encrypt, or where you bought the domain.</small><TextButton onClick={() => open({ is: 'https' })}>Show certificates</TextButton></> }),
  }
  const shown = chosen ?? (g.facts ? g.gates.find((x) => x.mark !== 'good')?.id : null)
  return (
    <section className="card way-in" aria-label="What a visitor needs to get in">
      <header><p role="status"><b>{g.says}</b><small>{g.problem ?? 'The device asks Cloudflare which address your home has on the internet'}</small></p>
        <button type="button" className="soft" disabled={!name || g.busy} onClick={() => { buzz(6); void g.check() }}>{g.busy ? <i className="spinner" /> : <Icon name="refresh" size={18} />}{g.facts ? 'Again' : 'Check'}</button></header>
      <ol>{g.gates.map((x) => (
        <li key={x.id} className={`way-gate is-${g.facts ? x.mark : 'unknown'}`}>
          <button type="button" aria-expanded={g.facts && more[x.id] ? shown === x.id : undefined} disabled={!g.facts || !more[x.id]} onClick={() => setChosen(shown === x.id ? '' : x.id)}>
            <i><Icon name={g.facts && x.mark === 'good' ? 'check' : x.icon} size={20} /></i><span className="row-text full"><b>{x.title}</b>{x.text && <small>{x.text}</small>}</span>{g.facts && more[x.id] && <span className={shown === x.id ? 'unfold on' : 'unfold'}><Icon name="chevron" size={18} /></span>}
          </button>
          {g.facts && shown === x.id && more[x.id] && <div>{more[x.id]}</div>}
        </li>
      ))}</ol>
      {g.facts && <p className="way-sure"><Icon name="phone" size={18} /><span>To be sure, turn off Wi-Fi on this phone and open <b>{name || 'your domain'}</b>. From home, nobody can tell for certain.</span></p>}
    </section>
  )
}

/** Where an address shall work. */
export const Where = ({ real, set, disabled }: { real: boolean; set: (real: boolean) => void; disabled: boolean }) => (
  <div className="where" role="radiogroup" aria-label="Where should it work?">
    {([[false, 'home', 'At home', 'Ready at once'], [true, 'network', 'On the internet', 'Needs your own domain']] as const).map(([is, icon, title, note]) => (
      <button key={title} type="button" role="radio" aria-checked={real === is} disabled={disabled} onClick={() => { buzz(6); set(is) }}><Icon name={icon} size={28} /><b>{title}</b><small>{note}</small></button>
    ))}
  </div>
)
