import { useEffect, useState, type ReactNode } from 'react'
import { careful, hasFirewall, loadFirewall, setPorts, useFirewall } from '../../firewall'
import { closeSite } from '../../flue'
import { goToPage } from '../../manager'
import { lookAtDomain } from '../../names'
import { doorsIn, placesOf } from '../../probe/firewall'
import type { FlueSettings } from '../../probe/flue'
import { isInner, recordOf, type DomainFacts, type Mark } from '../../probe/names'
import { openUrl } from '../../services'
import { useApp } from '../../store'
import { Icon, type IconName } from '../icons'
import { Copy } from '../settings/parts'

interface Gate { id: string; icon: IconName; short: string; mark: Mark; title: string; text: string; more?: ReactNode }

/** What lies between a visitor on the internet and the Pi, and which gates are open. */
export function DomainCheck({ f, name, safe, fit }: { f: FlueSettings; name: string; safe: boolean; fit: boolean }) {
  const network = useApp((s) => s.info?.network ?? null)
  const wall = useFirewall((s) => s.firewall)
  const [facts, setFacts] = useState<DomainFacts | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => { if (hasFirewall()) void loadFirewall() }, [])
  // The answer was about another domain.
  useEffect(() => { setFacts(null); setProblem(null); setOpen(null) }, [name])
  async function check() {
    setBusy(true)
    setProblem(null)
    const answer = await lookAtDomain(name, f.http, f.https)
    setBusy(false)
    if (typeof answer === 'string') setProblem(answer)
    else setFacts(answer)
  }

  const me = network?.cards.find((c) => c.up && c.ipv4[0])?.ipv4[0] ?? 'the address of the Pi'
  const router = network?.router ?? null
  const { name: record, domain } = recordOf(name || 'photos.example.com')
  const ports = [...(f.http ? [[80, f.http]] : []), ...(f.https ? [[443, f.https]] : [])] as [number, number][]
  const shut = !wall?.on ? [] : ports.map(([, to]) => to).filter((to) => !doorsIn(wall).find((d) => d.port === to)?.open.includes('internet'))
  const leads = !!facts?.home && facts.leads.includes(facts.home)
  const letIn = () => careful(shut.length === 1 ? `port ${shut[0]}` : `ports ${shut.join(' and ')}`, name || 'it', () => void setPorts(shut.map((port) => ({ port, open: placesOf(wall!) }))))

  const gates: Gate[] = [
    {
      id: 'domain', icon: 'tag', short: 'Domain', mark: !facts ? 'unknown' : leads ? 'good' : facts.home || !facts.leads.length ? 'open' : 'unknown',
      title: !facts || leads ? 'The domain leads to your home' : !facts.leads.length ? 'The domain leads nowhere yet' : !facts.home ? 'The Pi can’t tell if it leads to your home' : 'The domain leads somewhere else',
      text: !facts ? '' : leads ? facts.home! : !facts.leads.length ? 'Add this line where you bought it' : `It leads to ${facts.leads[0]}${facts.home ? `, and your home is ${facts.home}` : ''}${isInner(facts.leads[0]!) ? '. That one only works at home' : ''}`,
      more: <>
        <dl className="nm-type"><div><dt>Type</dt><dd>A</dd></div><div><dt>Name</dt><dd>{record}<Copy text={record} /></dd></div><div><dt>Value</dt><dd>{facts?.home ? <>{facts.home}<Copy text={facts.home} /></> : 'the address of your home'}</dd></div></dl>
        <small>That is the DNS page of {domain}. A change may take an hour to reach everybody. If your provider gives you a new address from time to time, turn on DynDNS in your router.</small>
      </>,
    },
    {
      id: 'router', icon: 'router', short: 'Router', mark: facts?.back ? 'good' : 'unknown',
      title: facts?.back ? 'Your router lets visitors through' : 'Your router lets visitors through?',
      text: facts?.back ? 'The Pi came in from outside and met itself' : 'Only your router knows. Set this up there',
      more: <>
        <dl className="nm-type two">{ports.map(([from, to]) => <div key={from}><dt>TCP {from}</dt><dd>{me}, port {to}<Copy text={me} /></dd></div>)}</dl>
        <small>Look there for “port forwarding” or “port sharing”. {facts?.home ? <>Your router should show <b>{facts.home}</b> as its own address on the internet. If it shows another one, your provider shares it between several homes, and nobody gets in this way.</> : 'Some providers share one address between several homes. Then nobody gets in this way.'}</small>
        {router && <button type="button" className="pill" onClick={() => openUrl(`http://${router}`)}><Icon name="open" size={13} /> Open the router</button>}
      </>,
    },
    ...(hasFirewall() ? [{
      id: 'wall', icon: 'shield', short: 'Firewall', mark: !wall ? 'unknown' : shut.length ? 'open' : 'good',
      title: !wall ? 'The firewall lets the internet in' : !wall.on ? 'No firewall is on' : shut.length ? 'The firewall keeps the internet out' : 'The firewall lets the internet in',
      text: !wall ? 'Looking…' : !wall.on ? 'Nothing on the Pi stops visitors' : shut.length ? `At ${shut.length === 1 ? 'port' : 'ports'} ${shut.join(' and ')}` : `At ${ports.length === 1 ? 'port' : 'ports'} ${ports.map(([, to]) => to).join(' and ')}`,
      ...(shut.length && { more: <><small>From then on, everybody in the world can knock here. Make sure your app asks for a password.</small><button type="button" className="pill" onClick={letIn}><Icon name="shield" size={13} /> Let the internet in…</button></> }),
    } satisfies Gate] : []),
    {
      id: 'lock', icon: 'lock', short: 'https', mark: safe && fit ? 'good' : 'soft',
      title: safe && fit ? 'It has a certificate' : fit ? 'https is off' : 'No certificate for it yet',
      text: safe && fit ? 'Visitors see the lock in their browser' : fit ? 'Turn it on below' : 'Browsers say “not secure”. The page itself works',
      ...(!fit && { more: <><small>You get one for free from Let’s Encrypt, or where you bought the domain.</small><button type="button" className="pill" onClick={() => { closeSite(); goToPage('certs') }}><Icon name="lock" size={13} /> Show Certificates</button></> }),
    },
  ]
  const good = gates.filter((g) => g.mark === 'good').length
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
        <p role="status"><b>{busy ? 'Looking…' : facts ? (good === gates.length ? 'Everything is ready' : `${good} of ${gates.length} are ready`) : `${gates.length === 4 ? 'Four' : 'Three'} things have to be right`}</b><small>{problem ?? 'The Pi asks Cloudflare which address your home has on the internet.'}</small></p>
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
