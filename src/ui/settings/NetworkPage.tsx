import { usualTime, useWaiting } from '../../waiting'
import type { DeviceInfo, NetworkCard } from '../../probe/read'
import { openMonitor } from '../../monitor'
import { useWifi } from '../../wifi'
import { Icon, type IconName } from '../icons'
import { Copy, MoreAddresses, Page, State, Tile } from './parts'
import { Wifi } from './Wifi'
import { COMPUTER } from '../../system'

const KINDS: Record<NetworkCard['kind'], { name: string; icon: IconName; tint: 'blue' | 'green' | 'slate' }> = {
  wifi: { name: 'Wi-Fi', icon: 'wifi', tint: 'blue' },
  cable: { name: 'Cable', icon: 'cable', tint: 'green' },
  other: { name: 'Virtual', icon: 'network', tint: 'slate' },
}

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
    <Page icon="network" tint="blue" title="Network" about={main ? `Connected through ${main.kind === 'wifi' ? (wifiName ?? 'Wi-Fi') : KINDS[main.kind].name.toLowerCase()}` : 'Not connected'}
      actions={<button className="pill" onClick={() => openMonitor('network')}>Show traffic</button>}>
      <section className="route" aria-label={`The way from this ${COMPUTER} to the internet`}>
        <Node icon="mac" name={`This ${COMPUTER}`} note="over SSH" />
        <Wire on label={usual === null ? undefined : usual < 1000 ? `${Math.max(1, Math.round(usual))} ms` : `${(usual / 1000).toFixed(1)} s`} title="The usual time for one answer" />
        <Node icon="board" name={host} note={main?.ipv4[0]?.replace(/\/.*/, '') ?? 'no address'} main />
        <Wire on={!!network.router} label={main ? KINDS[main.kind].name : undefined} />
        <Node icon="router" name="Router" note={network.router ?? 'none'} off={!network.router} />
        <Wire on={!!network.router} />
        <Node icon="network" name="Internet" note={network.dns.length ? `DNS ${network.dns[0]}` : 'no DNS server'} off={!network.router} />
      </section>
      {hasWifi && <Wifi network={network} card={wifiCard} />}
      {network.cards.length === 0 && !hasWifi && <p className="empty">The device lists no network cards.</p>}
      {others.length > 0 && (
        <>
          {hasWifi && <h3 className="over">Other connections</h3>}
          <div className="cards-wide">{others.map((card) => <CardBox key={card.name} card={card} />)}</div>
        </>
      )}
      {!shown && (network.router || network.dns.length > 0) && (
        <>
          <h3 className="over">Addresses the device uses</h3>
          <section className="group addresses">
            {network.router && <div><Tile icon="router" tint="slate" size={30} /><span><small>Router</small><b>{network.router}</b></span><Copy text={network.router} /></div>}
            {network.dns.map((d, i) => <div key={d}><Tile icon="search" tint="slate" size={30} /><span><small>{i ? 'Other DNS server' : 'DNS server'}</small><b>{d}</b></span><Copy text={d} /></div>)}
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
      <header><Tile icon={kind.icon} tint={kind.tint} size={34} /><div><h3>{kind.name}</h3><small>{card.name}</small></div><State good={card.up}>{card.up ? 'Connected' : 'Not connected'}</State></header>
      {card.ipv4.length > 0 && <p className="address">{card.ipv4[0]}<Copy text={card.ipv4[0]!} /></p>}
      {card.up && card.ipv4.length === 0 && <p className="hint">No address yet</p>}
      <MoreAddresses card={card} />
    </section>
  )
}
