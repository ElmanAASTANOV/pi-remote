/** The apps of the device that anybody on the internet can open, through Cloudflare. The same as in the desktop app, closer to the thumb. */
import { useEffect } from 'react'
import { rich, say } from '../../src/language'
import type { PublicName, Tunnel } from '../../src/probe/tunnel'
import { checkName, closeTunnelSteps, forgetLeft, loadTitles, openCloudflare, openLink, openPublic, openTunnelSteps, setPaused, setTunnel, showStats, signOut, startCounting, useTunnel, useTunnelSteps, type TunnelSteps } from '../../src/tunnel'
import { DOING, isBad, sayBusy, sayName, sayToday, sayTunnel, sayVisit, STEPS } from '../../src/tunnelWords'
import { Icon } from '../../src/ui/icons'
import { TrafficCard, TrafficStats } from '../../src/ui/Traffic'
import { askToRemoveName, askToRemoveTunnel } from './careful'
import { copy, Field, FormSheet, Group, Row, Segments, Sheet, showActions, Switch } from './parts'

export function PublicAddresses() {
  const { tunnel: t, problem, link, adding, traffic, busy } = useTunnel()
  const some = !!t?.names.length
  useEffect(() => { if (some) void loadTitles() }, [some])
  if (!t) return problem && <p className="problem" role="alert">{problem}</p>
  if (!t.fits && !t.others.length) return null
  return (
    <>
      <Group title={say('tunnel.publicAddresses')} note={say('tunnel.throughCloudflare')}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {some && traffic?.counts && <div className="card tn-traffic"><TrafficCard traffic={traffic} names={t.names} Choice={Segments} /></div>}
        {some && traffic && !traffic.counts && <div className="card list tn-traffic"><Row title={say('traffic.startTitle')} note={busy?.what === 'count' ? sayBusy('count') : say('traffic.startText')} lead={<span className="row-sign"><Icon name="gauge" size={22} /></span>} onClick={() => void startCounting()} /></div>}
        {t.fits && <div className="card list">{t.state ? <><Whole t={t} />{t.names.map((n) => <Line key={n.name} n={n} t={t} />)}</> : <Row title={say('tunnel.invite')} note={say('tunnel.inviteText')} lead={<span className="row-sign"><Icon name="cloud" size={22} /></span>} onClick={() => void openTunnelSteps()} />}</div>}
      </Group>
      {link && !adding && <section className="strip"><Icon name="cloud" size={24} /><span><span>{say('tunnel.signInThere')}. {say('tunnel.thenGoesOn')}</span><button className="soft" onClick={() => openLink(link)}>{say('vpn.openPageAgain')}</button></span></section>}
      {t.left.length > 0 && <Group title={say('tunnel.leftTitle')} note={say('tunnel.leftText')}><div className="card list">{t.left.map((name) => <Row key={name} title={name} end={<span className="next"><Icon name="dots" size={20} /></span>} onClick={() => showActions({ title: name, items: [
        { label: say('tunnel.openCloudflare'), icon: 'open', run: openCloudflare }, { label: say('tunnel.tryAgain'), icon: 'refresh', run: () => askToRemoveName(name) }, { label: say('tunnel.deletedIt'), icon: 'check', run: () => forgetLeft(name) },
      ] })} />)}</div></Group>}
      {t.others.length > 0 && <div className="card list tn-others">{t.others.map((o) => <Row key={o.unit ?? ''} title={o.unit?.replace('.service', '') ?? 'cloudflared'} note={[say(o.on ? 'tunnel.otherRuns' : 'tunnel.otherStands'), o.names.join(', '), say('vpn.onlySee2')].filter(Boolean).join(', ')} lead={<span className="row-sign"><Icon name="cloud" size={22} /></span>} />)}</div>}
      {adding && <Steps />}
      <Stats />
    </>
  )
}

/** How much one address is used. */
function Stats() {
  const { stats, tunnel: t, traffic, titles } = useTunnel()
  const n = t?.names.find((o) => o.name === stats)
  if (!t || !n || !traffic?.counts) return null
  return (
    <Sheet label={say('traffic.statsFor', { name: n.name })} onClose={() => showStats(null)}>
      <div className="tn-stats"><h2>{n.name}</h2><p>{sayName(n, t, titles[n.port] ?? t.ports.find((p) => p.port === n.port)?.program)}</p><TrafficStats key={n.name} traffic={traffic} name={n} names={t.names} Choice={Segments} /></div>
    </Sheet>
  )
}

