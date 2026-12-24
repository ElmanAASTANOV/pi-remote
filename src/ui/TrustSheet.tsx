import { leaveDevice, trustDevice, useApp } from '../store'

export function TrustSheet() {
  const { hostKey, device } = useApp()
  if (!hostKey || !device) return null
  return (
    <div className="veil">
      <div className="sheet" role="alertdialog" aria-labelledby="trust-title">
        <h2 id="trust-title">First time connecting to {device.name}</h2>
        <p>Check that this key belongs to your device. If you're on your own network and just set it up, it's most likely right.</p>
        <ul className="keys">{hostKey.fingerprints.map((f) => <li key={f}>{f}</li>)}</ul>
        <p className="hint">To compare, run this on the device: <code>ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub</code></p>
        <div className="buttons">
          <button onClick={leaveDevice} autoFocus>Cancel</button>
          <button className="primary" onClick={() => void trustDevice()}>Trust and connect</button>
        </div>
      </div>
    </div>
  )
}
