import { digits, say } from '../../language'
import { usualTime, useWaiting } from '../../waiting'
import type { DeviceInfo, NetworkCard } from '../../probe/read'
import { openMonitor } from '../../monitor'
import { useWifi } from '../../wifi'
import { Icon, type IconName } from '../icons'
import { Copy, MoreAddresses, Page, State, Tile } from './parts'
import { Wifi } from './Wifi'

const KINDS: Record<NetworkCard['kind'], { name: string; icon: IconName; tint: 'blue' | 'green' | 'slate' }> = {
  wifi: { name: say('network.wiFi'), icon: 'wifi', tint: 'blue' },
  cable: { name: say('network.cable'), icon: 'cable', tint: 'green' },
  other: { name: say('network.virtual'), icon: 'network', tint: 'slate' },
}

const THROUGH = { cable: 'network.throughCable', other: 'network.throughOther' } as const

/** All about how the device is connected: the way to the internet, its Wi-Fi, its other cards and its addresses. */
export function NetworkPage({ network, host }: { network: NonNullable<DeviceInfo['network']>; host: string }) {
  const usual = usualTime(useWaiting((s) => s.answers))
  const wifiName = useWifi((s) => (s.wifi ? s.wifi.active?.name : network.wifi?.name))
  // The Wi-Fi part already shows its own router and DNS servers.
  const shown = useWifi((s) => s.wifi?.details?.live?.router === network.router)
  const on = network.cards.filter((c) => c.up && c.ipv4.length > 0)
  const main = on.find((c) => c.kind !== 'other') ?? on[0]
  const wifiCard = network.cards.find((c) => c.kind === 'wifi')
  const hasWifi = network.wifi !== null || !!wifiCard
  const others = network.cards.filter((c) => c !== wifiCard)
  return (
    <Page icon="network" tint="blue" title={say('network.network')} about={main ? main.kind !== 'wifi' ? say(THROUGH[main.kind]) : wifiName ? say('network.throughNamed', { name: wifiName }) : say('network.throughWifi') : say('network.notConnected')}
      actions={<button className="pill" onClick={() => openMonitor('network')}>{say('network.showTraffic')}</button>}>
      <section className="route" aria-label={say('network.wayFromInternet')}>
        <Node icon="mac" name={say('network.this')} note={say('network.overSsh')} />
        <Wire on label={usual === null ? undefined : usual < 1000 ? `${Math.max(1, Math.round(usual))} ms` : `${digits(usual / 1000, 1)} s`} title={say('network.usualTimeOneAnswer')} />
        <Node icon="board" name={host} note={main?.ipv4[0]?.replace(/\/.*/, '') ?? say('network.noAddress')} main />
        <Wire on={!!network.router} label={main ? KINDS[main.kind].name : undefined} />
        <Node icon="router" name={say('network.router')} note={network.router ?? say('network.none')} off={!network.router} />
        <Wire on={!!network.router} />
        <Node icon="network" name={say('network.internet')} note={network.dns.length ? say('network.dns', { dns: network.dns[0] }) : say('network.noDnsServer')} off={!network.router} />
      </section>
      {hasWifi && <Wifi network={network} card={wifiCard} />}
      {network.cards.length === 0 && !hasWifi && <p className="empty">{say('network.deviceListsNoNetwork')}</p>}
      {others.length > 0 && (
        <>
          {hasWifi && <h3 className="over">{say('network.otherConnections')}</h3>}
          <div className="cards-wide">{others.map((card) => <CardBox key={card.name} card={card} />)}</div>
        </>
      )}
      {!shown && (network.router || network.dns.length > 0) && (
        <>
          <h3 className="over">{say('network.addressesDeviceUses')}</h3>
          <section className="group addresses">
            {network.router && <div><Tile icon="router" tint="slate" size={30} /><span><small>{say('network.router')}</small><b>{network.router}</b></span><Copy text={network.router} /></div>}
            {network.dns.map((d, i) => <div key={d}><Tile icon="search" tint="slate" size={30} /><span><small>{i ? say('network.otherDnsServer') : say('network.dnsServer')}</small><b>{d}</b></span><Copy text={d} /></div>)}
          </section>
        </>
      )}
    </Page>
  )
}

const Node = ({ icon, name, note, main, off }: { icon: IconName; name: string; note: string; main?: boolean; off?: boolean }) => (
  <div className={`node${main ? ' main' : ''}${off ? ' off' : ''}`}><span><Icon name={icon} size={24} /></span><b>{name}</b><small>{note}</small></div>
)
const Wire = ({ on, label, title }: { on: boolean; label?: string; title?: string }) => <div className={on ? 'wire on' : 'wire'} title={title}>{label && <small>{label}</small>}<i /></div>

function CardBox({ card }: { card: NetworkCard }) {
  const kind = KINDS[card.kind]
  return (
    <section className={card.up ? 'net-card' : 'net-card down'}>
      <header><Tile icon={kind.icon} tint={kind.tint} size={34} /><div><h3>{kind.name}</h3><small>{card.name}</small></div><State good={card.up}>{card.up ? say('network.connected') : say('network.notConnected')}</State></header>
      {card.ipv4.length > 0 && <p className="address">{card.ipv4[0]}<Copy text={card.ipv4[0]!} /></p>}
      {card.up && card.ipv4.length === 0 && <p className="hint">{say('network.noAddressYet')}</p>}
      <MoreAddresses card={card} />
    </section>
  )
}
