/** How visitors get to an app, as its form shows it while somebody types: the ports, the names, the copies and what stands in the way. */
import { useEffect, useState } from 'react'
import { knowsFlue, loadFlue, useFlue } from './flue'
import { urlOf, waysTo } from './probe/flue'
import { wantedPorts, type Draft, type PortUse } from './probe/services'
import { portsInUse, useServices, webHost } from './services'

const TYPING = 350

/** Asks the device about the ports in the form, a moment after the last key. Null while the answer is on its way, a text if there is none. */
function usePorts(ports: number[], name: string): PortUse[] | string | null {
  const version = useServices((s) => s.stoker?.version)
  const key = `${ports.join()} ${version}`
  const [answer, setAnswer] = useState<{ key: string; uses: PortUse[] | string }>({ key: '', uses: [] })
  useEffect(() => {
    let current = true
    const timer = setTimeout(() => void portsInUse(ports, name).then((uses) => current && setAnswer({ key, uses })), TYPING)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [key, name])
  return answer.key === key ? answer.uses : null
}

/** `service` is the one that wants the ports, and `host` a name that it gets with its launch. */
export function useWayIn(d: Draft, service: string, host = '') {
  const own = Number(d.ports.split(/[\s,]+/).filter(Boolean)[0]) || 0
  const from = parseInt(d.forward) || 0
  const wanted = wantedPorts(d)
  const answer = usePorts(wanted, service)
  const { flue, settings } = useFlue()
  useEffect(() => { if (knowsFlue()) void loadFlue() }, [])
  // Stoker went on passing visitors on where nobody added Flue. Only a new port needs it.
  const [had] = useState(d.forward)
  const many = knowsFlue() && d.times > 1
  const missing = knowsFlue() && !!flue && !flue.version && ((d.forward !== had && from > 0 && from !== own) || many)
  const ways = settings && own ? waysTo(settings, [own, ...d.copies]).flatMap((w) => (w.at === 'site' ? [w.site] : [])) : []
  // One that is only typed so far has no settings to open.
  const names = new Map<string, { safe: boolean; url: string; there: boolean }>()
  for (const s of ways) if (s.host !== '*') names.set(s.host, { safe: !!s.certificate, url: urlOf(settings!, s, webHost()), there: true })
  if (host && !names.has(host)) names.set(host, { safe: false, url: settings ? urlOf(settings, { host }, webHost()) : `http://${host}`, there: false })
  return {
    own, from, outside: from || own, wanted, answer, uses: typeof answer === 'string' ? null : answer, many, missing, names, ways,
    /** The port of each further copy, or null for one that gets its port with the change. */
    copies: many ? Array.from({ length: d.times - 1 }, (_, i) => d.copies.filter((p) => p !== own)[i] ?? null) : [],
    /** Flue stands in between. */
    led: many || missing || (!!flue?.version && ((from > 0 && from !== own) || names.size > 0)),
    // The same port in and out is the app itself. Only copies need one port for visitors and others for themselves.
    direct: !from || from === own,
    same: many && from > 0 && from === own,
  }
}
