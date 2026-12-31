/** What lies between a visitor on the internet and the device, and which of these gates are open. */
import { useEffect, useState } from 'react'
import { list, say } from './language'
import { hasFirewall, loadFirewall, setPorts, useFirewall } from './firewall'
import { lookAtDomain } from './names'
import { doorsIn, placesOf } from './probe/firewall'
import type { FlueSettings } from './probe/flue'
import { isInner, recordOf, type DomainFacts, type Mark } from './probe/names'
import { useApp } from './store'
import type { IconName } from './ui/icons'

export interface Gate { id: 'domain' | 'router' | 'wall' | 'lock'; icon: IconName; short: string; mark: Mark; title: string; text: string }

/** `safe` says that https is on, `fit` that there is a certificate for this domain. */
const sayPorts = (ports: number[]) => say('gates.atPorts', { n: ports.length, ports: list(ports) })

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

  const me = network?.cards.find((c) => c.up && c.ipv4[0])?.ipv4[0] ?? say('gates.addressDevice')
  const { name: record, domain } = recordOf(name || 'photos.example.com')
  const ports = [...(f.http ? [[80, f.http]] : []), ...(f.https ? [[443, f.https]] : [])] as [number, number][]
  const shut = !wall?.on ? [] : ports.map(([, to]) => to).filter((to) => !doorsIn(wall).find((d) => d.port === to)?.open.includes('internet'))
  const leads = !!facts?.home && facts.leads.includes(facts.home)
  const gates: Gate[] = [
    {
      id: 'domain', icon: 'tag', short: say('gates.domain'), mark: !facts ? 'unknown' : leads ? 'good' : facts.home || !facts.leads.length ? 'open' : 'unknown',
      title: !facts || leads ? say('gates.domainLeadsHome') : !facts.leads.length ? say('gates.domainLeadsNowhereYet') : !facts.home ? say('gates.deviceCantTellIf') : say('gates.domainLeadsSomewhereElse'),
      text: !facts ? '' : leads ? facts.home! : !facts.leads.length ? say('gates.addLineWhereBought') : facts.home ? say(isInner(facts.leads[0]!) ? 'gates.leadsToHomeInner' : 'gates.leadsToHome', { lead: facts.leads[0], home: facts.home }) : say(isInner(facts.leads[0]!) ? 'gates.leadsToInner' : 'gates.leadsTo', { lead: facts.leads[0] }),
    },
    {
      id: 'router', icon: 'router', short: say('gates.router'), mark: facts?.back ? 'good' : 'unknown',
      title: facts?.back ? say('gates.routerLetsVisitorsThrough') : say('gates.routerLetsVisitorsThrough2'),
      text: facts?.back ? say('gates.deviceCameFromOutside') : say('gates.onlyRouterKnowsSet'),
    },
    ...(hasFirewall() ? [{
      id: 'wall', icon: 'shield', short: say('gates.firewall'), mark: !wall ? 'unknown' : shut.length ? 'open' : 'good',
      title: !wall ? say('gates.firewallLetsInternet') : !wall.on ? say('gates.noFirewall') : shut.length ? say('gates.firewallKeepsInternetOut') : say('gates.firewallLetsInternet'),
      text: !wall ? say('gates.looking') : !wall.on ? say('gates.nothingDeviceStopsVisitors') : sayPorts(shut.length ? shut : ports.map(([, to]) => to)),
    } satisfies Gate] : []),
    {
      id: 'lock', icon: 'lock', short: 'https', mark: safe && fit ? 'good' : 'soft',
      title: safe && fit ? say('gates.hasCertificate') : fit ? say('gates.httpsOff') : say('gates.noCertificateYet'),
      text: safe && fit ? say('gates.visitorsSeeLockTheir') : fit ? say('gates.turnBelow') : say('gates.browsersSayNotSecure'),
    },
  ]
  const good = gates.filter((g) => g.mark === 'good').length
  return {
    facts, problem, busy, check, gates, good, record, domain, ports, me, shut, router: network?.router ?? null,
    /** Opens the firewall for them. */
    letIn: () => void setPorts(shut.map((port) => ({ port, open: placesOf(wall!) }))),
    says: busy ? say('gates.looking') : facts ? (good === gates.length ? say('gates.everythingReady') : say('gates.areReady', { good, n: gates.length })) : say(gates.length === 4 ? 'gates.fourThings' : 'gates.threeThings'),
  }
}