function Whole({ t }: { t: Tunnel }) {
  const busy = useTunnel((s) => s.busy)
  const doing = busy && !busy.name ? busy.what : null
  const on = t.names.length > 0 && t.state !== 'off'
  const more = () => showActions({ title: 'Cloudflare Tunnel', note: t.domain ?? undefined, lead: <span className="row-sign"><Icon name="cloud" size={24} /></span>, items: [
    { label: say('tunnel.addAddress2'), icon: 'plus', disabled: !!busy, run: () => void openTunnelSteps() },
    { label: say('tunnel.openCloudflare'), icon: 'open', run: openCloudflare },
    ...(t.signed ? [{ label: say('tunnel.signOut'), icon: 'leave' as const, disabled: !!busy, run: signOut }] : []),
    null,
    { label: say('tunnel.removeWhole2'), icon: 'trash', bad: true, disabled: !!busy, run: askToRemoveTunnel },
  ] })
  return (
    <div className="row split-row">
      <button type="button" className="row" onClick={more}>
        <span className={`row-sign${doing || !t.names.length ? '' : isBad(t) ? ' bad' : t.state === 'on' ? ' good tn' : ''}`}><Icon name="cloud" size={22} /></span>
        <span className="row-text"><b>Cloudflare Tunnel</b><small>{doing ? sayBusy(doing) : sayTunnel(t)}</small><small>{[t.domain, t.signed && say('tunnel.signedIn')].filter(Boolean).join(', ')}</small></span>
      </button>
      {doing && <i className="spinner" />}
      {t.names.length > 0 && <Switch on={doing === 'on' || (doing !== 'off' && on)} label={say('tunnel.switch')} disabled={!!busy} onChange={(to) => void setTunnel(to)} />}
    </div>
  )
}

function Line({ n, t }: { n: PublicName; t: Tunnel }) {
  const { busy, visits, titles, traffic } = useTunnel()
  const today = sayToday(traffic, n, t.names)
  const doing = busy?.name === n.name ? busy.what : null
  const open = n.on && t.state !== 'off'
  const visit = open ? visits[n.name] : undefined
  const more = () => showActions({ title: n.name, lead: <span className="row-sign"><Icon name="network" size={24} /></span>, items: [
    ...(traffic?.counts ? [{ label: say('traffic.stats'), icon: 'gauge' as const, run: () => showStats(n.name) }] : []),
    { label: say('tunnel.open'), icon: 'open', disabled: !open, run: () => openPublic(n.name) },
    { label: say('tunnel.copyAddress'), icon: 'copy', run: () => copy(`https://${n.name}`, say('https.addressCopied')) },
    { label: say('tunnel.checkOutside'), icon: 'eye', disabled: !!busy || !open, run: () => void checkName(n) },
    { label: say(n.on ? 'tunnel.pause' : 'tunnel.resume'), icon: n.on ? 'pause' : 'play', disabled: !!busy, run: () => void setPaused(n, n.on) },
    null,
    { label: say('vpn.remove3'), icon: 'trash', bad: true, disabled: !!busy, run: () => askToRemoveName(n) },
  ] })
  return (
    <button type="button" className="row" onClick={more}>
      <span className={`row-sign${visit && visit !== 'works' ? ' bad' : open && t.state === 'on' ? ' good' : ''}`}><Icon name={n.on ? 'network' : 'pause'} size={22} /></span>
      <span className="row-text"><b className="whole">{n.name}</b><small>{sayName(n, t, titles[n.port] ?? t.ports.find((p) => p.port === n.port)?.program)}</small>{(doing || visit || today) && <small>{doing ? sayBusy(doing) : [visit && sayVisit(visit), today].filter(Boolean).join(', ')}</small>}</span>
      {doing ? <i className="spinner" /> : <span className="next"><Icon name="dots" size={20} /></span>}
    </button>
  )
}

