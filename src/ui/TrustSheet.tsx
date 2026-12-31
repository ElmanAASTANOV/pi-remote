import { rich, say } from '../language'
import { leaveDevice, trustDevice, useApp } from '../store'

export function TrustSheet() {
  const { hostKey, device } = useApp()
  if (!hostKey || !device) return null
  return (
    <div className="veil">
      <div className="sheet" role="alertdialog" aria-labelledby="trust-title">
        <h2 id="trust-title">{say('trust.firstTimeConnecting', { name: device.name })}</h2>
        <p>{say('trust.checkKeyBelongsDevice')}</p>
        <ul className="keys">{hostKey.fingerprints.map((f) => <li key={f}>{f}</li>)}</ul>
        <p className="hint">{rich('trust.compareRunDeviceSsh')}</p>
        <div className="buttons">
          <button onClick={leaveDevice} autoFocus>{say('trust.cancel')}</button>
          <button className="primary" onClick={() => void trustDevice()}>{say('trust.trustConnect')}</button>
        </div>
      </div>
    </div>
  )
}
