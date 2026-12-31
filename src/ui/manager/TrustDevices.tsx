import { useEffect, useState } from 'react'
import { rich, say } from '../../language'
import { askToStopTrust, guideAt, loadTrust, saveHomeCertificate, trustHere, useFlue } from '../../flue'
import { useApp } from '../../store'
import { Code } from '../Code'
import { FlueUpdate } from '../FlueSign'
import { Icon } from '../icons'
import { useUpdateOf } from '../../shop'
import { Copy } from '../settings/parts'
import { Lock } from './CertificateParts'

/** Browsers know nothing of a certificate made at home until somebody tells them. One button for this computer, one code for all others. */
export function TrustDevices() {
  const trust = useFlue((s) => s.trust)
  const old = useUpdateOf('flue')
  const device = useApp((s) => s.device!.id)
  const host = useApp((s) => s.info!.host)
  const [asking, setAsking] = useState(false)
  useEffect(() => { void loadTrust() }, [device])
  // An older Flue has no guide yet.
  const guide = old ? null : guideAt()
  const save = () => void saveHomeCertificate()
  const go = () => {
    setAsking(true)
    void trustHere(true).finally(() => setAsking(false))
  }
  return (
    <>
      <div className="sm-bar"><h3>{say('trustDevices.stopBrowsersWarning')}</h3><small>{say('trustDevices.onceEachDevice')}</small></div>
      <section className="ht-trust">
        <article className={trust === 'yes' ? 'yes' : ''}>
          <span className="ht-pic"><Icon name="mac" size={46} /><Lock on={trust === 'yes'} /></span>
          <div>
            <b>{say('trustDevices.this')}</b>
            <p role="status">{asking ? say('trustDevices.asksIfAgreeLook') : trust === 'yes' ? say('trustDevices.trustsAddressesOpenWithout', { host }) : trust === 'byHand' ? say('trustDevices.eachBrowserHereHas') : say('trustDevices.browserStillWarnsBefore')}</p>
            {trust === 'yes' ? <button className="link" onClick={askToStopTrust}>{say('trustDevices.stopTrusting')}</button>
              : trust === 'byHand' ? <button className="sm-go fl-go" onClick={save}><Icon name="download" size={15} /> {say('trustDevices.saveCertificate')}</button>
                : <button className="sm-go fl-go" disabled={trust === null || asking} onClick={go}>{asking ? <span className="spinner" /> : <Icon name="shield" size={16} />} {say('trustDevices.trust', { host })}</button>}
          </div>
        </article>
        <article>
          {guide ? <Code text={guide.code} /> : <span className="ht-pic"><Icon name="phone" size={46} /></span>}
          <div>
            <b>{say('trustDevices.phoneOrTablet')}</b>
            {guide ? <p>{say('trustDevices.pointCameraCodePage')}</p>
              : old ? <p>{say('trustDevices.withNewFlueOnly')}</p>
                : <><p>{say('trustDevices.sendFileOpenThere')}</p><button className="pill" onClick={save}>{say('trustDevices.saveCertificate')}</button></>}
          </div>
        </article>
        <footer>{guide && <p><Icon name="mac" size={15} /><span>{rich('trustDevices.anotherComputerOpenThere', { text: guide.text })}</span><Copy text={guide.text} /></p>}<small>{say('trustDevices.countsOnlyNamesHome')}</small></footer>
      </section>
      <FlueUpdate />
    </>
  )
}
