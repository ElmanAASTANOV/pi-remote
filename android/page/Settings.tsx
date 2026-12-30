/** The settings of the device and of this app, as on any phone: one list with groups. */
import { useBluetooth } from '../../src/bluetooth'
import { useFirewall } from '../../src/firewall'
import { bytes } from '../../src/format'
import { useMe } from '../../src/people'
import { doorsIn } from '../../src/probe/firewall'
import { connected } from '../../src/probe/vpn'
import { leaveDevice, useApp } from '../../src/store'
import { Avatar } from '../../src/ui/Avatar'
import { BoardView } from './Board'
import type { IconName } from '../../src/ui/icons'
import { useVpn } from '../../src/vpn'
import { BUILT_IN, LIVING, useWallpaper } from '../../src/wallpaper'
import { useWifi } from '../../src/wifi'
import { askToRestart, askToShutDown } from './careful'
import { showFind } from './layers'
import { open, type Page } from './nav'
import { Badge, Bar, IconButton, Next, Row, Scroll, type Tint } from './parts'
import { useLook } from './theme'
import { useNews, useUpdates } from './versions'

type Item = [IconName, Tint, title: string, note: string, Page]

export function SettingsHome() {
  const info = useApp((s) => s.info!)
  const wifi = useWifi((s) => s.wifi)
  const bluetooth = useBluetooth((s) => s.bluetooth)
  const wall = useFirewall((s) => s.firewall)
  const on = connected(useVpn((s) => s.vpns)).map((v) => v.name).join(', ')
  const picture = useWallpaper((s) => s.id)
  const { look, dark } = useLook()
  const me = useMe()
  const newer = useNews()
  const version = useUpdates((s) => s.version)
  const disk = info.volumes.find((v) => v.mount === '/') ?? info.volumes[0]
  const used = bluetooth?.devices.filter((d) => d.connected).length ?? 0
  const address = info.network?.cards.find((c) => c.up && c.ipv4.length && c.kind !== 'other')?.ipv4[0]?.replace(/\/.*/, '')
  const groups: Item[][] = [
    [
      ['wifi', 'blue', 'Wi-Fi and network', wifi && !wifi.on ? 'Off' : (wifi?.active?.name ?? info.network?.wifi?.name ?? 'Networks in reach, addresses'), { is: 'network' }],
      ['bluetooth', 'blue', 'Bluetooth', bluetooth?.adapter ? (!bluetooth.adapter.on ? 'Off' : used ? `${used} connected` : 'On') : 'Speakers, keyboards and more', { is: 'bluetooth' }],
      ['vpn', 'green', 'VPN', on || 'WireGuard, OpenVPN, Tailscale', { is: 'vpn' }],
    ],
    [
      ['shield', 'berry', 'Firewall', wall ? (wall.on ? `On, ${doorsIn(wall).filter((d) => d.open.length > 0 || d.fixed.length > 0).length} ports open` : wall.other ? `By ${wall.other}` : 'Off') : 'Who may reach which port', { is: 'firewall' }],
      ['key', 'slate', 'SSH', 'Who may sign in, and how', { is: 'ssh' }],
      ['people', 'violet', 'Users', 'People and their rights', { is: 'users' }],
    ],
    [
      ['storage', 'amber', 'Storage and disks', disk ? `${bytes(disk.used)} of ${bytes(disk.used + disk.free)} used` : 'What takes up the room', { is: 'storage' }],
      ['cpu', 'brick', 'Hardware', 'Speed, interfaces and pins', { is: 'hardware' }],
      ['clock', 'teal', 'Date and time', info.clock.zone?.replace(/^.*\//, '').replace(/_/g, ' ') ?? 'Clock and time zone', { is: 'time' }],
    ],
    [
      ['picture', 'violet', 'Wallpaper', [...LIVING, ...BUILT_IN].find((w) => w.id === picture)?.name ?? 'Your picture', { is: 'wallpaper' }],
      ['halfMoon', 'slate', 'Look and safety', `${look === 'auto' ? 'As the phone' : dark ? 'Dark' : 'Light'}, and your fingerprint`, { is: 'look' }],
      ['download', 'green', 'App updates', newer ? `${newer.version} is out` : version ? `You have ${version}` : 'New versions of Pi Remote', { is: 'updates' }],
    ],
  ]
  return (
    <>
      <Bar title="Settings"><IconButton icon="search" label="Search" className="round" onClick={() => showFind(true)} /></Bar>
      <Scroll>
        <div className="stack">
          <button className="card device-card" onClick={() => open({ is: 'about' })}><div><BoardView model={info.model} /></div><p><b>{info.host}</b><small>{info.model?.replace(/ Rev [\d.]+$/, '') ?? info.os}</small><small>{address}</small></p><Next /></button>
          <button className="card me" onClick={() => open({ is: 'users' })}><Avatar name={me.name} about={me.about} size={52} /><span className="row-text"><b>{me.about || me.name}</b><small>{me.name}@{info.host}, {me.role.toLowerCase()}</small></span><Next /></button>
          {groups.map((g, i) => <div key={i} className="card list">{g.map(([icon, tint, title, note, to]) => <Row key={title} lead={<Badge icon={icon} tint={tint} />} title={title} note={note} end={<Next />} onClick={() => open(to)} />)}</div>)}
          <div className="card list">
            <Row lead={<Badge icon="refresh" tint="slate" />} title="Restart" onClick={askToRestart} />
            <Row lead={<Badge icon="power" tint="brick" />} title="Shut down" onClick={askToShutDown} />
            <Row lead={<Badge icon="leave" tint="slate" />} title="Other devices" note="Disconnects from this one" onClick={leaveDevice} />
          </div>
          <p className="footnote">{info.os}</p>
        </div>
      </Scroll>
    </>
  )
}
