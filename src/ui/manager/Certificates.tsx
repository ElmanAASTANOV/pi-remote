import { useEffect, useState } from 'react'
import { askToRemoveCertificate, dayOf, knowsFlue, SOON, loadExtras, loadFlue, useFlue } from '../../flue'
import { loadHttps, openPage, renew, setHttps, useHttps } from '../../https'
import { deviceNow } from '../../manager'
import type { FlueCertificate } from '../../probe/flue'
import { daysLeft, type Certificate, type SafeAddress } from '../../probe/https'
import { titleOf } from '../../probe/services'
import { leaveServices, openServices, openUrl, useServices, webAddress } from '../../services'
import { openApp, useApp } from '../../store'
import { Icon } from '../icons'
import { Scheme } from '../Scheme'
import { useSeen } from '../Monitor'
import { RunnerTile } from '../ServiceParts'
import { Switch } from '../settings/parts'
import { AddCertificate, Locked, Ring, Url } from './CertificateParts'
import { HomeLocks } from './HomeLocks'
import { Empty, Hero, Loading, useReading } from './shared'
import { TrustDevices } from './TrustDevices'
import { WallHints } from './Web'

const Funnel = ({ at }: { at: SafeAddress }) => <Url url={at.url}>{at.open && <em className="mg-tag bad" title="Tailscale Funnel lets everybody in">open to the internet</em>}</Url>

export function Certificates() {
  const { facts, problem, ask, busy } = useHttps()
  const list = useServices((s) => s.list)
  const host = useApp((s) => s.info!.host)
  const device = useApp((s) => s.device!.id)
  const seen = useSeen('services')
  const flue = useFlue()
  const pace = useReading('certs', loadHttps)
  // The apps come from Stoker. If it is not there, the list stays empty.
  useEffect(() => {
    if (!seen) return
    void openServices()
    if (knowsFlue()) void loadFlue().then((there) => { if (there) void loadExtras() })
    return leaveServices
  }, [seen, device])

  const trouble = [problem, flue.problem].filter(Boolean).map((p) => <p key={p} className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>{p}</span></p>)
  if (!facts) return <>{pace}<div className="sm-page">{trouble.length ? trouble : <Loading text="Looking for certificates…" />}</div></>
  const now = deviceNow()
  const running = (list?.services ?? []).filter((s) => s.name !== 'flue')
  const apps = running.flatMap((s) => s.ports.map((port) => ({ id: `${s.name}-${port}`, title: titleOf(s), runner: s.runner, port, many: s.ports.length > 1 })))
  const others = facts.addresses.filter((a) => !apps.some((x) => x.port === a.to))
  // Flue renews its own in time.
  const given = flue.certificates.filter((c) => !c.home)
  const late = [...facts.certificates.map((c) => c.until), ...given.map((c) => c.until * 1000)].filter((until) => daysLeft({ until }, now) < SOON).length
  const named = (flue.settings?.site ?? []).filter((s) => s.host !== '*')
  const locked = flue.settings?.https ? named.filter((s) => s.certificate) : []
  const safe = facts.addresses.length + locked.length
  const all = facts.addresses.length + named.length
  const ways = !!facts.name || !!flue.settings
  return (
    <>
      {pace}
      <div className="sm-page">
        {trouble}
        <Hero tone={late ? 'red' : 'blue'} icon="lock"
          title={late ? `${late === 1 ? 'One certificate ends' : `${late} certificates end`} soon` : safe ? <><b className="mg-count">{safe}</b> {safe < all ? `of ${all} addresses use https` : safe === 1 ? 'address uses https' : 'addresses use https'}</> : ways ? 'Turn http into https' : 'https for your addresses'}
          about="https, also called TLS, encrypts what goes between the browser and the device. Nobody on the way can read along."
          below={ways && <Way host={host} on={safe > 0} />} />

        {knowsFlue() && <HomeLocks />}
        {flue.settings && locked.length > 0 && <WallHints f={flue.settings} apps={running} only={[flue.settings.https]} />}
        {locked.some((s) => s.certificate === 'home') && <TrustDevices />}

        {facts.name && (
          <>
            <div className="sm-bar"><h3>At home and away</h3><small>For your own devices in Tailscale. They never warn</small></div>
            {ask && (
              <div className="sm-strip ht-ask" role="alert"><Icon name="lock" size={16} />
                <span><b>Tailscale wants your yes first.</b> Allow https for your network on its page, then try {ask.title} again.</span>
                <button onClick={() => openPage(ask.link)}>Open the page</button>
                <button disabled={busy.has(ask.port)} onClick={() => void setHttps(ask.title, ask.port, true)}>Try again</button>
              </div>
            )}
            <ul className="ht-apps">
              {apps.map((a) => <AppRow key={a.id} title={a.title} runner={a.runner} port={a.port} many={a.many} safe={facts.addresses.find((x) => x.to === a.port)} busy={busy.has(a.port)} />)}
              {others.map((a) => (
                <li key={a.port} className="ht-app on">
                  <div><b>{a.to ? `Port ${a.to}` : 'Something else'}</b><Funnel at={a} /></div>
                  <Locked on busy={!!a.to && busy.has(a.to)} />{a.to && <Switch on label={`https for port ${a.to}`} disabled={busy.has(a.to)} onChange={() => void setHttps(`Port ${a.to}`, a.to!, false)} />}
                </li>
              ))}
              <Another ports={facts.ports} taken={[...apps.map((a) => a.port), ...others.flatMap((a) => a.to ?? [])]} />
            </ul>
          </>
        )}

        <Files key={device} certificates={facts.certificates} made={flue.certificates} hidden={facts.hidden} canRenew={facts.canRenew} now={now} open={late > 0 || !ways} />
      </div>
    </>
  )
}

