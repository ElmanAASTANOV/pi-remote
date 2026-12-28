import { useState } from 'react'
import { goToPage, deviceNow } from '../../manager'
import { nameOf, openSite, setLock, unlock, useFlue } from '../../flue'
import { addressOf, countsFor, isHomeName, opensNothing, urlOf, type FlueSettings, type FlueSite } from '../../probe/flue'
import { daysLeft } from '../../probe/https'
import { copyPorts, titleOf } from '../../probe/services'
import { openUrl, useServices, webHost } from '../../services'
import { Icon } from '../icons'
import { RunnerTile } from '../ServiceParts'
import { Copy, Switch } from '../settings/parts'
import { AddCertificate, dayOf, Lock, SOON } from './CertificateParts'
import { SiteTile } from './WebParts'

/** The addresses at home, each with a lock to turn on and off. */
export function HomeLocks() {
  const { flue, settings, locked } = useFlue()
  if (!flue) return null
  const sites = settings?.site ?? []
  return (
    <>
      <div className="sm-bar"><h3>At home</h3>{settings && <><small>For everybody in your network</small><button className="pill" onClick={() => void openSite({ host: null })}><Icon name="plus" size={13} /> New address</button></>}</div>
      {!flue.version ? <button className="fl-drop" onClick={() => goToPage('web')}><Lock on /><span><b>Give your apps an address with a lock</b><small>Such as https://photos.local. You need no domain. <u>See how</u></small></span></button>
        : locked ? <button className="fl-drop" onClick={unlock}><Icon name="key" size={24} /><span><b>Show the addresses</b><small>They are for administrators. Type your password once.</small></span></button>
          : settings && sites.length === 0 ? <button className="fl-drop" onClick={() => void openSite({ host: null })}><Lock on /><span><b>Make the first address</b><small>Such as photos.local. Its lock is on from the start.</small></span></button>
            : settings && <ul className="ht-apps">{[...sites].sort((a, b) => Number(a.host === '*') - Number(b.host === '*')).map((s) => <Row key={s.host} f={settings} site={s} />)}</ul>}
    </>
  )
}

function Row({ f, site }: { f: FlueSettings; site: FlueSite }) {
  const certificates = useFlue((s) => s.certificates)
  const apps = useServices((s) => s.list)?.services ?? []
  const [busy, setBusy] = useState<'on' | 'off' | null>(null)
  const [adding, setAdding] = useState(false)
  const to = site.route?.find((r) => r.path === '/')?.to ?? []
  const app = apps.find((s) => s.name !== 'flue' && copyPorts(s).some((p) => to.includes(addressOf(p))))
  const opens = site.files ? site.files.slice(site.files.lastIndexOf('/') + 1) : app ? titleOf(app) : opensNothing(site) ? 'nothing yet' : to[0]
  const on = !!site.certificate && f.https > 0
  const cert = certificates.find((c) => (site.certificate === 'home' ? c.home && c.hosts.includes(site.host) : !c.home && c.name === site.certificate))
  const url = urlOf(f, site, webHost())
  const left = cert && daysLeft({ until: cert.until * 1000 }, deviceNow())
  const late = on && !cert?.home && left !== undefined && left < SOON
  const every = site.host === '*'
  const home = isHomeName(site.host)

  async function put(certificate: string | null) {
    setBusy(certificate ? 'on' : 'off')
    await setLock(site.host, certificate)
    setBusy(null)
  }
  const change = (to: boolean) => {
    if (!to) return void put(null)
    const own = certificates.find((c) => !c.home && countsFor(c, site.host) && c.until * 1000 > deviceNow())
    if (home || own) void put(home ? 'home' : own!.name)
    else setAdding(true)
  }
  const says = busy === 'on' ? 'Making the certificate…' : busy === 'off' ? 'Turning it off…'
    : every ? 'Opens by any name, and a lock needs one name'
      : !on ? 'No lock. Others in your network could read along'
        : site.certificate === 'home' ? 'Renews itself'
          : left === undefined ? 'With your certificate' : left < 0 ? `Your certificate ended on ${dayOf(cert!.until * 1000)}` : `Your certificate lasts until ${dayOf(cert!.until * 1000)}`
  return (
    <li className="ht-item">
      <div className={`ht-app${on ? ' on' : ''}${late ? ' late' : ''}`}>
        {app ? <RunnerTile runner={app.runner} size={36} /> : <SiteTile size={36} />}
        <div>
          <p className="ht-name"><button title="Open in the browser" onClick={() => openUrl(url)}>{nameOf(site.host)}</button><Copy text={url} /></p>
          <p title={on && cert?.home ? `This one lasts until ${dayOf(cert.until * 1000)}. Flue makes a new one a month before` : undefined}>Opens {opens}<i>·</i><span>{says}</span></p>
        </div>
        {late && <button className="pill" onClick={() => setAdding(true)}>Add a new one</button>}
        {every ? <button className="pill" onClick={() => void openSite({ host: null, ...(app ? { app: app.name } : site.files ? { website: true, folder: site.files } : {}) })}>Give it a name</button>
          : <>{busy ? <span className="spinner" /> : <Lock on={on} />}<Switch on={busy ? busy === 'on' : on} label={`https for ${site.host}`} disabled={!!busy} onChange={change} /></>}
      </div>
      {adding && <AddCertificate host={site.host} name={late ? site.certificate : undefined} onClose={(name) => { setAdding(false); if (name && name !== site.certificate) void put(name) }} />}
    </li>
  )
}
