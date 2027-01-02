/** The settings of the device and of this app, as on any phone: one list with groups. */
import { LANGUAGE, LOCALE, say } from '../../src/language'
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
      ['wifi', 'blue', say('find.wiFiNetwork'), wifi && !wifi.on ? say('wifiMenu.off') : (wifi?.active?.name ?? info.network?.wifi?.name ?? say('find.networksReachAddresses')), { is: 'network' }],
      ['bluetooth', 'blue', say('settings.bluetooth'), bluetooth?.adapter ? (!bluetooth.adapter.on ? say('wifiMenu.off') : used ? say('settings.connected', { used }) : say('wifiMenu.on')) : say('find.speakersKeyboardsMore'), { is: 'bluetooth' }],
      ['vpn', 'green', say('tunnel.title'), on || 'WireGuard, Tailscale, Cloudflare', { is: 'vpn' }],
    ],
    [
      ['shield', 'berry', say('settings.firewall'), wall ? (wall.on ? say('settings.portsOpen', { n: doorsIn(wall).filter((d) => d.open.length > 0 || d.fixed.length > 0).length }) : wall.other ? say('quick.by', { other: wall.other }) : say('wifiMenu.off')) : say('find.whoMayReachWhich'), { is: 'firewall' }],
      ['key', 'slate', 'SSH', say('find.whoMaySignHow'), { is: 'ssh' }],
      ['people', 'violet', say('settings.users'), say('find.peopleTheirRights'), { is: 'users' }],
    ],
    [
      ['storage', 'amber', say('find.storageDisks'), disk ? say('settings.ofUsed', { used: bytes(disk.used), used2: bytes(disk.used + disk.free) }) : say('find.whatTakesUpRoom'), { is: 'storage' }],
      ['cpu', 'brick', say('settings.hardware'), say('find.speedInterfacesPins'), { is: 'hardware' }],
      ['clock', 'teal', say('clock.dateTime'), info.clock.zone?.replace(/^.*\//, '').replace(/_/g, ' ') ?? say('find.clockTimeZone'), { is: 'time' }],
    ],
    [
      ['picture', 'violet', say('looks.wallpaper'), [...LIVING, ...BUILT_IN].find((w) => w.id === picture)?.name ?? say('looks.yourPicture'), { is: 'wallpaper' }],
      ['halfMoon', 'slate', say('find.lookSafety'), say(look === 'auto' ? 'settings.asPhoneFinger' : dark ? 'settings.darkFinger' : 'settings.lightFinger'), { is: 'look' }],
      ['download', 'green', say('settings.appUpdates'), newer ? say('settings.isOut', { version: newer.version }) : version ? say('about.youHave', { version }) : say('find.newVersionsPiRemote'), { is: 'updates' }],
    ],
  ]
  return (
    <>
      <Bar title={say('apps.settings')}><IconButton icon="search" label={say('bar.search')} className="round" onClick={() => showFind(true)} /></Bar>
      <Scroll>
        <div className="stack">
          <button className="card device-card" onClick={() => open({ is: 'about' })}><div><BoardView model={info.model} /></div><p><b>{info.host}</b><small>{info.model?.replace(/ Rev [\d.]+$/, '') ?? info.os}</small><small>{address}</small></p><Next /></button>
          <button className="card me" onClick={() => open({ is: 'users' })}><Avatar name={me.name} about={me.about} size={52} /><span className="row-text"><b>{me.about || me.name}</b><small>{me.name}@{info.host}, {LANGUAGE === 'de' ? me.role : me.role.toLocaleLowerCase(LOCALE)}</small></span><Next /></button>
          {groups.map((g, i) => <div key={i} className="card list">{g.map(([icon, tint, title, note, to]) => <Row key={title} lead={<Badge icon={icon} tint={tint} />} title={title} note={note} end={<Next />} onClick={() => open(to)} />)}</div>)}
          <div className="card list">
            <Row lead={<Badge icon="refresh" tint="slate" />} title={say('power.restart2')} onClick={askToRestart} />
            <Row lead={<Badge icon="power" tint="brick" />} title={say('power.shutDown2')} onClick={askToShutDown} />
            <Row lead={<Badge icon="leave" tint="slate" />} title={say('quick.otherDevices')} note={say('quick.disconnectsFromOne')} onClick={leaveDevice} />
          </div>
          <p className="footnote">{info.os}</p>
        </div>
      </Scroll>
    </>
  )
}