/** Every certificate there is, for those who want to know. It opens by itself if one needs care. */
function Files({ certificates, made, hidden, canRenew, now, open: first }: { certificates: Certificate[]; made: FlueCertificate[]; hidden: boolean; canRenew: boolean; now: number; open: boolean }) {
  const [wanted, setWanted] = useState<boolean | null>(null)
  const [adding, setAdding] = useState(false)
  const hasFlue = useFlue((s) => !!s.settings)
  const open = wanted ?? first
  const count = certificates.length + made.length
  return (
    <section className={open ? 'ht-files open' : 'ht-files'}>
      <button className="ht-fold" aria-expanded={open} onClick={() => setWanted(!open)}><Icon name="chevron" size={14} /><b>All certificates</b><small>{count ? `${count} on this device, with the day each one ends` : 'None that you may see'}</small></button>
      {open && (
        <>
          {count > 0 ? <ul className="ht-certs">{made.map((c) => <Made key={`${c.home}${c.name}`} cert={c} />)}{certificates.map((c) => <Cert key={c.path} cert={c} now={now} canRenew={canRenew} />)}</ul>
            : !hidden && <Empty icon="lock" title="None here" text="When an address gets a lock, or a web server or certbot has a certificate on this device, you see here how long it lasts." />}
          {adding && <AddCertificate onClose={() => setAdding(false)} />}
          <footer>
            {hasFlue && !adding && <button className="pill" onClick={() => setAdding(true)}><Icon name="plus" size={13} /> Add your own</button>}
            {hidden && <><button className="pill" onClick={() => void loadHttps(true)}><Icon name="key" size={14} /> Show those of certbot</button><small>Only an administrator can see them.</small></>}
          </footer>
        </>
      )}
    </section>
  )
}

function Made({ cert: c }: { cert: FlueCertificate }) {
  const [from, until] = [c.from * 1000, c.until * 1000]
  return (
    <li className="ht-cert">
      <Ring from={from} until={until} />
      <div>
        <b title={c.hosts.join(', ')}>{c.hosts[0] ?? c.name}</b>
        {c.hosts.length > 1 && <p>and {c.hosts.slice(1).join(', ')}</p>}
        <p>{c.home ? 'Made by Flue' : `Added by you as ${c.name}`}</p>
        <p>{until < deviceNow() ? 'Ended' : 'Until'} {dayOf(until)}</p>
        <footer>{c.home ? <span className="mg-badge good"><Icon name="check" size={12} /> Flue renews it</span> : <button className="pill" onClick={() => askToRemoveCertificate(c.name)}>Remove</button>}</footer>
      </div>
    </li>
  )
}

