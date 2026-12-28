import { useEffect } from 'react'
import { connected, isForeign, KINDS, type Vpn, type VpnKind, type Vpns } from '../../probe/vpn'
import { span } from '../../format'
import { showMenu } from '../../store'
import { COMPUTER } from '../../system'
import { askToRemove, connect, disconnect, loadVpns, openLink, setAuto, signIn, useVpn, type VpnChange } from '../../vpn'
import { Icon, type IconName } from '../icons'
import { Copy, Page, Switch } from './parts'

export const SIGNS: Record<VpnKind, IconName> = { wireguard: 'vpn', openvpn: 'vpn', tailscale: 'mesh', zerotier: 'mesh', other: 'network' }
const DOING: Record<VpnChange, string> = { up: 'Connecting…', down: 'Disconnecting…', auto: 'Saving…', manual: 'Saving…', remove: 'Removing…', signIn: 'Asking Tailscale…' }

/** How it is, in a few words. */
export function sayState(v: Vpn, doing?: VpnChange | null): string {
  if (doing) return DOING[doing]
  switch (v.state) {
    case 'on': return v.silent ? 'On, but no answer from the server yet' : 'Connected'
    case 'starting': return 'Connecting…'
    case 'failed': return v.kind === 'zerotier' ? 'The network was not found' : 'The last try failed'
    case 'stopped': return 'Its service does not run'
    case 'signIn': return 'Not signed in'
    case 'waiting': return 'Waits until the owner of the network lets the device in'
    case 'off': return 'Not connected'
  }
}
export const isOn = (v: Vpn) => v.state === 'on' || v.state === 'starting' || v.state === 'waiting'
/** ZeroTier has no switch of its own: the device is in the network or not. */
export const canSwitch = (v: Vpn) => !isForeign(v) && v.kind !== 'zerotier' && v.state !== 'signIn' && v.state !== 'waiting'

/** The VPNs of the device and the networks it is in. This is about the device, not about this computer. */
export function VpnPage() {
  const { vpns, problem, link } = useVpn()
  useEffect(() => void loadVpns(), [])
  // Sooner while somebody signs in elsewhere.
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden && !useVpn.getState().busy) void loadVpns() }, link ? 3000 : 10_000)
    return () => clearInterval(timer)
  }, [link])
  const on = connected(vpns)
  const own = vpns?.all.filter((v) => v.kind === 'wireguard' || v.kind === 'openvpn' || v.kind === 'other') ?? []
  const nets = vpns?.all.filter((v) => !own.includes(v)) ?? []
  return (
    <Page icon="vpn" tint="green" title="VPN"
      about={!vpns ? 'Reading…' : on.length === 0 ? 'Not connected' : `Connected to ${on.length === 1 ? on[0]!.name : `${on.length} networks`}`}
      actions={vpns && <button className="pill" onClick={() => useVpn.setState({ adding: true })}><Icon name="plus" size={13} /> Add VPN…</button>}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!vpns && !problem && <div className="reading"><span className="spinner" /> Asking the device about its VPNs…</div>}
      {vpns && <Hero on={on} />}
      {vpns && own.length > 0 && <><h3 className="over">VPNs</h3><List all={own} /></>}
      {vpns && nets.length > 0 && <><h3 className="over">Virtual networks <small>Your own devices, wherever they are</small></h3><List all={nets} /></>}
      {link && <SignIn link={link} />}
      {vpns && vpns.all.length === 0 && <p className="bt-none">The device has no VPN yet. Add one with the file from a VPN company, from work or from your own server.</p>}
      {vpns?.hidden && <p className="note vp-hidden"><span>The device shows some VPNs only to an administrator.</span><button className="pill" onClick={() => void loadVpns(true)}>Show all…</button></p>}
      {vpns && <Missing vpns={vpns} />}
    </Page>
  )
}

/** The way from the device through the tunnel. */
function Hero({ on }: { on: Vpn[] }) {
  const busy = useVpn((s) => s.busy)
  const first = on.find((v) => v.all) ?? on[0]
  const next = useVpn((s) => (busy?.what === 'up' ? s.vpns?.all.find((v) => v.id === busy.id) : undefined))
  const working = !!next
  return (
    <section className={first ? 'signal-card vp-hero' : 'signal-card vp-hero none'}>
      <div className={working ? 'vp-way busy' : first ? 'vp-way on' : 'vp-way'} aria-hidden="true">
        <span><Icon name="board" size={24} /></span><i /><b><Icon name="lock" size={15} /></b><i /><span><Icon name={next ? SIGNS[next.kind] : first ? SIGNS[first.kind] : 'network'} size={24} /></span>
      </div>
      <div>
        <small>{next ? KINDS[next.kind] : first ? KINDS[first.kind] : 'VPN'}{!next && first?.card && <> <span className="card-name">{first.card}</span></>}</small>
        <h3>{next ? `Connecting ${next.name}…` : first ? first.name : 'Not connected'}</h3>
        {working ? <p>If this {COMPUTER} can’t reach the device any more, the device disconnects again by itself.</p>
          : first ? <p>{first.silent ? 'It is on, but the server has not answered yet.' : first.all ? 'All that the device sends to the internet goes through it.' : 'Only what is meant for this network goes through it.'}</p>
            : <p>The device goes straight to the internet.</p>}
        {first && !working && (first.addresses.length > 0 || on.length > 1) && (
          <p className="chips">{first.addresses.slice(0, 1).map((a) => <span key={a}>{a}<Copy text={a} /></span>)}{on.filter((v) => v !== first).map((v) => <span key={v.id}><Icon name={SIGNS[v.kind]} size={12} /> {v.name}</span>)}</p>
        )}
      </div>
    </section>
  )
}

