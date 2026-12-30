import { useEffect } from 'react'
import { connected, isForeign, KINDS, type Vpn, type Vpns } from '../../probe/vpn'
import { showMenu } from '../../store'
import { COMPUTER } from '../../system'
import { askToRemove, connect, disconnect, loadVpns, openLink, setAuto, signIn, useVpn } from '../../vpn'
import { canSwitch, factsOf, isOn, listOf, mainOf, missing as missingIn, sayState, sayWay, SIGNS, sorted } from '../../vpnWords'
import { Icon } from '../icons'
import { useSeen } from '../Monitor'
import { Copy, Page, Switch } from './parts'

/** The VPNs of the device and the networks it is in. This is about the device, not about this computer. */
export function VpnPage() {
  const { vpns, problem, link } = useVpn()
  const seen = useSeen('settings')
  useEffect(() => { if (seen) void loadVpns() }, [seen])
  // Sooner while somebody signs in elsewhere.
  useEffect(() => {
    if (!seen) return
    const timer = setInterval(() => { if (!useVpn.getState().busy) void loadVpns() }, link ? 3000 : 10_000)
    return () => clearInterval(timer)
  }, [link, seen])
  const on = connected(vpns)
  const { own, nets } = sorted(vpns)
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
  const first = mainOf(on)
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
          : first ? <p>{sayWay(first)}</p>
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
  const settings = !isForeign(v) && v.state !== 'signIn'
  return (
    <li>
      <span className={isOn(v) ? 'disc on' : 'disc'}><Icon name={SIGNS[v.kind]} size={17} /></span>
      <span className="net-text">
        <b>{v.name}</b>
        <small className={good ? 'vp-good' : v.state === 'failed' || v.silent ? 'vp-bad' : undefined}>{sayState(v, doing)}{v.via && `, this ${COMPUTER} comes in here`}</small>
        <small>{factsOf(v)}</small>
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

/** How to get the programs the device lacks. */
function Missing({ vpns }: { vpns: Vpns }) {
  const missing = missingIn(vpns)
  if (missing.length === 0) return null
  return (
    <details className="vp-missing">
      <summary>Use {listOf(missing.map((m) => m.name))} too</summary>
      <p className="hint">The device lacks the program for {missing.length === 1 ? 'it' : 'these'}. Type the line in the Terminal:</p>
      <ul>{missing.map((m) => <li key={m.name}><b>{m.name}</b><code>{m.line}</code><Copy text={m.line} /></li>)}</ul>
    </details>
  )
}