/** The way from a device to the Pi. Letters run along it in a closed tube. */
const Way = ({ host, on }: { host: string; on: boolean }) => (
  <div className={on ? 'ht-way on' : 'ht-way'} aria-hidden="true">
    <span><Icon name="phone" size={22} /><small>Your devices</small></span>
    <div>{[0, 1, 2].map((i) => <i key={i} style={{ animationDelay: `${i * -1.1}s` }}><u /></i>)}<b><Icon name="lock" size={15} /></b></div>
    <span><Icon name="board" size={22} /><small>{host}</small></span>
  </div>
)

function AppRow({ title, runner, port, many, safe, busy }: { title: string; runner: Parameters<typeof RunnerTile>[0]['runner']; port: number; many: boolean; safe?: SafeAddress; busy: boolean }) {
  return (
    <li className={safe ? 'ht-app on' : 'ht-app'}>
      <RunnerTile runner={runner} size={34} />
      <div><b>{title}{many && <small> port {port}</small>}</b>{safe ? <Funnel at={safe} /> : busy ? <p>Setting it up…</p> : <p className="ht-url"><button className="link" title="Open in the browser" onClick={() => openUrl(webAddress(port))}><Scheme on={false} />{webAddress(port).replace('http://', '')}</button></p>}</div>
      <Locked on={!!safe} busy={busy} />
      <Switch on={!!safe} label={`https for ${title}${many ? `, port ${port}` : ''}`} disabled={busy} onChange={(on) => void setHttps(title, port, on)} />
    </li>
  )
}

/** For what runs without Stoker, such as Home Assistant. */
function Another({ ports, taken }: { ports: number[]; taken: number[] }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const port = Number(text)
  const valid = Number.isInteger(port) && port > 0 && port < 65_536
  const says = !text ? 'The port it uses on the device, such as 8123' : !valid ? 'A port is a number up to 65535' : taken.includes(port) ? 'It is on the list already' : !ports.includes(port) ? 'Nothing uses this port right now' : 'Something uses this port. Good'
  if (!open) return <li><button className="ht-more" onClick={() => setOpen(true)}><Icon name="plus" size={15} /> Another program on the device</button></li>
  return (
    <li>
      <form className="ht-app ht-new" onSubmit={(e) => { e.preventDefault(); setOpen(false); setText(''); void setHttps(`Port ${port}`, port, true) }}>
        <input className="sm-field" autoFocus inputMode="numeric" aria-label="Port of the program" placeholder="8123" value={text} onChange={(e) => setText(e.target.value.trim())} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)} />
        <p role="status">{says}</p>
        <button type="button" className="pill" onClick={() => setOpen(false)}>Cancel</button>
        <button className="sm-go" disabled={!valid || taken.includes(port)}>Add https</button>
      </form>
    </li>
  )
}

function Cert({ cert: c, now, canRenew }: { cert: Certificate; now: number; canRenew: boolean }) {
  const busy = useHttps((s) => s.busy.has(c.certbot ?? ''))
  const left = daysLeft(c, now)
  return (
    <li className="ht-cert">
      <Ring from={c.from} until={c.until} />
      <div>
        <b title={c.names.join(', ')}>{c.names[0]}</b>
        {c.names.length > 1 && <p>and {c.names.slice(1).join(', ')}</p>}
        <p>{c.by === 'itself' ? 'Signed by itself. Browsers warn about it' : `By ${c.by}`}</p>
        <p>{left < 0 ? 'Ended' : 'Until'} {dayOf(c.until)}</p>
        <footer>
          {c.certbot && canRenew && (left < SOON ? <button className="pill" disabled={busy} onClick={() => void renew(c.certbot!)}>{busy ? <span className="spinner" /> : <Icon name="refresh" size={14} />} Renew now</button> : <span className="mg-badge good"><Icon name="check" size={12} /> certbot renews it</span>)}
          <button className="link" title={c.path} onClick={() => openApp('files', true, c.path.slice(0, c.path.lastIndexOf('/')), c.certbot ? 'root' : undefined)}>Show the file</button>
        </footer>
      </div>
    </li>
  )
}
