import { useEffect } from 'react'
import { say } from '../../language'
import type { PublicName, Tunnel } from '../../probe/tunnel'
import { showMenu } from '../../store'
import { askToRemoveName, askToRemoveTunnel, checkName, forgetLeft, loadTitles, openCloudflare, openLink, openPublic, openTunnelSteps, setPaused, setTunnel, showStats, signOut, startCounting, useTunnel } from '../../tunnel'
import { isBad, sayBusy, sayName, sayToday, sayTunnel, sayVisit } from '../../tunnelWords'
import { Icon } from '../icons'
import { Choice } from '../Monitor'
import { TrafficCard } from '../Traffic'
import { Copy, Switch } from './parts'

/** The apps of the device that anybody on the internet can open, through Cloudflare. */
export function PublicAddresses() {
  const { tunnel: t, problem, link, adding, traffic } = useTunnel()
  const some = !!t?.names.length
  useEffect(() => { if (some) void loadTitles() }, [some])
  if (!t) return problem && <p className="problem" role="alert">{problem}</p>
  if (!t.fits && !t.others.length) return null
  return (
    <>
      <h3 className="over">{say('tunnel.publicAddresses')} <small>{say('tunnel.throughCloudflare')}</small></h3>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {some && traffic && (traffic.counts ? <div className="group tn-traffic"><TrafficCard traffic={traffic} names={t.names} Choice={Choice} /></div> : <StartCounting />)}
      {t.fits && (t.state ? <ul className="group nets vp-list"><Whole t={t} />{t.names.map((n) => <Line key={n.name} n={n} t={t} />)}</ul> : <Invite />)}
      {link && !adding && <SignIn link={link} />}
      {t.left.length > 0 && <Left names={t.left} />}
      {t.others.length > 0 && <Others t={t} />}
    </>
  )
}

const Invite = () => (
  <section className="bt-visible tn-invite">
    <span className="bt-eye"><Icon name="cloud" size={20} /></span>
    <div><b>{say('tunnel.invite')}</b><small>{say('tunnel.inviteText')}</small></div>
    <button className="pill" onClick={() => void openTunnelSteps()}>{say('tunnel.setUp')}</button>
  </section>
)

/** A tunnel from before the app could count. */
function StartCounting() {
  const busy = useTunnel((s) => s.busy)
  return (
    <section className="bt-visible">
      <span className="bt-eye"><Icon name="gauge" size={20} /></span>
      <div><b>{say('traffic.startTitle')}</b><small>{say('traffic.startText')}</small></div>
      {busy?.what === 'count' ? <span className="spinner" /> : <button className="pill" disabled={!!busy} onClick={() => void startCounting()}>{say('traffic.start')}</button>}
    </section>
  )
}

function Whole({ t }: { t: Tunnel }) {
  const busy = useTunnel((s) => s.busy)
  const doing = busy && !busy.name ? busy.what : null
  const on = t.names.length > 0 && t.state !== 'off'
  return (
    <li>
      <span className={on ? 'disc tn on' : 'disc'}><Icon name="cloud" size={18} /></span>
      <span className="net-text">
        <b>Cloudflare Tunnel</b>
        <small className={doing ? undefined : isBad(t) ? 'vp-bad' : t.state === 'on' && t.names.length ? 'vp-good' : undefined}>{doing ? sayBusy(doing) : sayTunnel(t)}</small>
        <small>{[t.domain, t.signed && say('tunnel.signedIn')].filter(Boolean).join(', ')}</small>
      </span>
      {doing && <span className="spinner" />}
      {t.names.length > 0 && <Switch on={doing === 'on' || (doing !== 'off' && on)} label={say('tunnel.switch')} disabled={!!busy} onChange={(to) => void setTunnel(to)} />}
      <button className="round" aria-label={say('vpn.moreFor', { name: 'Cloudflare Tunnel' })} onClick={(e) => showMenu(e, [
        { label: say('tunnel.addAddress'), disabled: !!busy, run: () => void openTunnelSteps() },
        { label: say('tunnel.openCloudflare'), run: openCloudflare },
        ...(t.signed ? [{ label: say('tunnel.signOut'), disabled: !!busy, run: signOut }] : []),
        null,
        { label: say('tunnel.removeWhole'), disabled: !!busy, run: askToRemoveTunnel },
      ])}><Icon name="dots" size={15} /></button>
    </li>
  )
}

