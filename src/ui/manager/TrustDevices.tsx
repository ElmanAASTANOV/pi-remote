import { useEffect, useMemo, useState } from 'react'
import { encode } from 'uqr'
import { askToStopTrust, guideAt, loadTrust, saveHomeCertificate, trustHere, useFlue } from '../../flue'
import { useApp } from '../../store'
import { COMPUTER } from '../../system'
import { FlueUpdate } from '../FlueSign'
import { Icon } from '../icons'
import { Copy } from '../settings/parts'
import { Lock } from './CertificateParts'

/** A picture for the camera of a phone. Always dark on white, as not every camera reads the other way round. */
function Code({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const { size, data } = encode(text, { ecc: 'M', border: 2 })
    return { size, path: data.map((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('') }
  }, [text])
  return <svg className="ht-code" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Code for ${text}`} shapeRendering="crispEdges"><path d={path} /></svg>
}

/** Browsers know nothing of a certificate made at home until somebody tells them. One button for this computer, one code for all others. */
export function TrustDevices() {
  const trust = useFlue((s) => s.trust)
  const old = useFlue((s) => s.flue?.old)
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
      <div className="sm-bar"><h3>Stop the browser's warning</h3><small>Once for each device</small></div>
      <section className="ht-trust">
        <article className={trust === 'yes' ? 'yes' : ''}>
          <span className="ht-pic"><Icon name="mac" size={46} /><Lock on={trust === 'yes'} /></span>
          <div>
            <b>This {COMPUTER}</b>
            <p role="status">{asking ? `Your ${COMPUTER} asks if you agree. Look for its window.` : trust === 'yes' ? `It trusts ${host}. Your addresses open without a warning.` : trust === 'byHand' ? 'Each browser here has a list of its own. The guide shows the steps.' : 'The browser still warns before it opens your addresses.'}</p>
            {trust === 'yes' ? <button className="link" onClick={askToStopTrust}>Stop trusting…</button>
              : trust === 'byHand' ? <button className="sm-go fl-go" onClick={save}><Icon name="download" size={15} /> Save the certificate</button>
                : <button className="sm-go fl-go" disabled={trust === null || asking} onClick={go}>{asking ? <span className="spinner" /> : <Icon name="shield" size={16} />} Trust {host}</button>}
          </div>
        </article>
        <article>
          {guide ? <Code text={guide.code} /> : <span className="ht-pic"><Icon name="phone" size={46} /></span>}
          <div>
            <b>Phone or tablet</b>
            {guide ? <p>Point its camera at the code. A page shows you each step, and its lock closes when it works. The phone has to be in your home network.</p>
              : old ? <p>With the new Flue, you only scan a code here.</p>
                : <><p>Send it this file and open it there.</p><button className="pill" onClick={save}>Save the certificate</button></>}
          </div>
        </article>
        <footer>{guide && <p><Icon name="mac" size={15} /><span>Another computer? Open <b>{guide.text}</b> there.</span><Copy text={guide.text} /></p>}<small>This counts only for names at home, such as .local. Nobody can use it to look like your bank.</small></footer>
      </section>
      <FlueUpdate />
    </>
  )
}
