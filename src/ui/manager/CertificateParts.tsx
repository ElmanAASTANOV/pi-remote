import { useRef, useState, type ReactNode } from 'react'
import { addCertificate } from '../../flue'
import { openPage } from '../../https'
import { deviceNow } from '../../manager'
import { daysLeft } from '../../probe/https'
import { idFor } from '../../probe/services'
import { Icon } from '../icons'
import { Copy } from '../settings/parts'

export const SOON = 30
export const dayOf = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

/** How many days a certificate lasts, in a ring that empties. */
export function Ring({ from, until }: { from: number; until: number }) {
  const now = deviceNow()
  const left = daysLeft({ until }, now)
  const part = Math.min(1, Math.max(0, (until - now) / Math.max(1, until - from)))
  return (
    <svg className={`ht-ring ${left < 7 ? 'bad' : left < SOON ? 'soon' : 'good'}`} viewBox="0 0 64 64" role="img" aria-label={left < 0 ? 'Ended' : `${left} days left`}>
      <circle cx="32" cy="32" r="27" /><circle cx="32" cy="32" r="27" pathLength={100} strokeDasharray={`${part * 100} 100`} />
      <text x="32" y="34">{left < 0 ? '0' : left > 999 ? '999+' : left}</text><text x="32" y="45">days</text>
    </svg>
  )
}

/** A lock that snaps shut. */
export const Lock = ({ on }: { on: boolean }) => (
  <svg className={on ? 'ht-lock on' : 'ht-lock'} viewBox="0 0 24 24" aria-hidden="true"><path d="M8 11V7.500a4 4 0 0 1 8 0V11" /><rect x="5" y="11" width="14" height="9.500" rx="2.400" /><circle cx="12" cy="15.700" r="1.400" /></svg>
)

export const Url = ({ url, children }: { url: string; children?: ReactNode }) => (
  <p className="ht-url"><button className="link" title="Open in the browser" onClick={() => openPage(url)}>{url}</button><Copy text={url} />{children}</p>
)

/** A certificate from elsewhere, for a name that is not at home. `host` is the address that waits for it. */
export function AddCertificate({ host, name: old = '', onClose }: { host?: string; name?: string; onClose: (added: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(old || (host ? idFor(host) : ''))
  const [files, setFiles] = useState<{ names: string[]; pem: string } | null>(null)
  const [wrong, setWrong] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function take(list: FileList | null) {
    const all = [...(list ?? [])]
    if (!all.length) return
    if (all.some((f) => f.size > 200_000)) return setWrong('That is too large for a certificate.')
    const pem = (await Promise.all(all.map((f) => f.text()))).join('\n')
    setFiles({ names: all.map((f) => f.name), pem })
    setWrong(!pem.includes('-----BEGIN CERTIFICATE') ? 'There is no certificate in it. Flue reads files that start with -----BEGIN CERTIFICATE.' : !pem.includes('PRIVATE KEY-----') ? 'The key is missing. Choose both files together.' : null)
    if (!name) setName(idFor(all[0]!.name.replace(/\.[^.]*$/, '')))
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
      <p>{host ? <><b>{host}</b> is a name on the internet, so Flue can't make its certificate. Add the one you got from your provider.</> : 'For a name on the internet, such as example.com. Names at home need none, as Flue makes those itself.'}</p>
      <button type="button" className="ht-drop" onClick={() => input.current!.click()}>
        <Icon name={files ? 'check' : 'lock'} size={22} /><b>{files ? files.names.join(', ') : 'Choose the certificate and its key'}</b><small>{files ? 'Choose others' : 'Two files that end in .pem, .crt or .key, or one with both'}</small>
      </button>
      <input ref={input} type="file" multiple hidden accept=".pem,.crt,.cer,.key" aria-label="Certificate and key" onChange={(e) => { void take(e.target.files); e.target.value = '' }} />
      {!host && !old && <label className="sm-row"><span>Name<small>To find it in the list</small></span><input className="sm-field" value={name} placeholder="my-domain" autoComplete="off" spellCheck={false} onChange={(e) => setName(e.target.value)} /></label>}
      {wrong && <p className="sm-caution bad" role="alert"><Icon name="warning" size={16} /><span>{wrong}</span></p>}
      <footer className="sm-launch-end"><button type="button" className="pill" onClick={() => onClose(null)}>Cancel</button><button className="sm-go fl-go" disabled={busy || !files || !name.trim() || !files.pem.includes('PRIVATE KEY-----')}>{busy ? 'Adding…' : host ? 'Add it and turn on https' : 'Add it'}</button></footer>
    </form>
  )
}
