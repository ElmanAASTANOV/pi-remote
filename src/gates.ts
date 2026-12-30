/** What lies between a visitor on the internet and the device, and which of these gates are open. */
import { useEffect, useState } from 'react'
import { hasFirewall, loadFirewall, setPorts, useFirewall } from './firewall'
import { lookAtDomain } from './names'
import { doorsIn, placesOf } from './probe/firewall'
import type { FlueSettings } from './probe/flue'
import { isInner, recordOf, type DomainFacts, type Mark } from './probe/names'
import { useApp } from './store'
import type { IconName } from './ui/icons'

export interface Gate { id: 'domain' | 'router' | 'wall' | 'lock'; icon: IconName; short: string; mark: Mark; title: string; text: string }

/** `safe` says that https is on, `fit` that there is a certificate for this domain. */
export function useGates(f: FlueSettings, name: string, safe: boolean, fit: boolean) {
  const network = useApp((s) => s.info?.network ?? null)
  const wall = useFirewall((s) => s.firewall)
  const [facts, setFacts] = useState<DomainFacts | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (hasFirewall()) void loadFirewall() }, [])
  // The answer was about another domain.
  useEffect(() => { setFacts(null); setProblem(null) }, [name])
  async function check() {
    setBusy(true)
    setProblem(null)
    const answer = await lookAtDomain(name, f.http, f.https)
    setBusy(false)
    if (typeof answer === 'string') setProblem(answer)
    else setFacts(answer)
  }

  const me = network?.cards.find((c) => c.up && c.ipv4[0])?.ipv4[0] ?? 'the address of the device'
  const { name: record, domain } = recordOf(name || 'photos.example.com')
  const ports = [...(f.http ? [[80, f.http]] : []), ...(f.https ? [[443, f.https]] : [])] as [number, number][]
  const shut = !wall?.on ? [] : ports.map(([, to]) => to).filter((to) => !doorsIn(wall).find((d) => d.port === to)?.open.includes('internet'))
  const leads = !!facts?.home && facts.leads.includes(facts.home)
  const gates: Gate[] = [
    {
      id: 'domain', icon: 'tag', short: 'Domain', mark: !facts ? 'unknown' : leads ? 'good' : facts.home || !facts.leads.length ? 'open' : 'unknown',
      title: !facts || leads ? 'The domain leads to your home' : !facts.leads.length ? 'The domain leads nowhere yet' : !facts.home ? 'The device can’t tell if it leads to your home' : 'The domain leads somewhere else',
      text: !facts ? '' : leads ? facts.home! : !facts.leads.length ? 'Add this line where you bought it' : `It leads to ${facts.leads[0]}${facts.home ? `, and your home is ${facts.home}` : ''}${isInner(facts.leads[0]!) ? '. That one only works at home' : ''}`,
    },
    {
      id: 'router', icon: 'router', short: 'Router', mark: facts?.back ? 'good' : 'unknown',
      title: facts?.back ? 'Your router lets visitors through' : 'Your router lets visitors through?',
      text: facts?.back ? 'The device came in from outside and met itself' : 'Only your router knows. Set this up there',
    },
    ...(hasFirewall() ? [{
      id: 'wall', icon: 'shield', short: 'Firewall', mark: !wall ? 'unknown' : shut.length ? 'open' : 'good',
      title: !wall ? 'The firewall lets the internet in' : !wall.on ? 'No firewall is on' : shut.length ? 'The firewall keeps the internet out' : 'The firewall lets the internet in',
      text: !wall ? 'Looking…' : !wall.on ? 'Nothing on the device stops visitors' : shut.length ? `At ${shut.length === 1 ? 'port' : 'ports'} ${shut.join(' and ')}` : `At ${ports.length === 1 ? 'port' : 'ports'} ${ports.map(([, to]) => to).join(' and ')}`,
    } satisfies Gate] : []),
    {
      id: 'lock', icon: 'lock', short: 'https', mark: safe && fit ? 'good' : 'soft',
      title: safe && fit ? 'It has a certificate' : fit ? 'https is off' : 'No certificate for it yet',
      text: safe && fit ? 'Visitors see the lock in their browser' : fit ? 'Turn it on below' : 'Browsers say “not secure”. The page itself works',
    },
  ]
  const good = gates.filter((g) => g.mark === 'good').length
  return {
    facts, problem, busy, check, gates, good, record, domain, ports, me, shut, router: network?.router ?? null,
    /** The words for the question before the firewall opens, and what opens it. */
    shutText: shut.length === 1 ? `port ${shut[0]}` : `ports ${shut.join(' and ')}`,
    letIn: () => void setPorts(shut.map((port) => ({ port, open: placesOf(wall!) }))),
    says: busy ? 'Looking…' : facts ? (good === gates.length ? 'Everything is ready' : `${good} of ${gates.length} are ready`) : `${gates.length === 4 ? 'Four' : 'Three'} things have to be right`,
  }
}
