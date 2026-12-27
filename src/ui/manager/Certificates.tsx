import { useEffect, useState } from 'react'
import { loadHttps, openPage, renew, setHttps, useHttps } from '../../https'
import { deviceNow } from '../../manager'
import { daysLeft, type Certificate, type SafeAddress } from '../../probe/https'
import { titleOf } from '../../probe/services'
import { leaveServices, openServices, useServices } from '../../services'
import { openApp, useApp } from '../../store'
import { Icon } from '../icons'
import { usePageVisible } from '../Monitor'
import { RunnerTile } from '../ServiceParts'
import { Copy, Switch } from '../settings/parts'
import { Empty, Hero, Loading, useReading } from './shared'

const SOON = 30

export function Certificates() {
  const { facts, problem, ask, busy } = useHttps()
  const list = useServices((s) => s.list)
  const host = useApp((s) => s.info!.host)
  const device = useApp((s) => s.device!.id)
  const seen = usePageVisible()
  useReading(loadHttps, 30)
  // The apps come from Stoker. If it is not there, the list stays empty.
  useEffect(() => {
    if (!seen) return
    void openServices()
    return leaveServices
  }, [seen, device])

  const trouble = problem && <p className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>{problem}</span></p>
  if (!facts) return <div className="sm-page">{trouble || <Loading text="Looking for certificates…" />}</div>
  const now = deviceNow()
  const apps = (list?.services ?? []).flatMap((s) => s.ports.map((port) => ({ id: `${s.name}-${port}`, title: titleOf(s), runner: s.runner, port, many: s.ports.length > 1 })))
  const others = facts.addresses.filter((a) => !apps.some((x) => x.port === a.to))
  const late = facts.certificates.filter((c) => daysLeft(c, now) < SOON)
  const safe = facts.addresses.length
  return (
    <div className="sm-page">
      {trouble}
      <Hero tone={late.length ? 'red' : 'blue'} icon="lock"
        title={late.length ? `${late.length === 1 ? 'One certificate ends' : `${late.length} certificates end`} soon` : safe ? <><b className="mg-count">{safe}</b> {safe === 1 ? 'address' : 'addresses'} with https</> : facts.name ? 'https for your apps' : 'Certificates on this Pi'}
        about={facts.name ? 'With https, nobody on the way can read along, and the browser shows a lock.' : 'A web server needs one for https. Here you see how long each one lasts.'}
        below={facts.name && <Way host={host} on={safe > 0} />} />

      {ask && (
        <div className="sm-strip ht-ask" role="alert"><Icon name="lock" size={16} />
          <span><b>Tailscale wants your yes first.</b> Allow https for your network on its page, then try {ask.title} again.</span>
          <button onClick={() => openPage(ask.link)}>Open the page</button>
          <button disabled={busy.has(ask.port)} onClick={() => void setHttps(ask.title, ask.port, true)}>Try again</button>
        </div>
      )}

      {facts.name && (
        <>
          <div className="sm-bar"><h3>Your apps</h3><small>For your devices in Tailscale, at home and away</small></div>
          <ul className="ht-apps">
            {apps.map((a) => <AppRow key={a.id} title={a.title} runner={a.runner} port={a.port} many={a.many} safe={facts.addresses.find((x) => x.to === a.port)} busy={busy.has(a.port)} />)}
            {others.map((a) => (
              <li key={a.port} className="ht-app on">
                <Lock on /><div><b>{a.to ? `Port ${a.to}` : 'Something else'}</b><Url at={a} /></div>
                {a.to && <Switch on label={`https for port ${a.to}`} disabled={busy.has(a.to)} onChange={() => void setHttps(`Port ${a.to}`, a.to!, false)} />}
              </li>
            ))}
            <Another ports={facts.ports} taken={[...apps.map((a) => a.port), ...others.flatMap((a) => a.to ?? [])]} />
          </ul>
        </>
      )}

      <div className="sm-bar"><h3>Certificates on the Pi</h3>{facts.hidden && <button className="pill" onClick={() => void loadHttps(true)}><Icon name="key" size={14} /> Show all</button>}</div>
      {facts.certificates.length > 0 ? <ul className="ht-certs">{facts.certificates.map((c) => <Cert key={c.path} cert={c} now={now} canRenew={facts.canRenew} />)}</ul>
        : <Empty icon="lock" title={facts.hidden ? 'Only an administrator can see them' : 'None here'} text={facts.hidden ? 'certbot keeps its certificates to itself. Show all asks for your password.' : `When a web server or certbot has a certificate on this Pi, you see here how long it lasts.${facts.name ? ' Tailscale looks after its own.' : ''}`} />}
    </div>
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

/** A lock that snaps shut. */
const Lock = ({ on }: { on: boolean }) => (
  <svg className={on ? 'ht-lock on' : 'ht-lock'} viewBox="0 0 24 24" aria-hidden="true"><path d="M8 11V7.500a4 4 0 0 1 8 0V11" /><rect x="5" y="11" width="14" height="9.500" rx="2.400" /><circle cx="12" cy="15.700" r="1.400" /></svg>
)

const Url = ({ at }: { at: SafeAddress }) => (
  <p className="ht-url"><button className="link" title="Open in the browser" onClick={() => openPage(at.url)}>{at.url}</button><Copy text={at.url} />{at.open && <em className="mg-tag bad" title="Tailscale Funnel lets everybody in">open to the internet</em>}</p>
)

function AppRow({ title, runner, port, many, safe, busy }: { title: string; runner: Parameters<typeof RunnerTile>[0]['runner']; port: number; many: boolean; safe?: SafeAddress; busy: boolean }) {
  return (
    <li className={safe ? 'ht-app on' : 'ht-app'}>
      <RunnerTile runner={runner} size={34} />
      <div><b>{title}{many && <small> port {port}</small>}</b>{safe ? <Url at={safe} /> : <p>{busy ? 'Setting it up…' : `Only http, on port ${port}`}</p>}</div>
      {busy ? <span className="spinner" /> : <Lock on={!!safe} />}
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
  const says = !text ? 'The port it uses on the Pi, such as 8123' : !valid ? 'A port is a number up to 65535' : taken.includes(port) ? 'It is on the list already' : !ports.includes(port) ? 'Nothing uses this port right now' : 'Something uses this port. Good'
  if (!open) return <li><button className="ht-more" onClick={() => setOpen(true)}><Icon name="plus" size={15} /> Another program on the Pi</button></li>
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
  const part = Math.min(1, Math.max(0, (c.until - now) / Math.max(1, c.until - c.from)))
  const tone = left < 7 ? 'bad' : left < SOON ? 'soon' : 'good'
  return (
    <li className="ht-cert">
      <svg className={`ht-ring ${tone}`} viewBox="0 0 64 64" role="img" aria-label={left < 0 ? 'Ended' : `${left} days left`}>
        <circle cx="32" cy="32" r="27" /><circle cx="32" cy="32" r="27" pathLength={100} strokeDasharray={`${part * 100} 100`} />
        <text x="32" y="34">{left < 0 ? '0' : left > 999 ? '999+' : left}</text><text x="32" y="45">days</text>
      </svg>
      <div>
        <b title={c.names.join(', ')}>{c.names[0]}</b>
        {c.names.length > 1 && <p>and {c.names.slice(1).join(', ')}</p>}
        <p>{c.by === 'itself' ? 'Signed by itself. Browsers warn about it' : `By ${c.by}`}</p>
        <p>{left < 0 ? 'Ended' : 'Until'} {new Date(c.until).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</p>
        <footer>
          {c.certbot && canRenew && (left < SOON ? <button className="pill" disabled={busy} onClick={() => void renew(c.certbot!)}>{busy ? <span className="spinner" /> : <Icon name="refresh" size={14} />} Renew now</button> : <span className="mg-badge good"><Icon name="check" size={12} /> certbot renews it</span>)}
          <button className="link" title={c.path} onClick={() => openApp('files', true, c.path.slice(0, c.path.lastIndexOf('/')), c.certbot ? 'root' : undefined)}>Show the file</button>
        </footer>
      </div>
    </li>
  )
}