const List = ({ all }: { all: Vpn[] }) => <ul className="group nets vp-list">{all.map((v) => <Line key={v.id} vpn={v} />)}</ul>

function Line({ vpn: v }: { vpn: Vpn }) {
  const busy = useVpn((s) => s.busy)
  const doing = busy?.id === v.id ? busy.what : null
  const good = v.state === 'on' && !v.silent && !doing
  const facts = [KINDS[v.kind] !== v.name && KINDS[v.kind], v.kind === 'zerotier' && v.network !== v.name ? v.network : v.kind === 'tailscale' ? v.network : null, v.server, v.heard !== null && `heard ${v.heard < 5 ? 'just now' : `${span(v.heard * 1000)} ago`}`].filter(Boolean)
  const settings = !isForeign(v) && v.state !== 'signIn'
  return (
    <li>
      <span className={isOn(v) ? 'disc on' : 'disc'}><Icon name={SIGNS[v.kind]} size={17} /></span>
      <span className="net-text">
        <b>{v.name}</b>
        <small className={good ? 'vp-good' : v.state === 'failed' || v.silent ? 'vp-bad' : undefined}>{sayState(v, doing)}{v.via && `, this ${COMPUTER} comes in here`}</small>
        <small>{facts.join(', ')}</small>
      </span>
      {v.auto && <small className="tag" title="The device connects it at each start">at start</small>}
      {isForeign(v) && <small className="tag" title="Another program on the device looks after it">only to see</small>}
      {doing && <span className="spinner" />}
      {v.state === 'signIn' && <button className="pill" disabled={!!busy} onClick={() => void signIn()}>Sign in…</button>}
      {canSwitch(v) && <Switch on={doing === 'up' || (doing !== 'down' && isOn(v))} label={`Connect ${v.name}`} disabled={!!busy} onChange={(to) => void (to ? connect(v) : disconnect(v))} />}
      {settings && <button className="round" aria-label={`More for ${v.name}`} onClick={(e) => showMenu(e, [
        ...v.addresses.slice(0, 2).map((a) => ({ label: `Copy ${a}`, run: () => void navigator.clipboard.writeText(a) })),
        ...(v.auto === null ? [] : [{ label: v.auto || v.state === 'on' ? 'Connect at each start' : 'Connect at each start (connect it first)', on: v.auto, disabled: !!busy || (!v.auto && v.state !== 'on'), run: () => void setAuto(v, !v.auto) }]),
        ...(v.addresses.length || v.auto !== null ? [null] : []),
        { label: v.kind === 'tailscale' ? 'Sign out…' : v.kind === 'zerotier' ? 'Leave…' : 'Remove…', disabled: !!busy, run: () => askToRemove(v) },
      ])}><Icon name="dots" size={15} /></button>}
    </li>
  )
}

const SignIn = ({ link }: { link: string }) => (
  <section className="bt-visible vp-signin">
    <span className="bt-eye"><Icon name="mesh" size={19} /></span>
    <div><b>Sign in on the page of Tailscale</b><small>It is open in your browser. Once you are done there, the device connects by itself.</small></div>
    <Copy text={link} /><button className="pill" onClick={() => openLink(link)}>Open again</button>
  </section>
)

const PROGRAMS = [
  { program: 'wg-quick', name: 'WireGuard', line: 'sudo apt install wireguard-tools' },
  { program: 'openvpn', name: 'OpenVPN', line: 'sudo apt install openvpn' },
  { program: 'tailscale', name: 'Tailscale', line: 'curl -fsSL https://tailscale.com/install.sh | sh' },
  { program: 'zerotier-cli', name: 'ZeroTier', line: 'curl -s https://install.zerotier.com | sudo bash' },
] as const

/** What the device could do with one more program. NetworkManager does WireGuard without one. */
function Missing({ vpns }: { vpns: Vpns }) {
  const missing = PROGRAMS.filter((p) => !vpns.has.includes(p.program) && !(p.program === 'wg-quick' && vpns.has.includes('nmcli')))
  if (missing.length === 0) return null
  return (
    <details className="vp-missing">
      <summary>Use {new Intl.ListFormat('en', { type: 'disjunction' }).format(missing.map((m) => m.name))} too</summary>
      <p className="hint">The device lacks the program for {missing.length === 1 ? 'it' : 'these'}. Type the line in the Terminal:</p>
      <ul>{missing.map((m) => <li key={m.name}><b>{m.name}</b><code>{m.line}</code><Copy text={m.line} /></li>)}</ul>
    </details>
  )
}