/** From nothing to an app that anybody can open: the program, the sign-in, the address, and a look from outside. */
function Steps() {
  const f = useTunnelSteps()
  const at = STEPS.findIndex((s) => s.id === f.step)
  const good = f.visit === 'works'
  const button = { install: say('tunnel.install'), signIn: f.waiting ? say('vpn.openAgain') : say('tunnel.signInCloudflare'), address: say('tunnel.goPublic'), done: good || f.doing ? say('tunnel.open') : say('tunnel.checkAgain') }[f.step]
  function run() {
    if (f.step === 'done') { if (!good) { f.checkAgain(); return false } openPublic(f.made!); return null }
    if (f.waiting) f.openAgain()
    else f.go()
    return false
  }
  return (
    <FormSheet title={say('tunnel.sheetTitle')} button={button} leave={f.step === 'done' ? say('tunnel.done') : undefined} off={!!f.doing} onClose={closeTunnelSteps} run={run}>
      <ol className="tn-rail">{STEPS.map((s, i) => <li key={s.id} className={i < at ? 'tn-past' : undefined} aria-current={i === at ? 'step' : undefined}><i>{i < at ? <Icon name="check" size={14} /> : i + 1}</i>{s.name}</li>)}</ol>
      {f.step === 'install' && (
        <>
          <p>{say('tunnel.whatItDoes')}</p>
          <ul className="tn-needs">
            <li><Icon name="network" size={20} /><span>{rich('tunnel.needsDomain')}</span></li>
            <li><Icon name="download" size={20} /><span>{rich('tunnel.getsProgram')}</span></li>
            <li><Icon name="eye" size={20} /><span>{rich('tunnel.cloudflareReads')}</span></li>
          </ul>
        </>
      )}
      {f.step === 'signIn' && (f.waiting ? <p className="tn-doing" role="status"><i className="spinner" /> {say('tunnel.waitsForSignIn')}</p> : <><p>{say('tunnel.signInText')}</p><p className="hint">{say('tunnel.signInStays')}</p></>)}
      {f.step === 'address' && <Address f={f} />}
      {f.step === 'done' && (
        <section className={good ? 'tn-ready' : 'tn-ready not'}>
          <span><Icon name={good ? 'check' : f.doing ? 'network' : 'warning'} size={34} /></span>
          <b>{f.made}</b>
          {!f.doing && f.visit && <p>{sayVisit(f.visit)}</p>}
          <button type="button" className="text-button" onClick={() => copy(`https://${f.made}`, say('https.addressCopied'))}>{say('tunnel.copyAddress')}</button>
        </section>
      )}
      {f.problem && <p className="problem" role="alert">{f.problem}</p>}
      {f.doing && <p className="tn-doing" role="status"><i className="spinner" /> {DOING[f.doing]}</p>}
    </FormSheet>
  )
}

function Address({ f }: { f: TunnelSteps }) {
  return (
    <>
      <div className="tn-apps" role="radiogroup" aria-label={say('tunnel.whichApp')}>
        {f.apps.map((a) => (
          <button key={a.port} type="button" role="radio" aria-checked={!f.other && a.port === f.port} onClick={() => f.chooseApp(a.port)}>
            <b>{a.title}</b><small>{a.names.length ? say('tunnel.isPublicAs', { port: a.port, names: a.names.join(', ') }) : say('tunnel.port', { port: a.port })}</small>
          </button>
        ))}
        <button type="button" role="radio" aria-checked={f.other} onClick={() => f.chooseApp(null)}><b>{say('tunnel.anotherPort')}</b><small>{say('tunnel.anotherPortText')}</small></button>
      </div>
      {f.other && <Field label={say('tunnel.portField')} value={f.typedPort} kind="numeric" hint="8080" onChange={f.setTypedPort} />}
      <Field label={say('vpn.name')} value={f.label} kind="url" hint="music" onChange={f.setLabel} />
      <Field label={say('tunnel.domain')} value={f.domain} kind="url" hint="example.com" onChange={f.setDomain} />
      <p className="hint">{f.domain ? rich('tunnel.willBe', { address: <b>{`https://${f.name}`}</b> }) : say('tunnel.domainYouChose')}</p>
    </>
  )
}
