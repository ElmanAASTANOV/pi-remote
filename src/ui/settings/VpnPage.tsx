import { useEffect } from 'react'
import { either, say } from '../../language'
import { connected, isForeign, KINDS, type Vpn, type Vpns } from '../../probe/vpn'
import { showMenu } from '../../store'
import { askToRemove, connect, disconnect, loadVpns, openLink, setAuto, signIn, useVpn } from '../../vpn'
import { canSwitch, factsOf, isOn, mainOf, missing as missingIn, sayState, sayWay, SIGNS, sorted } from '../../vpnWords'
import { Icon } from '../icons'
import { useSeen } from '../Monitor'
import { loadTraffic, loadTunnel, openTunnelSteps, useTunnel } from '../../tunnel'
import { Copy, Page, Switch } from './parts'
import { PublicAddresses } from './Tunnel'

/** The VPNs of the device, the networks it is in, and its apps on the internet. This is about the device, not about this computer. */
export function VpnPage() {
  const { vpns, problem, link } = useVpn()
  const seen = useSeen('settings')
  const signing = useTunnel((s) => s.link !== null && !s.adding)
  const fits = useTunnel((s) => s.tunnel?.fits)
  useEffect(() => { if (seen) { void loadVpns(); void loadTunnel().then(() => loadTraffic()) } }, [seen])
  // Sooner while somebody signs in elsewhere.
  useEffect(() => {
    if (!seen) return
    const timer = setInterval(() => { if (!useVpn.getState().busy) void loadVpns(); if (!useTunnel.getState().busy) void loadTunnel().then(() => loadTraffic()) }, link || signing ? 3000 : 10_000)
    return () => clearInterval(timer)
  }, [link, signing, seen])
  const on = connected(vpns)
  const { own, nets } = sorted(vpns)
  return (
    <Page icon="vpn" tint="green" title={say('tunnel.title')}
      about={!vpns ? say('vpn.reading') : on.length === 0 ? say('vpn.notConnected') : on.length === 1 ? say('vpn.connectedTo', { name: on[0]!.name }) : say('vpn.connectedNetworks', { n: on.length })}
      actions={vpns && <button className="pill" onClick={(e) => (fits ? showMenu(e, [{ label: say('vpn.addVpn2'), run: addVpn }, { label: say('tunnel.addTunnel'), run: () => void openTunnelSteps() }]) : addVpn())}><Icon name="plus" size={13} /> {say('tunnel.add')}</button>}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!vpns && !problem && <div className="reading"><span className="spinner" /> {say('vpn.askingDeviceAboutVpns')}</div>}
      {vpns && <Hero on={on} />}
      {vpns && own.length > 0 && <><h3 className="over">{say('vpn.vpns')}</h3><List all={own} /></>}
      {vpns && nets.length > 0 && <><h3 className="over">{say('vpn.virtualNetworks')} <small>{say('vpn.ownDevicesWhereverThey')}</small></h3><List all={nets} /></>}
      {link && <SignIn link={link} />}
      {vpns && vpns.all.length === 0 && <p className="bt-none">{say('vpn.deviceHasNoVpn')}</p>}
      {vpns?.hidden && <p className="note vp-hidden"><span>{say('vpn.deviceShowsSomeVpns')}</span><button className="pill" onClick={() => void loadVpns(true)}>{say('vpn.showAll')}</button></p>}
      {vpns && <PublicAddresses />}
      {vpns && <Missing vpns={vpns} />}
    </Page>
  )
}

const addVpn = () => useVpn.setState({ adding: true })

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
        <h3>{next ? say('vpn.connecting', { name: next.name }) : first ? first.name : say('vpn.notConnected')}</h3>
        {working ? <p>{say('vpn.ifCantReachDeviceAny')}</p>
          : first ? <p>{sayWay(first)}</p>
            : <p>{say('vpn.deviceGoesStraightInternet')}</p>}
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
        <small className={good ? 'vp-good' : v.state === 'failed' || v.silent ? 'vp-bad' : undefined}>{v.via ? say('vpn.comesHere', { state: sayState(v, doing) }) : sayState(v, doing)}</small>
        <small>{factsOf(v)}</small>
      </span>
      {v.auto && <small className="tag" title={say('vpn.deviceConnectsEachStart')}>{say('vpn.atStart')}</small>}
      {isForeign(v) && <small className="tag" title={say('vpn.anotherProgramDeviceLooks')}>{say('vpn.onlySee')}</small>}
      {doing && <span className="spinner" />}
      {v.state === 'signIn' && <button className="pill" disabled={!!busy} onClick={() => void signIn()}>{say('vpn.signIn')}</button>}
      {canSwitch(v) && <Switch on={doing === 'up' || (doing !== 'down' && isOn(v))} label={say('vpn.connect', { name: v.name })} disabled={!!busy} onChange={(to) => void (to ? connect(v) : disconnect(v))} />}
      {settings && <button className="round" aria-label={say('vpn.moreFor', { name: v.name })} onClick={(e) => showMenu(e, [
        ...v.addresses.slice(0, 2).map((a) => ({ label: say('vpn.copy', { name: a }), run: () => void navigator.clipboard.writeText(a) })),
        ...(v.auto === null ? [] : [{ label: v.auto || v.state === 'on' ? say('vpn.connectEachStart') : say('vpn.connectEachStartConnect'), on: v.auto, disabled: !!busy || (!v.auto && v.state !== 'on'), run: () => void setAuto(v, !v.auto) }]),
        ...(v.addresses.length || v.auto !== null ? [null] : []),
        { label: v.kind === 'tailscale' ? say('vpn.signOut') : v.kind === 'zerotier' ? say('vpn.leave') : say('vpn.remove'), disabled: !!busy, run: () => askToRemove(v) },
      ])}><Icon name="dots" size={15} /></button>}
    </li>
  )
}

const SignIn = ({ link }: { link: string }) => (
  <section className="bt-visible vp-signin">
    <span className="bt-eye"><Icon name="mesh" size={19} /></span>
    <div><b>{say('vpn.signPageTailscale')}</b><small>{say('vpn.openBrowserOnceAre')}</small></div>
    <Copy text={link} /><button className="pill" onClick={() => openLink(link)}>{say('vpn.openAgain')}</button>
  </section>
)

/** How to get the programs the device lacks. */
function Missing({ vpns }: { vpns: Vpns }) {
  const missing = missingIn(vpns)
  if (missing.length === 0) return null
  return (
    <details className="vp-missing">
      <summary>{say('vpn.useToo', { names: either(missing.map((m) => m.name)) })}</summary>
      <p className="hint">{say('vpn.lacksTypeLine', { n: missing.length })}</p>
      <ul>{missing.map((m) => <li key={m.name}><b>{m.name}</b><code>{m.line}</code><Copy text={m.line} /></li>)}</ul>
    </details>
  )
}