function Line({ n, t }: { n: PublicName; t: Tunnel }) {
  const { busy, visits, titles, traffic } = useTunnel()
  const doing = busy?.name === n.name ? busy.what : null
  const visit = n.on && t.state !== 'off' ? visits[n.name] : undefined
  return (
    <li className={n.on ? undefined : 'tn-paused'}>
      <span className={n.on && t.state === 'on' ? 'disc on' : 'disc'}><Icon name={n.on ? 'network' : 'pause'} size={17} /></span>
      <span className="net-text">
        <b>{n.name}</b>
        <small>{sayName(n, t, titles[n.port] ?? t.ports.find((p) => p.port === n.port)?.program)}</small>
        <small className={doing || !visit ? undefined : visit === 'works' ? 'vp-good' : 'vp-bad'}>{doing ? sayBusy(doing) : [visit && sayVisit(visit), sayToday(traffic, n, t.names)].filter(Boolean).join(', ')}</small>
      </span>
      {doing && <span className="spinner" />}
      {traffic?.counts && <button className="round" title={say('traffic.stats')} aria-label={say('traffic.statsFor', { name: n.name })} onClick={() => showStats(n.name)}><Icon name="gauge" size={16} /></button>}
      <button className="pill" disabled={!n.on || t.state === 'off'} onClick={() => openPublic(n.name)}>{say('tunnel.open')}</button>
      <button className="round" aria-label={say('vpn.moreFor', { name: n.name })} onClick={(e) => showMenu(e, [
        { label: say('tunnel.copyAddress'), run: () => void navigator.clipboard.writeText(`https://${n.name}`) },
        { label: say('tunnel.checkOutside'), disabled: !!busy || !n.on || t.state === 'off', run: () => void checkName(n) },
        { label: say(n.on ? 'tunnel.pause' : 'tunnel.resume'), disabled: !!busy, run: () => void setPaused(n, n.on) },
        null,
        { label: say('vpn.remove'), disabled: !!busy, run: () => askToRemoveName(n) },
      ])}><Icon name="dots" size={15} /></button>
    </li>
  )
}

const SignIn = ({ link }: { link: string }) => (
  <section className="bt-visible vp-signin">
    <span className="bt-eye"><Icon name="cloud" size={20} /></span>
    <div><b>{say('tunnel.signInThere')}</b><small>{say('tunnel.thenGoesOn')}</small></div>
    <Copy text={link} /><button className="pill" onClick={() => openLink(link)}>{say('vpn.openAgain')}</button>
  </section>
)

/** DNS entries that only the user can delete, since the sign-in was gone or may not do it. */
const Left = ({ names }: { names: string[] }) => (
  <section className="tn-left">
    <p><b>{say('tunnel.leftTitle')}</b> {say('tunnel.leftText')} <button className="link" onClick={openCloudflare}>{say('tunnel.openCloudflare')}</button></p>
    <ul>{names.map((name) => <li key={name}><span>{name}</span><button className="pill" onClick={() => askToRemoveName(name)}>{say('tunnel.tryAgain')}</button><button className="pill" onClick={() => forgetLeft(name)}>{say('tunnel.deletedIt')}</button></li>)}</ul>
  </section>
)

/** Somebody set these up by hand, so the app shows them and leaves them alone. */
const Others = ({ t }: { t: Tunnel }) => (
  <ul className="group nets vp-list">
    {t.others.map((o) => (
      <li key={o.unit ?? ''}>
        <span className={o.on ? 'disc on' : 'disc'}><Icon name="cloud" size={18} /></span>
        <span className="net-text"><b>{o.unit?.replace('.service', '') ?? 'cloudflared'}</b><small>{say(o.on ? 'tunnel.otherRuns' : 'tunnel.otherStands')}</small><small>{o.names.join(', ')}</small></span>
        <small className="tag" title={say('tunnel.otherWhy')}>{say('vpn.onlySee')}</small>
      </li>
    ))}
  </ul>
)
