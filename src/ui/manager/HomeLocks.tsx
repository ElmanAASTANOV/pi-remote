import { useState } from 'react'
import { rich, say } from '../../language'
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
      <div className="sm-bar"><h3>{say('homeLocks.atHome')}</h3>{settings && <><small>{say('homeLocks.everybodyNetwork')}</small><button className="pill" onClick={() => void openSite({ host: null })}><Icon name="plus" size={13} /> {say('homeLocks.newAddress')}</button></>}</div>
      {!flue.version ? <button className="fl-drop" onClick={() => goToPage('web')}><Lock on /><span><b>{say('homeLocks.giveAppsAddressWith')}</b><small>{rich('homeLocks.suchAsHttpsPhotos')}</small></span></button>
        : locked ? <button className="fl-drop" onClick={unlock}><Icon name="key" size={24} /><span><b>{say('homeLocks.showAddresses')}</b><small>{say('homeLocks.theyAreAdministratorsType')}</small></span></button>
          : settings && sites.length === 0 ? <button className="fl-drop" onClick={() => void openSite({ host: null })}><Lock on /><span><b>{say('homeLocks.makeFirstAddress')}</b><small>{say('homeLocks.suchAsPhotosLocal')}</small></span></button>
            : !settings ? <Loading text={say('homeLocks.readingAddresses')} /> : <ul className="ht-apps">{[...sites].sort((a, b) => Number(a.host === '*') - Number(b.host === '*')).map((s) => <Row key={s.host} f={settings} site={s} />)}</ul>}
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
  const now = busy === 'on' ? say('homeLocks.makingCertificate') : busy === 'off' ? say('homeLocks.turningOff') : says
  return (
    <li className="ht-item">
      <div className={`ht-app${on ? ' on' : ''}${late ? ' late' : ''}`}>
        {app ? <RunnerTile runner={app.runner} size={36} /> : <SiteTile size={36} />}
        <div>
          <p className="ht-name"><button title={say('homeLocks.openBrowser')} onClick={() => openUrl(url)}><Scheme on={shown} />{url.replace(/^https?:\/\//, '')}</button><Copy text={url} /></p>
          <p title={on && cert?.home ? say('homeLocks.oneLastsUntilFlue', { until: dayOf(cert.until * 1000) }) : undefined}>{say('homeLocks.opens', { opens })}<i>·</i><span>{now}</span></p>
        </div>
        {late && <button className="pill" onClick={() => setAdding(true)}>{say('homeLocks.addNewOne')}</button>}
        {every ? <button className="pill" onClick={() => void openSite({ host: null, ...(app ? { app: app.name } : site.files ? { website: true, folder: site.files } : {}) })}>{say('homeLocks.giveName')}</button>
          : <><Locked on={shown} busy={!!busy} /><Switch on={shown} label={say('homeLocks.httpsFor', { host: site.host })} disabled={!!busy} onChange={change} /></>}
      </div>
      {adding && <AddCertificate host={site.host} name={late ? site.certificate : undefined} onClose={(name) => { setAdding(false); if (name && name !== site.certificate) void put(name) }} />}
    </li>
  )
}
