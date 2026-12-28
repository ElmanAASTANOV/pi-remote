import { useState } from 'react'
import { goToPage, deviceNow } from '../../manager'
import { dayOf, lockOf, openSite, setLock, unlock, useFlue } from '../../flue'
import { urlOf, type FlueSettings, type FlueSite } from '../../probe/flue'
import { openUrl, useServices, webHost } from '../../services'
import { Icon } from '../icons'
import { Scheme } from '../Scheme'
import { RunnerTile } from '../ServiceParts'
import { Copy, Switch } from '../settings/parts'
import { AddCertificate, Lock, Locked } from './CertificateParts'
import { Loading } from './shared'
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
            : !settings ? <Loading text="Reading the addresses…" /> : <ul className="ht-apps">{[...sites].sort((a, b) => Number(a.host === '*') - Number(b.host === '*')).map((s) => <Row key={s.host} f={settings} site={s} />)}</ul>}
    </>
  )
}

function Row({ f, site }: { f: FlueSettings; site: FlueSite }) {
  const certificates = useFlue((s) => s.certificates)
  const apps = useServices((s) => s.list)?.services ?? []
  const [busy, setBusy] = useState<'on' | 'off' | null>(null)
  const [adding, setAdding] = useState(false)
  const { app, opens, on, cert, late, every, home, own, says } = lockOf(f, site, certificates, apps, deviceNow())
  const url = urlOf(f, site, webHost())

  async function put(certificate: string | null) {
    setBusy(certificate ? 'on' : 'off')
    await setLock(site.host, certificate)
    setBusy(null)
  }
  const change = (to: boolean) => {
    if (!to) return void put(null)
    if (home || own) void put(home ? 'home' : own!.name)
    else setAdding(true)
  }
  // It changes with the click, as making the certificate takes a moment.
  const shown = busy ? busy === 'on' : on
  const now = busy === 'on' ? 'Making the certificate…' : busy === 'off' ? 'Turning it off…' : says
  return (
    <li className="ht-item">
      <div className={`ht-app${on ? ' on' : ''}${late ? ' late' : ''}`}>
        {app ? <RunnerTile runner={app.runner} size={36} /> : <SiteTile size={36} />}
        <div>
          <p className="ht-name"><button title="Open in the browser" onClick={() => openUrl(url)}><Scheme on={shown} />{url.replace(/^https?:\/\//, '')}</button><Copy text={url} /></p>
          <p title={on && cert?.home ? `This one lasts until ${dayOf(cert.until * 1000)}. Flue makes a new one a month before` : undefined}>Opens {opens}<i>·</i><span>{now}</span></p>
        </div>
        {late && <button className="pill" onClick={() => setAdding(true)}>Add a new one</button>}
        {every ? <button className="pill" onClick={() => void openSite({ host: null, ...(app ? { app: app.name } : site.files ? { website: true, folder: site.files } : {}) })}>Give it a name</button>
          : <><Locked on={shown} busy={!!busy} /><Switch on={shown} label={`https for ${site.host}`} disabled={!!busy} onChange={change} /></>}
      </div>
      {adding && <AddCertificate host={site.host} name={late ? site.certificate : undefined} onClose={(name) => { setAdding(false); if (name && name !== site.certificate) void put(name) }} />}
    </li>
  )
}
