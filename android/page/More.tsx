/** All that has no place of its own at the bottom, in groups. */
import { useMonitor } from '../../src/monitor'
import { useMe } from '../../src/people'
import { connected } from '../../src/probe/vpn'
import { leaveDevice, useApp } from '../../src/store'
import { Avatar } from '../../src/ui/Avatar'
import type { IconName } from '../../src/ui/icons'
import { useVpn } from '../../src/vpn'
import { askToRestart, askToShutDown } from './careful'
import { open } from './nav'
import { Badge, Bar, Next, Row, Scroll, type Tint } from './parts'

type Item = [IconName, Tint, string, string, () => void]
const GROUPS: { name: string; items: Item[] }[] = [
  { name: 'Watch', items: [
    ['gauge', 'teal', 'System Monitor', 'Processor, memory, network, processes', () => { useMonitor.setState({ page: 'cpu', log: null }); open({ is: 'monitor' }) }],
    ['gear', 'slate', 'System services', 'What Linux runs by itself', () => open({ is: 'units' })],
    ['clock', 'amber', 'Scheduled jobs', 'What runs at set times', () => open({ is: 'jobs' })],
  ] },
  { name: 'Connections', items: [
    ['wifi', 'blue', 'Wi-Fi and network', 'Networks in reach, addresses', () => open({ is: 'network' })],
    ['bluetooth', 'blue', 'Bluetooth', 'Speakers, keyboards and more', () => open({ is: 'bluetooth' })],
    ['vpn', 'green', 'VPN', 'WireGuard, OpenVPN, Tailscale', () => open({ is: 'vpn' })],
    ['shield', 'berry', 'Firewall', 'Who may reach which port', () => open({ is: 'firewall' })],
    ['key', 'violet', 'SSH', 'Who may sign in, and how', () => open({ is: 'ssh' })],
    ['network', 'teal', 'Web addresses', 'Names and websites for your apps', () => open({ is: 'web' })],
    ['lock', 'green', 'Secure addresses', 'https for your apps', () => open({ is: 'https' })],
  ] },
  { name: 'Device', items: [
    ['storage', 'teal', 'Storage and disks', 'What takes up the room', () => open({ is: 'storage' })],
    ['backup', 'green', 'Backup', 'Keep a copy, or go back to one', () => open({ is: 'backup' })],
    ['people', 'violet', 'Users', 'People and their rights', () => open({ is: 'users' })],
    ['clock', 'amber', 'Date and time', 'Clock and time zone', () => open({ is: 'time' })],
    ['cpu', 'brick', 'Hardware', 'Speed, interfaces and pins', () => open({ is: 'hardware' })],
  ] },
  { name: 'This app', items: [['halfMoon', 'slate', 'Look', 'Background and text', () => open({ is: 'look' })]] },
]

export function More() {
  const info = useApp((s) => s.info!)
  const on = connected(useVpn((s) => s.vpns)).map((v) => v.name).join(', ')
  return (
    <>
      <Bar root title="More" />
      <Scroll>
        <Me host={info.host} />
        {GROUPS.map((g) => (
          <section key={g.name} className="group"><h2 className="head">{g.name}</h2>
            <div className="card list">{g.items.map(([icon, tint, title, note, run]) => <Row key={title} lead={<Badge icon={icon} tint={tint} />} title={title} note={title === 'VPN' && on ? `Connected to ${on}` : note} end={<Next />} onClick={run} />)}</div>
          </section>
        ))}
        <section className="group"><div className="card list">
          <Row lead={<Badge icon="refresh" tint="slate" />} title="Restart" onClick={askToRestart} />
          <Row lead={<Badge icon="power" tint="brick" />} title="Shut down" onClick={askToShutDown} />
          <Row lead={<Badge icon="leave" tint="slate" />} title="Other devices" note="Disconnects from this one" onClick={leaveDevice} />
        </div></section>
        <p className="footnote">{[info.model, info.os].filter(Boolean).join(', ')}</p>
      </Scroll>
    </>
  )
}

/** Who you are on this device. Opens the page about the users. */
function Me({ host }: { host: string }) {
  const { name, about, role } = useMe()
  return (
    <button className="card me" onClick={() => open({ is: 'users' })}>
      <Avatar name={name} about={about} size={64} />
      <span className="row-text"><b>{about || name}</b><small>{name}@{host}</small><small>{role}</small></span><Next />
    </button>
  )
}
