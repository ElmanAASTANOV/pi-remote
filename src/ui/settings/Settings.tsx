import { useEffect } from 'react'
import { hasFirewall } from '../../firewall'
import { loadPeople, usePeople } from '../../people'
import { useApp, type SettingsPage } from '../../store'
import { Avatar } from '../Avatar'
import type { IconName } from '../icons'
import { About } from './About'
import { BackupPage } from './BackupPage'
import { BluetoothPage } from './BluetoothPage'
import { FirewallPage } from './FirewallPage'
import { HardwarePage } from './HardwarePage'
import { LookPage } from './Looks'
import { NetworkPage } from './NetworkPage'
import { Tile, type Tint } from './parts'
import { SshPage } from './SshPage'
import { StoragePage } from './StoragePage'
import { TimePage } from './TimePage'
import { UpdatesPage } from './UpdatesPage'
import { UsersPage } from './UsersPage'
import { VpnPage } from './VpnPage'

export function Settings() {
  const info = useApp((s) => s.info)!
  const page = useApp((s) => s.settingsPage)
  const groups: { id: SettingsPage; name: string; icon: IconName; tint: Tint; shown: boolean }[][] = [
    [
      { id: 'about', name: 'About', icon: 'board', tint: 'teal', shown: true },
      { id: 'network', name: 'Network', icon: 'network', tint: 'blue', shown: info.network !== null },
      { id: 'bluetooth', name: 'Bluetooth', icon: 'bluetooth', tint: 'indigo', shown: true },
      { id: 'vpn', name: 'VPN', icon: 'vpn', tint: 'green', shown: true },
      { id: 'storage', name: 'Storage', icon: 'storage', tint: 'amber', shown: info.volumes.length + info.disks.length > 0 },
      { id: 'hardware', name: 'Hardware', icon: 'cpu', tint: 'lime', shown: true },
      { id: 'firewall', name: 'Firewall', icon: 'shield', tint: 'brick', shown: hasFirewall() },
      { id: 'ssh', name: 'SSH', icon: 'key', tint: 'indigo', shown: true },
      { id: 'users', name: 'Users', icon: 'people', tint: 'berry', shown: true },
      { id: 'time', name: 'Date & Time', icon: 'clock', tint: 'green', shown: true },
    ],
    [
      { id: 'look', name: 'Appearance', icon: 'picture', tint: 'orange', shown: true },
      { id: 'updates', name: 'App updates', icon: 'refresh', tint: 'slate', shown: true },
      { id: 'backup', name: 'Backup', icon: 'backup', tint: 'mint', shown: true },
    ],
  ]
  const current = groups.flat().some((p) => p.id === page && p.shown) ? page : 'about'
  const show = (settingsPage: SettingsPage) => useApp.setState({ settingsPage })
  return (
    <div className="split settings">
      <nav className="sidebar">
        <UserCard host={info.host} open={() => show('users')} />
        {groups.map((group, i) => (
          <div key={i}>
            {group.filter((p) => p.shown).map((p) => (
              <button key={p.id} aria-current={p.id === current ? 'page' : undefined} onClick={() => show(p.id)}><Tile icon={p.icon} tint={p.tint} size={23} /> {p.name}</button>
            ))}
          </div>
        ))}
      </nav>
      {current === 'about' && <About info={info} />}
      {current === 'network' && <NetworkPage network={info.network!} host={info.host} />}
      {current === 'bluetooth' && <BluetoothPage />}
      {current === 'vpn' && <VpnPage />}
      {current === 'storage' && <StoragePage info={info} />}
      {current === 'backup' && <BackupPage />}
      {current === 'hardware' && <HardwarePage />}
      {current === 'firewall' && <FirewallPage />}
      {current === 'ssh' && <SshPage />}
      {current === 'users' && <UsersPage />}
      {current === 'time' && <TimePage />}
      {current === 'look' && <LookPage />}
      {current === 'updates' && <UpdatesPage />}
    </div>
  )
}

/** Whose desktop this is, at the top of the sidebar. Opens the page about the users. */
function UserCard({ host, open }: { host: string; open: () => void }) {
  const user = useApp((s) => s.info!.user)
  const as = useApp((s) => s.as) ?? user
  const live = useApp((s) => s.live)
  const people = usePeople((s) => s.people)
  useEffect(() => { if (live && !usePeople.getState().people) void loadPeople() }, [live])
  const person = people?.all.find((p) => p.name === as)
  const about = as === 'root' ? '' : person?.about ?? ''
  const role = as === 'root' ? 'May do everything' : !person ? 'Account' : person.admin ? 'Administrator' : 'User'
  return (
    <button className="user-card" title={`${as}@${host}`} onClick={open}>
      <Avatar name={as} about={about} size={42} />
      <span><b>{about || as}</b><small>{as}@{host}</small><small>{role}</small></span>
    </button>
  )
}
