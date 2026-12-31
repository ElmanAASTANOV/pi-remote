import { useRef, useState, type ReactNode } from 'react'
import { rich, say } from '../../language'
import { addCertificate, readCertificate, SOON, type GivenCertificate } from '../../flue'
import { openPage } from '../../https'
import { deviceNow } from '../../manager'
import { daysLeft } from '../../probe/https'
import { idFor } from '../../probe/services'
import { Icon } from '../icons'
import { Scheme } from '../Scheme'
import { Copy } from '../settings/parts'

/** How many days a certificate lasts, in a ring that empties. */
export function Ring({ from, until }: { from: number; until: number }) {
  const now = deviceNow()
  const left = daysLeft({ until }, now)
  const part = Math.min(1, Math.max(0, (until - now) / Math.max(1, until - from)))
  return (
    <svg className={`ht-ring ${left < 7 ? 'bad' : left < SOON ? 'soon' : 'good'}`} viewBox="0 0 64 64" role="img" aria-label={left < 0 ? say('certificateParts.ended') : say('certificateParts.daysLeft', { left })}>
      <circle cx="32" cy="32" r="27" /><circle cx="32" cy="32" r="27" pathLength={100} strokeDasharray={`${part * 100} 100`} />
      <text x="32" y="34">{left < 0 ? '0' : left > 999 ? '999+' : left}</text><text x="32" y="45">{say('certificateParts.days')}</text>
    </svg>
  )
}

/** A lock that snaps shut. */
export const Lock = ({ on }: { on: boolean }) => (
  <svg className={on ? 'ht-lock on' : 'ht-lock'} viewBox="0 0 24 24" aria-hidden="true"><path d="M8 11V7.500a4 4 0 0 1 8 0V11" /><rect x="5" y="11" width="14" height="9.500" rx="2.400" /><circle cx="12" cy="15.700" r="1.400" /></svg>
)

/** Says in words what the lock means, next to its switch. */
export const Locked = ({ on, busy }: { on: boolean; busy: boolean }) => <span className={on && !busy ? 'ht-locked on' : 'ht-locked'}>{busy ? <span className="spinner" /> : <Lock on={on} />}{busy ? say('certificateParts.oneMoment') : on ? say('certificateParts.encrypted') : say('certificateParts.notEncrypted')}</span>

export const Url = ({ url, children }: { url: string; children?: ReactNode }) => (
  <p className="ht-url"><button className="link" title={say('certificateParts.openBrowser')} onClick={() => openPage(url)}>{url.startsWith('https://') ? <><Scheme on />{url.slice(8)}</> : url}</button><Copy text={url} />{children}</p>
)

/** A certificate from elsewhere, for a name that is not at home. `host` is the address that waits for it. */
export function AddCertificate({ host, name: old = '', onClose }: { host?: string; name?: string; onClose: (added: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(old || (host ? idFor(host) : ''))
  const [files, setFiles] = useState<GivenCertificate | null>(null)
  const [wrong, setWrong] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function take(list: FileList | null) {
    const all = [...(list ?? [])]
    if (!all.length) return
    const given = await readCertificate(all)
    setFiles(given.pem ? given : null)
    setWrong(given.wrong)
    if (!name) setName(given.name)
  }
  async function save() {
    setBusy(true)
    const refused = await addCertificate(idFor(name), files!.pem)
    setBusy(false)
    if (refused) setWrong(refused)
    else onClose(idFor(name))
  }
  return (
    <form className="sm-card ht-own" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <p>{host ? <>{rich('certificateParts.nameInternetSoFlue', { host })}</> : say('certificateParts.nameInternetSuchAs')}</p>
      <button type="button" className="ht-drop" onClick={() => input.current!.click()}>
        <Icon name={files ? 'check' : 'lock'} size={22} /><b>{files ? files.names.join(', ') : say('certificateParts.chooseCertificateKey')}</b><small>{files ? say('certificateParts.chooseOthers') : say('certificateParts.twoFilesEndPem')}</small>
      </button>
      <input ref={input} type="file" multiple hidden accept=".pem,.crt,.cer,.key" aria-label={say('certificateParts.certificateKey')} onChange={(e) => { void take(e.target.files); e.target.value = '' }} />
      {!host && !old && <label className="sm-row"><span>{say('certificateParts.name')}<small>{say('certificateParts.findList')}</small></span><input className="sm-field" value={name} placeholder="my-domain" autoComplete="off" spellCheck={false} onChange={(e) => setName(e.target.value)} /></label>}
      {wrong && <p className="sm-caution bad" role="alert"><Icon name="warning" size={16} /><span>{wrong}</span></p>}
      <footer className="sm-launch-end"><button type="button" className="pill" onClick={() => onClose(null)}>{say('certificateParts.cancel')}</button><button className="sm-go fl-go" disabled={busy || !files || !name.trim() || !files.pem.includes('PRIVATE KEY-----')}>{busy ? say('certificateParts.adding') : host ? say('certificateParts.addTurnHttps') : say('certificateParts.addIt')}</button></footer>
    </form>
  )
}
