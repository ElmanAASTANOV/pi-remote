/** A made-up firewall for the browser demo. ?firewall=on starts with it on, =home without Tailscale, =ufw with another one in charge, &via=tailscale when this Mac comes in over Tailscale, =fails with rules that would lock this Mac out, =broken with rules the device could not load. */
import type { Backend, SshError } from './backend'
import type { FirewallRules, NetApp, Place } from './probe/firewall'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

export type DemoApp = Pick<NetApp, 'title' | 'service' | 'runner'> & { doors: { port: number; to: number | null }[] }

/** `services` are the made-up services with their ports. */
export function demoFirewall(mayBeRoot: () => boolean, services: () => DemoApp[]): Required<Pick<Backend, 'firewall' | 'setFirewall'>> {
  const how = new URLSearchParams(location.search).get('firewall')
  const via: Place = new URLSearchParams(location.search).get('via') === 'tailscale' ? 'tailscale' : 'home'
  const on = how === 'on' || how === 'home'
  // Without Tailscale, the device does not speak of it.
  const known = (places: Place[]) => places.filter((p) => p !== 'tailscale' || how !== 'home')
  const NEAR = known(['home', 'tailscale'])
  const ALL = known(['home', 'tailscale', 'internet'])
  const ports = new Map<number, Place[]>(on ? [[80, NEAR], [3000, []], [9001, known(['tailscale'])], [8080, NEAR], [22, NEAR]] : [])
  const out = new Map<string, Place[]>(on ? [['stoker/door-bell', ['home']]] : [])
  let kept: Pick<FirewallRules, 'on' | 'fresh' | 'own'> = { on, own: [], fresh: { in: NEAR, out: ALL } }
  let sentAway = on ? 128 : 0
  return {
    async firewall(_, count) {
      await wait(250)
      const other = (title: string, port: number, group: string): DemoApp & { group: string } => ({ title, group, service: null, runner: null, doors: [{ port, to: null }] })
      const all = [...services().map((s) => ({ ...s, group: `stoker/${s.service}` })), other('weather', 8080, 'weather.service'), other('SSH', 22, 'ssh.service')]
      // What was open before the firewall came stays open for the networks you trust.
      if (!kept.on) for (const d of all.flatMap((a) => a.doors)) if (!ports.has(d.port)) ports.set(d.port, NEAR)
      if (kept.on) sentAway += Math.round(Math.random() * 2)
      return {
        ...kept, sentAway: count ? sentAway : null, noLimits: null, broken: how === 'broken' && !kept.on, other: how === 'ufw' ? 'ufw' : null, tailscale: how !== 'home', home: '192.168.1.x', inside: [{ port: 631, title: 'Printing' }],
        apps: all.map((a) => ({
          ...a, why: null, out: out.get(a.group) ?? (a.service ? kept.fresh.out : ALL),
          doors: a.doors.map((d) => ({ ...d, open: ports.get(d.port) ?? kept.fresh.in, fixed: d.port === 22 ? [via] : [] })),
        })),
      }
    },
    async setFirewall(target, rules) {
      await wait(120)
      if (target.as && !mayBeRoot()) throw { kind: 'needsPassword', message: 'The device asks for your password first' } satisfies SshError
      await wait(how === 'fails' ? 5000 : 1500)
      if (how === 'fails') throw { kind: 'unreachable', message: 'The Pi did not answer under the new rules, so it took the old ones back. Nothing has changed.' } satisfies SshError
      for (const r of rules.ports) ports.set(r.port, r.open)
      for (const r of rules.out) out.set(r.group, r.open)
      if (rules.on && !kept.on) sentAway = 0
      kept = { on: rules.on, fresh: rules.fresh, own: rules.own }
    },
  }
}
